import { useCallback, useEffect, useRef, useState } from "react";

interface UseVoicePipelineOptions {
  onPcmChunk?: (pcm16Buffer: ArrayBuffer) => void;
  onSpeakingChange?: (isSpeaking: boolean) => void;
}

function downsampleTo16kPcm16(input: Float32Array, inputSampleRate: number): ArrayBuffer {
  const targetRate = 16000;
  if (inputSampleRate === targetRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out.buffer;
  }

  const ratio = inputSampleRate / targetRate;
  const newLength = Math.round(input.length / ratio);
  const out = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < out.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < input.length; i++) {
      accum += input[i];
      count++;
    }
    const avg = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, avg));
    out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return out.buffer;
}

export function useVoicePipeline({ onPcmChunk, onSpeakingChange }: UseVoicePipelineOptions) {
  const [audioLevel, setAudioLevel] = useState(0);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);

  const micStreamRef = useRef<MediaStream | null>(null);
  const captureCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);
  const fallbackTimerRef = useRef<number>(0);

  // Playback refs for 24kHz PCM16 chunks from Gemini Live
  const playCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  const stopPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (playCtxRef.current) {
      nextPlayTimeRef.current = playCtxRef.current.currentTime;
    }
    setIsModelSpeaking(false);
    onSpeakingChange?.(false);
    setAudioLevel(0);
  }, [onSpeakingChange]);

  const enqueuePcm24kBase64 = useCallback(
    (pcmB64: string, sampleRate = 24000) => {
      try {
        const binary = atob(pcmB64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const int16 = new Int16Array(bytes.buffer);
        if (int16.length === 0) return;

        if (!playCtxRef.current) {
          playCtxRef.current = new AudioContext({ sampleRate });
        }
        const ctx = playCtxRef.current;
        if (ctx.state === "suspended") {
          void ctx.resume();
        }

        const float32 = new Float32Array(int16.length);
        let sumSq = 0;
        for (let i = 0; i < int16.length; i++) {
          const val = int16[i] / 32768;
          float32[i] = val;
          sumSq += val * val;
        }
        const rms = Math.min(1, Math.sqrt(sumSq / int16.length) * 3.4);

        const buffer = ctx.createBuffer(1, float32.length, sampleRate);
        buffer.copyToChannel(float32, 0);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);

        const startAt = Math.max(ctx.currentTime + 0.015, nextPlayTimeRef.current);
        nextPlayTimeRef.current = startAt + buffer.duration;

        activeSourcesRef.current.add(source);
        setIsModelSpeaking(true);
        onSpeakingChange?.(true);
        setAudioLevel(Math.max(0.28, rms));

        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            setIsModelSpeaking(false);
            onSpeakingChange?.(false);
            setAudioLevel(0);
          }
        };

        source.start(startAt);
      } catch {
        // ignore malformed chunk
      }
    },
    [onSpeakingChange],
  );

  const startMicCapture = useCallback(async () => {
    // Hardware barge-in: holding mic immediately cuts model speech
    stopPlayback();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const ctx = new AudioContext();
      captureCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      analyserRef.current = analyser;
      source.connect(analyser);

      const processor = ctx.createScriptProcessor(2048, 1, 1);
      processorRef.current = processor;
      processor.onaudioprocess = (ev) => {
        const channel = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kPcm16(channel, ctx.sampleRate);
        onPcmChunk?.(pcm16);
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteTimeDomainData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const v = (dataArray[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / dataArray.length);
        setAudioLevel(Math.min(1, rms * 4.5));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Fallback reactive pulse if browser blocks mic or no hardware mic exists
      fallbackTimerRef.current = window.setInterval(() => {
        setAudioLevel(0.28 + Math.random() * 0.58);
      }, 95);
    }
  }, [onPcmChunk, stopPlayback]);

  const stopMicCapture = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    window.clearInterval(fallbackTimerRef.current);
    analyserRef.current = null;

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (captureCtxRef.current) {
      void captureCtxRef.current.close();
      captureCtxRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopMicCapture();
      stopPlayback();
      if (playCtxRef.current) {
        void playCtxRef.current.close();
      }
    };
  }, [stopMicCapture, stopPlayback]);

  return {
    audioLevel,
    isModelSpeaking,
    startMicCapture,
    stopMicCapture,
    enqueuePcm24kBase64,
    stopPlayback,
  };
}
