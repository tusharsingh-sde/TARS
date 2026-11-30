import { useEffect, useRef } from "react";
import * as THREE from "three";

export type BlobState = "idle" | "listening" | "parsing" | "speaking" | "breach";

interface SymbioteBlobProps {
  darkMode: boolean;
  state: BlobState;
  /** Normalized audio amplitude in [0, 1] from mic or TTS playback */
  audioLevel: number;
  className?: string;
}

const MAX_PARTICLES = 48;
const LISTENING_PARTICLES = 24;

const CORE_VERTEX_SHADER = /* glsl */ `
  #define MAX_PARTICLES 48

  uniform float uTime;
  uniform float uSpeed;
  // xyz = unit direction on sphere, w = outward stretch height from internal particle
  uniform vec4 uParticles[MAX_PARTICLES];
  uniform float uSharpness[MAX_PARTICLES];

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying float vBaseFold;
  varying float vStretch;

  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);
    vec3 g  = step(x0.yzx, x0.xyz);
    vec3 l  = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);
    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;
    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;
    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);
    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);
    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);
    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));
    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);
    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  // Idle Dark God-Particle slow churning liquid folds
  float evalGodParticle(vec3 p) {
    float t = uTime * uSpeed;
    vec3 warp = vec3(
      snoise(p * 1.1 + vec3(0.0, t * 0.25, -t * 0.18)),
      snoise(p * 1.1 + vec3(3.4, -t * 0.22, t * 0.20)),
      snoise(p * 1.1 + vec3(-2.6, t * 0.18, t * 0.24))
    );
    vec3 q = p + warp * 0.32;
    float mass = snoise(q * 1.15 + vec3(t * 0.16, -t * 0.14, t * 0.10));
    float r = snoise(q * 2.2 - vec3(t * 0.28, t * 0.24, -t * 0.16));
    float fold = 1.0 - sqrt(r * r + 0.06);
    fold = smoothstep(0.22, 0.92, fold);
    return mass * 0.042 + fold * 0.036;
  }

  vec3 orthogonal(vec3 v) {
    return normalize(abs(v.x) > abs(v.z) ? vec3(-v.y, v.x, 0.0) : vec3(0.0, -v.z, v.y));
  }

  void main() {
    float r0 = length(position);
    vec3 dir = normalize(position);

    // 1. Base God Particle fluid surface + tangent gradient
    float baseH = evalGodParticle(dir);
    float eps = 0.022;
    vec3 t1 = orthogonal(dir);
    vec3 t2 = normalize(cross(dir, t1));
    float dh1 = (evalGodParticle(normalize(dir + t1 * eps)) - baseH) / eps;
    float dh2 = (evalGodParticle(normalize(dir + t2 * eps)) - baseH) / eps;
    vec3 gradBase = t1 * dh1 + t2 * dh2;

    // 2. Ultra-thin chaotic needle spikes from internal atoms pushing the elastic membrane
    float totalPoke = 0.0;
    vec3 gradPoke = vec3(0.0);

    for (int i = 0; i < MAX_PARTICLES; i++) {
      float push = uParticles[i].w;
      if (push <= 0.002) continue;

      vec3 pDir = uParticles[i].xyz;
      float d = dot(dir, pDir);
      // Tight culling cone for ultra-thin needles -> faster GPU loop at 60fps
      if (d < 0.945) continue;

      float k = uSharpness[i]; // 850..1750 -> razor-thin stretched filament
      float dist = 1.0 - d;
      float e = exp(-k * dist);

      // Subtle inward elastic pinch around the narrow base
      float collar = exp(-k * 0.22 * dist) * 0.055;
      float h = push * (e - collar);
      totalPoke += h;

      float dScale = push * (k * e - k * 0.22 * collar);
      gradPoke += dScale * (pDir - d * dir);
    }

    float R = r0 + baseH + totalPoke;
    vec3 displacedPos = dir * R;

    vec3 gradTotal = gradBase + gradPoke;
    vec3 perturbedNormal = normalize(dir - gradTotal / max(R, 0.42));

    vBaseFold = baseH;
    vStretch = clamp(totalPoke * 1.9, 0.0, 1.0);
    vNormal = normalize(normalMatrix * perturbedNormal);
    vec4 mvPosition = modelViewMatrix * vec4(displacedPos, 1.0);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uDarkMode;
  uniform float uBreach;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying float vBaseFold;
  varying float vStretch;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewPosition);

    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 3.2);
    float softRim = pow(1.0 - ndotv, 1.75);

    vec3 L1 = normalize(vec3(1.5, 2.4, 2.0));
    vec3 L2 = normalize(vec3(-2.1, -1.0, 1.2));
    vec3 L3 = normalize(vec3(0.0, 1.4, -2.0));

    float diff1 = max(dot(N, L1), 0.0);
    float diff2 = max(dot(N, L2), 0.0);

    vec3 H1 = normalize(L1 + V);
    vec3 H2 = normalize(L2 + V);
    vec3 H3 = normalize(L3 + V);

    float specSharp = pow(max(dot(N, H1), 0.0), 130.0);
    float specBroad = pow(max(dot(N, H1), 0.0), 28.0);
    float specBack  = pow(max(dot(N, H2), 0.0), 68.0);
    float rimSpec   = pow(max(dot(N, H3), 0.0), 30.0) * softRim;

    float crevice = smoothstep(-0.055, 0.065, vBaseFold);

    // --- LIGHT MODE (on #FFFFFF): Pitch Black Venom Elastic Membrane ---
    vec3 blackCore      = vec3(0.012, 0.012, 0.015);
    vec3 blackFold      = vec3(0.085, 0.09, 0.10);
    vec3 blackStretched = vec3(0.28, 0.29, 0.32);
    vec3 blackGlint     = vec3(0.92, 0.94, 0.98);

    vec3 lightModeCol = mix(blackCore, blackFold, softRim * 0.55 + crevice * 0.25);
    lightModeCol = mix(lightModeCol, blackStretched, vStretch * 0.58);
    lightModeCol += blackGlint * (specSharp * 0.95 + specBack * 0.42 + rimSpec * 0.34 + fresnel * 0.26);

    // --- DARK MODE (on AMOLED #000000): Pure White Liquid Pearl Membrane ---
    vec3 whiteShadow = vec3(0.28, 0.30, 0.33);
    vec3 whiteMid    = vec3(0.80, 0.82, 0.85);
    vec3 whitePure   = vec3(1.00, 1.00, 1.00);

    float shading = 0.26 + diff1 * 0.58 + diff2 * 0.16;
    vec3 darkModeCol = mix(whiteShadow, whiteMid, clamp(shading * (0.68 + crevice * 0.38), 0.0, 1.0));
    darkModeCol = mix(darkModeCol, whitePure, clamp(vStretch * 0.88 + fresnel * 0.65 + specBroad * 0.45, 0.0, 1.0));
    darkModeCol += whitePure * (specSharp * 0.90 + specBack * 0.32 + rimSpec * 0.38);

    vec3 color = mix(lightModeCol, darkModeCol, uDarkMode);

    vec3 breachTint = vec3(1.0, 0.32, 0.18);
    color = mix(color, breachTint, uBreach * clamp(fresnel * 0.82 + vStretch * 0.72, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
  }
`;

const DUST_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uAudio;
  uniform float uPixelRatio;

  attribute float aRadius;
  attribute float aAngle;
  attribute float aSpeed;
  attribute float aTilt;
  attribute float aSize;

  varying float vAlpha;

  void main() {
    float angle = aAngle + uTime * aSpeed * (1.0 + uAudio * 1.4);
    float r = aRadius + sin(uTime * 1.1 + aAngle * 3.0) * 0.06 + uAudio * 0.18;

    vec3 pos = vec3(
      cos(angle) * r,
      sin(angle * 0.75 + aTilt) * r * 0.58,
      sin(angle) * r
    );

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = aSize * uPixelRatio * (9.5 / -mvPosition.z);
    vAlpha = 0.22 + 0.58 * (sin(uTime * 1.8 + aAngle * 4.0) * 0.5 + 0.5);
  }
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
  uniform float uDarkMode;
  uniform float uBreach;
  varying float vAlpha;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float softDot = smoothstep(0.5, 0.08, d);

    vec3 col = mix(vec3(0.06), vec3(0.95), uDarkMode);
    col = mix(col, vec3(1.0, 0.4, 0.25), uBreach);

    gl_FragColor = vec4(col, softDot * vAlpha * 0.52);
  }
`;

interface InternalAtom {
  theta: number;
  phi: number;
  vTheta: number;
  vPhi: number;
  push: number;
  vel: number;
  stiffness: number;
  damping: number;
  sharpness: number;
  burstCap: number;
  cooldown: number;
}

function randomSphereAngles(): { theta: number; phi: number } {
  // Uniformly random point on the sphere for genuine organic chaos (no regular grid)
  const u = Math.random() * 2 - 1;
  return {
    theta: Math.random() * Math.PI * 2,
    phi: Math.acos(Math.max(-0.97, Math.min(0.97, u))),
  };
}

function pickRandomBurstTarget(scale: number): { targetPeak: number; sharpness: number; stiffness: number } {
  const roll = Math.random();
  if (roll < 0.45) {
    // Short quick micro-poke
    return {
      targetPeak: (0.14 + Math.random() * 0.2) * scale,
      sharpness: 1150 + Math.random() * 600,
      stiffness: 145 + Math.random() * 65,
    };
  }
  if (roll < 0.80) {
    // Medium needle spike
    return {
      targetPeak: (0.38 + Math.random() * 0.34) * scale,
      sharpness: 950 + Math.random() * 550,
      stiffness: 100 + Math.random() * 50,
    };
  }
  // Wild tall rogue spike trying to tear out of the membrane
  return {
    targetPeak: (0.82 + Math.random() * 0.42) * scale,
    sharpness: 850 + Math.random() * 450,
    stiffness: 78 + Math.random() * 38,
  };
}

function createInternalAtoms(): InternalAtom[] {
  const atoms: InternalAtom[] = [];
  for (let i = 0; i < MAX_PARTICLES; i++) {
    const { theta, phi } = randomSphereAngles();
    atoms.push({
      theta,
      phi,
      vTheta: (Math.random() - 0.5) * 0.9,
      vPhi: (Math.random() - 0.5) * 0.65,
      push: 0,
      vel: 0,
      stiffness: 110 + Math.random() * 60,
      damping: 8.5 + Math.random() * 4.0,
      sharpness: 950 + Math.random() * 750,
      burstCap: 0.5,
      cooldown: Math.random() * 0.35,
    });
  }
  return atoms;
}

export function SymbioteBlob({
  darkMode,
  state,
  audioLevel,
  className = "",
}: SymbioteBlobProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef({ darkMode, state, audioLevel });

  useEffect(() => {
    propsRef.current = { darkMode, state, audioLevel };
  }, [darkMode, state, audioLevel]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50);
    // Enough headroom so wild tall rogue spikes (up to ~1.25) never clip
    camera.position.z = 5.45;

    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(pixelRatio);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const atoms = createInternalAtoms();
    const particleUniformArray = Array.from(
      { length: MAX_PARTICLES },
      () => new THREE.Vector4(0, 1, 0, 0),
    );
    const sharpnessArray = atoms.map((a) => a.sharpness);

    // High mesh density (96) keeps razor-thin needle tips silky smooth
    const coreGeo = new THREE.IcosahedronGeometry(0.96, 96);
    const coreUniforms = {
      uTime: { value: 0 },
      uAudio: { value: 0 },
      uSpeed: { value: 0.44 },
      uDarkMode: { value: propsRef.current.darkMode ? 1.0 : 0.0 },
      uBreach: { value: 0.0 },
      uParticles: { value: particleUniformArray },
      uSharpness: { value: sharpnessArray },
    };

    const coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      uniforms: coreUniforms,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    scene.add(coreMesh);

    // Delicate floating atoms orbiting outside the membrane
    const dustCount = 55;
    const positions = new Float32Array(dustCount * 3);
    const radii = new Float32Array(dustCount);
    const angles = new Float32Array(dustCount);
    const speeds = new Float32Array(dustCount);
    const tilts = new Float32Array(dustCount);
    const sizes = new Float32Array(dustCount);

    for (let i = 0; i < dustCount; i++) {
      radii[i] = 1.55 + Math.random() * 0.65;
      angles[i] = Math.random() * Math.PI * 2;
      speeds[i] = (0.12 + Math.random() * 0.25) * (Math.random() > 0.5 ? 1 : -1);
      tilts[i] = Math.random() * Math.PI * 2;
      sizes[i] = 1.0 + Math.random() * 1.8;
    }

    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute("aRadius", new THREE.BufferAttribute(radii, 1));
    dustGeo.setAttribute("aAngle", new THREE.BufferAttribute(angles, 1));
    dustGeo.setAttribute("aSpeed", new THREE.BufferAttribute(speeds, 1));
    dustGeo.setAttribute("aTilt", new THREE.BufferAttribute(tilts, 1));
    dustGeo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

    const dustMat = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      uniforms: {
        uTime: coreUniforms.uTime,
        uAudio: coreUniforms.uAudio,
        uDarkMode: coreUniforms.uDarkMode,
        uBreach: coreUniforms.uBreach,
        uPixelRatio: { value: pixelRatio },
      },
      transparent: true,
      depthWrite: false,
    });
    const dust = new THREE.Points(dustGeo, dustMat);
    scene.add(dust);

    const resize = () => {
      const width = container.clientWidth || 320;
      const height = container.clientHeight || 320;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    resize();

    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let animId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.033);
      coreUniforms.uTime.value += dt;

      const { darkMode: isDark, state: currentState, audioLevel: rawAudio } = propsRef.current;
      const clampedAudio = Math.max(0, Math.min(1, rawAudio));

      const targetSpeed =
        currentState === "speaking"
          ? 1.35
          : currentState === "parsing"
            ? 1.5
            : currentState === "listening"
              ? 0.72
              : 0.42;

      coreUniforms.uAudio.value += (clampedAudio - coreUniforms.uAudio.value) * 0.24;
      coreUniforms.uSpeed.value += (targetSpeed - coreUniforms.uSpeed.value) * 0.08;
      coreUniforms.uDarkMode.value += ((isDark ? 1.0 : 0.0) - coreUniforms.uDarkMode.value) * 0.12;
      coreUniforms.uBreach.value +=
        ((currentState === "breach" ? 1.0 : 0.0) - coreUniforms.uBreach.value) * 0.1;

      const activeLimit =
        currentState === "speaking"
          ? MAX_PARTICLES
          : currentState === "breach"
            ? 36
            : currentState === "listening" || currentState === "parsing"
              ? LISTENING_PARTICLES
              : 0;

      const isSpeaking = currentState === "speaking";
      const isListening = currentState === "listening";
      const isParsing = currentState === "parsing";
      const isBreach = currentState === "breach";

      const energy = isSpeaking
        ? Math.max(0.45, coreUniforms.uAudio.value * 1.15)
        : isListening
          ? Math.max(0.24, coreUniforms.uAudio.value * 0.85)
          : isParsing
            ? 0.28
            : isBreach
              ? 0.55
              : 0.0;

      // Height multiplier per state (speaking hits higher wild peaks; listening stays calmer)
      const heightScale = isSpeaking ? 1.05 : isListening ? 0.72 : isBreach ? 0.88 : 0.45;

      for (let i = 0; i < MAX_PARTICLES; i++) {
        const a = atoms[i];
        const canFire = i < activeLimit;

        const driftScale = canFire ? 0.2 + energy * (isSpeaking ? 1.4 : 0.75) : 0.12;
        a.theta += a.vTheta * dt * driftScale;
        a.phi += a.vPhi * dt * driftScale;
        if (a.phi < 0.18 || a.phi > Math.PI - 0.18) {
          a.vPhi = -a.vPhi;
          a.phi = Math.max(0.18, Math.min(Math.PI - 0.18, a.phi));
        }

        a.cooldown -= dt;
        // Only launch a new chaotic impulse when particle is back near rest
        if (canFire && energy > 0.05 && a.cooldown <= 0 && a.push < 0.04) {
          const fireChance = isSpeaking
            ? Math.min(0.82, 0.34 + energy * 0.52)
            : isListening
              ? Math.min(0.38, 0.12 + energy * 0.26)
              : isBreach
                ? 0.42
                : 0.18;

          if (Math.random() < fireChance) {
            // Relocate to a fresh random point on the membrane for organic chaos
            const nextPos = randomSphereAngles();
            a.theta = nextPos.theta;
            a.phi = nextPos.phi;

            const burst = pickRandomBurstTarget(heightScale * (0.65 + energy * 0.55));
            a.burstCap = burst.targetPeak;
            a.stiffness = burst.stiffness;
            a.sharpness = burst.sharpness;
            sharpnessArray[i] = burst.sharpness;

            // Compute exact launch velocity so damped spring naturally peaks near targetPeak
            // For a lightly damped spring: v0 ~ targetPeak * sqrt(stiffness) * 1.45
            const jitter = 0.85 + Math.random() * 0.3;
            a.vel = burst.targetPeak * Math.sqrt(a.stiffness) * 1.48 * jitter;

            a.cooldown = isSpeaking
              ? 0.05 + Math.random() * 0.18
              : 0.15 + Math.random() * 0.34;
          } else {
            a.cooldown = isSpeaking ? 0.03 : 0.08;
          }
        }

        // Elastic membrane spring force pulling particle back inside
        const accel = -a.stiffness * a.push - a.damping * a.vel;
        a.vel += accel * dt;
        a.push += a.vel * dt;

        if (a.push < 0) {
          a.push = 0;
          a.vel = 0;
        } else if (a.push > a.burstCap * 1.12) {
          a.push = a.burstCap * 1.12;
          a.vel *= -0.35;
        }

        const sinPhi = Math.sin(a.phi);
        particleUniformArray[i].set(
          sinPhi * Math.cos(a.theta),
          Math.cos(a.phi),
          sinPhi * Math.sin(a.theta),
          a.push,
        );
      }

      const floatY = Math.sin(coreUniforms.uTime.value * 1.05) * 0.04;
      coreMesh.position.y = floatY;
      coreMesh.rotation.y += dt * (isSpeaking ? 0.38 : isListening ? 0.16 : 0.11);
      coreMesh.rotation.x = Math.sin(coreUniforms.uTime.value * 0.28) * 0.08;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(animId);
      observer.disconnect();
      coreGeo.dispose();
      coreMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative flex items-center justify-center select-none [&_canvas]:h-full [&_canvas]:w-full ${className}`}
      aria-label={`TARS elastic membrane visualizer (${state})`}
    />
  );
}
