import { useState } from "react";
import { Keyboard, Mic, RotateCcw, Send, Sparkles, X } from "lucide-react";

interface HoldToTalkDockProps {
  darkMode: boolean;
  isHolding: boolean;
  disabled: boolean;
  hasActiveOrder: boolean;
  onHoldStart: () => void;
  onHoldEnd: () => void;
  onSubmitText: (utterance: string) => void;
  onNewOrder: () => void;
}

const DEMO_UTTERANCES = [
  {
    label: "Normal Hinglish + 5% Scheme",
    text: "Tiwari ji ke yahan 5 carton surya glucose 100g aur 2 bori chakki atta 5kg bhej do",
  },
  {
    label: "Credit Limit Breach (Manager Gate)",
    text: "Sharma ji Shastri Nagar 5 carton surya glucose 100g",
  },
  {
    label: "Tanglish Code-Switch",
    text: "Tiwari ji rendu peti surya glucose 100g kudunga",
  },
];

export function HoldToTalkDock({
  darkMode,
  isHolding,
  disabled,
  hasActiveOrder,
  onHoldStart,
  onHoldEnd,
  onSubmitText,
  onNewOrder,
}: HoldToTalkDockProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftText, setDraftText] = useState("");

  const handleSend = () => {
    const trimmed = draftText.trim();
    if (!trimmed) return;
    onSubmitText(trimmed);
    setDraftText("");
    setComposerOpen(false);
  };

  return (
    <div className="relative w-full pt-2">
      {/* Quick Utterance / Demo Preset Drawer */}
      {composerOpen && (
        <div className="mb-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
              <Sparkles className="h-3 w-3" />
              Type or test voice utterance
            </span>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="rounded-lg p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="Close quick input"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {DEMO_UTTERANCES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={disabled}
                onClick={() => {
                  onSubmitText(preset.text);
                  setComposerOpen(false);
                }}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-[11px] text-[var(--text-secondary)] transition hover:border-[var(--text-primary)] hover:text-[var(--text-primary)]"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSend();
              }}
              placeholder="e.g. Tiwari ji 5 carton surya glucose 100g"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-agentic)] outline-none focus:border-[var(--text-primary)]"
            />
            <button
              type="button"
              disabled={disabled || !draftText.trim()}
              onClick={handleSend}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition disabled:opacity-40 ${
                darkMode ? "bg-white text-black" : "bg-black text-white"
              }`}
              aria-label="Send utterance"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Tactile Hold-to-Talk Bar */}
      <div className="flex items-center justify-center gap-6">
        <button
          type="button"
          onClick={() => setComposerOpen((v) => !v)}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] active:scale-95"
          aria-label="Keyboard or demo utterance"
        >
          <Keyboard className="h-4 w-4" />
        </button>

        {/* Primary Hold-to-Talk Mic Trigger */}
        <div className="relative flex items-center justify-center">
          {isHolding && (
            <span
              className={`pointer-events-none absolute h-20 w-20 animate-ping rounded-full opacity-25 ${
                darkMode ? "bg-white" : "bg-black"
              }`}
            />
          )}
          <button
            type="button"
            disabled={disabled}
            onPointerDown={(e) => {
              e.preventDefault();
              e.currentTarget.setPointerCapture(e.pointerId);
              onHoldStart();
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              onHoldEnd();
            }}
            onPointerCancel={() => onHoldEnd()}
            onContextMenu={(e) => e.preventDefault()}
            className={`relative z-10 flex h-16 w-16 touch-none select-none items-center justify-center rounded-full transition-transform duration-150 disabled:opacity-40 ${
              isHolding ? "scale-110" : "scale-100 hover:scale-105"
            } ${
              darkMode
                ? "bg-white text-black shadow-[0_0_28px_rgba(255,255,255,0.22)]"
                : "bg-black text-white shadow-[0_10px_28px_rgba(0,0,0,0.22)]"
            }`}
            aria-label="Hold to speak order"
          >
            <Mic className="h-6 w-6" />
          </button>
        </div>

        <button
          type="button"
          disabled={!hasActiveOrder}
          onClick={onNewOrder}
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] active:scale-95 disabled:opacity-30"
          aria-label="Start fresh order"
          title="Start new order"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      <p className="mt-2 text-center text-[11px] text-[var(--text-agentic)]">
        {isHolding
          ? "Listening — release to lock & edit list"
          : "Hold mic to speak · Release to review"}
      </p>
    </div>
  );
}
