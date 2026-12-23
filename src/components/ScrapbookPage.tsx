import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ArrowIcon, RandomSparkIcon, SunIcon } from "./SilkyIcons";
import { SharePopover } from "./SharePopover";
import { sound } from "../utils/sound";

interface UniverseStar {
  id: string;
  text: string;
  timeLabel: string;
  season: string;
  x: number;
  y: number;
  z?: number;
  createdAt: number;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Places each user-birthed wish star randomly across the 3D Milky Way spiral galaxy.
 */
function getGalaxyStarPosition(star: UniverseStar): THREE.Vector3 {
  if (typeof star.z === "number" && Math.abs(star.x) <= 60 && Math.abs(star.y) <= 60) {
    const v = new THREE.Vector3(star.x, star.y * 0.35, star.z);
    if (v.length() < 6.5) v.normalize().multiplyScalar(9.0);
    return v;
  }
  const h = hashString(star.id);
  const u1 = (h & 0xffff) / 0xffff;
  const u2 = ((h >>> 8) & 0xffff) / 0xffff;
  const u3 = ((h >>> 16) & 0xffff) / 0xffff;
  const arm = h % 4;
  const radius = 8 + u1 * 28;
  const angle = (arm / 4) * Math.PI * 2 + radius * 0.16 + (u2 - 0.5) * 1.1;
  const y = (u3 - 0.5) * 3.5;
  return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

function createSoftGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 62);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.9)");
  grad.addColorStop(0.24, "rgba(255, 255, 255, 0.36)");
  grad.addColorStop(0.6, "rgba(255, 255, 255, 0.06)");
  grad.addColorStop(1, "rgba(255, 255, 255, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/**
 * High-resolution procedural photographic Milky Way spiral disc texture (1024x1024)
 * with barred warm core, 4 logarithmic luminous spiral arms, and dark interstellar dust lanes.
 */
function createMilkyWayDiscTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Soft outer galactic halo glow
  const outer = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.48);
  outer.addColorStop(0, "rgba(255, 224, 172, 0.55)");
  outer.addColorStop(0.18, "rgba(220, 198, 178, 0.24)");
  outer.addColorStop(0.48, "rgba(118, 146, 206, 0.11)");
  outer.addColorStop(0.82, "rgba(62, 84, 138, 0.03)");
  outer.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, size, size);

  // 4 sweeping logarithmic spiral arms (silky continuous starlight clouds)
  const arms = 4;
  for (let arm = 0; arm < arms; arm++) {
    const baseAngle = (arm / arms) * Math.PI * 2;
    const isMajor = arm % 2 === 0;
    for (let step = 0; step < 110; step++) {
      const t = step / 110;
      const r = 24 + t * (size * 0.43);
      const angle = baseAngle + t * 3.4;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      const puffR = (isMajor ? 28 : 20) + t * (isMajor ? 58 : 42);

      const g = ctx.createRadialGradient(x, y, 0, x, y, puffR);
      if (t < 0.28) {
        g.addColorStop(0, `rgba(255, 228, 184, ${isMajor ? 0.11 : 0.07})`);
      } else {
        g.addColorStop(0, `rgba(176, 204, 248, ${isMajor ? 0.075 : 0.045})`);
      }
      g.addColorStop(0.55, `rgba(128, 156, 214, ${isMajor ? 0.028 : 0.016})`);
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, puffR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dark interstellar dust lanes hugging the inner edge of each spiral arm (realistic NASA/ESO look)
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  for (let arm = 0; arm < arms; arm++) {
    const baseAngle = (arm / arms) * Math.PI * 2 - 0.16;
    for (let step = 8; step < 92; step++) {
      const t = step / 100;
      const r = 30 + t * (size * 0.39);
      const angle = baseAngle + t * 3.4;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      const dustR = 14 + t * 22;
      const g = ctx.createRadialGradient(x, y, 0, x, y, dustR);
      g.addColorStop(0, "rgba(0, 0, 0, 0.32)");
      g.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, dustR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Warm elongated galactic bar at center
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(0.4);
  ctx.scale(1.55, 0.72);
  const bar = ctx.createRadialGradient(0, 0, 2, 0, 0, 82);
  bar.addColorStop(0, "rgba(255, 242, 214, 0.78)");
  bar.addColorStop(0.35, "rgba(255, 216, 158, 0.36)");
  bar.addColorStop(1, "rgba(255, 200, 130, 0)");
  ctx.fillStyle = bar;
  ctx.beginPath();
  ctx.arc(0, 0, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Crisp, steady astronomical star shader — zero artificial glittering */
const STEADY_STAR_VERT = /* glsl */ `
  attribute float aScale;
  uniform float uPixelRatio;
  varying vec3 vColor;

  void main() {
    vColor = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = clamp(aScale * uPixelRatio * (76.0 / max(1.0, -mvPosition.z)), 0.75, 4.2);
  }
`;

const STEADY_STAR_FRAG = /* glsl */ `
  varying vec3 vColor;

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float falloff = smoothstep(0.5, 0.0, d);
    float alpha = pow(falloff, 2.4) * 0.85;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

/** Subtle 4-point golden optical glare for user-birthed wish stars */
function createGoldenGlareTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const cx = 128;
  const cy = 128;

  // Warm golden halo glare
  const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, 118);
  halo.addColorStop(0, "rgba(255, 250, 232, 0.98)");
  halo.addColorStop(0.14, "rgba(255, 224, 146, 0.65)");
  halo.addColorStop(0.42, "rgba(245, 184, 86, 0.18)");
  halo.addColorStop(1, "rgba(245, 184, 86, 0)");
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 256, 256);

  // Delicate thin golden diffraction rays
  const drawRay = (horizontal: boolean) => {
    const g = horizontal
      ? ctx.createLinearGradient(18, cy, 238, cy)
      : ctx.createLinearGradient(cx, 18, cx, 238);
    g.addColorStop(0, "rgba(255, 226, 150, 0)");
    g.addColorStop(0.45, "rgba(255, 226, 150, 0.45)");
    g.addColorStop(0.5, "rgba(255, 248, 225, 0.9)");
    g.addColorStop(0.55, "rgba(255, 226, 150, 0.45)");
    g.addColorStop(1, "rgba(255, 226, 150, 0)");
    ctx.fillStyle = g;
    if (horizontal) {
      ctx.fillRect(18, cy - 1.0, 220, 2.0);
    } else {
      ctx.fillRect(cx - 1.0, 18, 2.0, 220);
    }
  };
  drawRay(true);
  drawRay(false);

  return new THREE.CanvasTexture(c);
}

interface BirthEffect {
  group: THREE.Group;
  nebula: THREE.Points;
  nebulaOrig: Float32Array;
  protoCloud: THREE.Sprite;
  shockwave: THREE.Mesh;
  flash: THREE.Sprite;
  startTime: number;
  duration: number;
}

interface ScrapbookPageProps {
  onBackHome: () => void;
}

export function ScrapbookPage({ onBackHome }: ScrapbookPageProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [stars, setStars] = useState<UniverseStar[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isBirthing, setIsBirthing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const starsRef = useRef<UniverseStar[]>([]);
  const activeIdRef = useRef<string | null>(null);
  const locallyBirthedIds = useRef<Set<string>>(new Set());
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const syncStarsFnRef = useRef<((list: UniverseStar[]) => void) | null>(null);
  const triggerBirthFnRef = useRef<((localPos: THREE.Vector3) => void) | null>(null);
  const localToWorldFnRef = useRef<((localPos: THREE.Vector3) => THREE.Vector3) | null>(null);

  starsRef.current = stars;
  activeIdRef.current = activeId;

  const frameStarPosition = (localPos: THREE.Vector3, distanceOut = 22) => {
    const worldPos = localToWorldFnRef.current
      ? localToWorldFnRef.current(localPos.clone())
      : localPos.clone();
    const radialDir = worldPos.lengthSq() > 0.1 ? worldPos.clone().normalize() : new THREE.Vector3(0, 0, 1);
    const desiredCamPos = worldPos
      .clone()
      .add(radialDir.multiplyScalar(distanceOut))
      .add(new THREE.Vector3(0, 10, 0));
    const desiredTarget = worldPos.clone().multiplyScalar(0.65);
    cameraGoalRef.current = { pos: desiredCamPos, target: desiredTarget };
  };

  const gentlyFrameStar = (star: UniverseStar) => {
    setActiveId(star.id);
    frameStarPosition(getGalaxyStarPosition(star), 23);
  };

  useEffect(() => {
    fetch("/api/notes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { notes?: UniverseStar[] } | null) => {
        if (data?.notes) {
          setStars(data.notes);
          if (data.notes.length > 0) setActiveId(data.notes[0].id);
        }
      })
      .catch(() => {});
  }, []);

  // Real-time SSE stream: see other visitors birth stars live anywhere in the Milky Way
  useEffect(() => {
    const es = new EventSource("/api/notes/stream");
    const onStarBorn = (evt: MessageEvent) => {
      try {
        const incoming: UniverseStar = JSON.parse(evt.data);
        if (!incoming?.id || locallyBirthedIds.current.has(incoming.id)) return;
        if (starsRef.current.some((s) => s.id === incoming.id)) return;

        const birthPos = getGalaxyStarPosition(incoming);
        setIsBirthing(true);
        sound.playCopyChime();
        frameStarPosition(birthPos, 22);
        triggerBirthFnRef.current?.(birthPos);

        window.setTimeout(() => {
          setStars((prev) => (prev.some((s) => s.id === incoming.id) ? prev : [incoming, ...prev]));
          setActiveId(incoming.id);
        }, 1600);

        window.setTimeout(() => {
          setIsBirthing(false);
        }, 3800);
      } catch {
        // ignore
      }
    };

    es.addEventListener("star-born", onStarBorn);
    return () => {
      es.removeEventListener("star-born", onStarBorn);
      es.close();
    };
  }, []);

  useEffect(() => {
    syncStarsFnRef.current?.(stars);
  }, [stars]);

  useEffect(() => {
    if (!composerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setComposerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [composerOpen]);

  // Proper Photographic Milky Way Galaxy — Calm Steady Stars, Dark Dust Lanes, Zero Glitter
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth;
    const height = Math.max(1, container.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020308);
    scene.fog = new THREE.FogExp2(0x020308, 0.0014);

    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 700);
    camera.position.set(0, 26, 50);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    container.appendChild(renderer.domElement);

    // Very restrained bloom so the Milky Way looks photographic with zero glare
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.28, 0.35, 0.54);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.045;
    controls.enablePan = true;
    controls.minDistance = 10;
    controls.maxDistance = 140;
    controls.rotateSpeed = 0.42;
    controls.zoomSpeed = 0.78;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.08;

    const onControlStart = () => {
      cameraGoalRef.current = null;
      controls.autoRotate = false;
    };
    controls.addEventListener("start", onControlStart);

    const softGlowTex = createSoftGlowTexture();
    const goldenGlareTex = createGoldenGlareTexture();
    const milkyWayDiscTex = createMilkyWayDiscTexture();

    const steadyStarMat = new THREE.ShaderMaterial({
      uniforms: { uPixelRatio: { value: dpr } },
      vertexShader: STEADY_STAR_VERT,
      fragmentShader: STEADY_STAR_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true
    });

    // =========================================================================
    // 1. PHOTOGRAPHIC MILKY WAY SPIRAL GALAXY (Disc + Dust Lanes + 20,000 Steady Stars)
    // =========================================================================
    const galaxyGroup = new THREE.Group();
    galaxyGroup.rotation.z = 0.12;
    galaxyGroup.rotation.x = 0.08;
    scene.add(galaxyGroup);

    // Continuous photographic Milky Way spiral plane (gives realistic cloud & dust-lane body)
    const discGeo = new THREE.PlaneGeometry(92, 92);
    const discMat = new THREE.MeshBasicMaterial({
      map: milkyWayDiscTex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });
    const discMesh = new THREE.Mesh(discGeo, discMat);
    discMesh.rotation.x = -Math.PI / 2;
    galaxyGroup.add(discMesh);

    // 20,000 fine, calm, non-glittering Milky Way stars layered across the 3D spiral arms
    const galaxyCount = 20000;
    const galPos = new Float32Array(galaxyCount * 3);
    const galCol = new Float32Array(galaxyCount * 3);
    const galScale = new Float32Array(galaxyCount);

    const coreCol = new THREE.Color(0xffe1b4);
    const armCol = new THREE.Color(0xdce8ff);
    const outerCol = new THREE.Color(0x8aa8de);

    const arms = 4;
    const maxRadius = 44;

    for (let i = 0; i < galaxyCount; i++) {
      const isBulge = i < 3600;
      let x = 0;
      let y = 0;
      let z = 0;
      let normR = 0;

      if (isBulge) {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        const r = Math.pow(Math.random(), 1.9) * 8.0;
        x = r * Math.sin(phi) * Math.cos(theta) * 1.3;
        y = r * Math.sin(phi) * Math.sin(theta) * 0.36;
        z = r * Math.cos(phi) * 0.85;
        normR = r / maxRadius;
      } else {
        const radius = 2.6 + Math.pow(Math.random(), 1.25) * (maxRadius - 2.6);
        normR = radius / maxRadius;
        const branchAngle = ((i % arms) / arms) * Math.PI * 2;
        const spinAngle = radius * 0.175;

        const scatter = (0.3 + normR * 1.4) * 2.5;
        const rx = (Math.random() + Math.random() - 1) * scatter;
        const rz = (Math.random() + Math.random() - 1) * scatter;
        const ry = (Math.random() + Math.random() - 1) * (1.35 * (1 - normR * 0.65) + 0.25);

        x = Math.cos(branchAngle + spinAngle) * radius + rx;
        y = ry;
        z = Math.sin(branchAngle + spinAngle) * radius + rz;
      }

      galPos[i * 3] = x;
      galPos[i * 3 + 1] = y;
      galPos[i * 3 + 2] = z;

      const c = coreCol.clone();
      if (normR < 0.32) {
        c.lerp(armCol, normR / 0.32);
      } else {
        c.copy(armCol).lerp(outerCol, (normR - 0.32) / 0.68);
      }
      // Natural muted photographic luminosity (zero glittering confetti)
      const lum = 0.32 + Math.pow(Math.random(), 1.8) * 0.48;
      galCol[i * 3] = c.r * lum;
      galCol[i * 3 + 1] = c.g * lum;
      galCol[i * 3 + 2] = c.b * lum;

      galScale[i] = 0.12 + Math.pow(Math.random(), 3.2) * 0.52;
    }

    const galGeo = new THREE.BufferGeometry();
    galGeo.setAttribute("position", new THREE.BufferAttribute(galPos, 3));
    galGeo.setAttribute("color", new THREE.BufferAttribute(galCol, 3));
    galGeo.setAttribute("aScale", new THREE.BufferAttribute(galScale, 1));
    const milkyWayPoints = new THREE.Points(galGeo, steadyStarMat);
    galaxyGroup.add(milkyWayPoints);

    // 2. Deep 360° Background Stars (4,000 subtle steady distant stars)
    const bgCount = 4000;
    const bgPos = new Float32Array(bgCount * 3);
    const bgCol = new Float32Array(bgCount * 3);
    const bgScale = new Float32Array(bgCount);
    const bgPalette = [
      new THREE.Color(0xcbdcff),
      new THREE.Color(0xf4f6ff),
      new THREE.Color(0xfff0d6)
    ];

    for (let i = 0; i < bgCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 85 + Math.random() * 195;
      bgPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      bgPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      bgPos[i * 3 + 2] = r * Math.cos(phi);

      const c = bgPalette[i % bgPalette.length];
      const lum = 0.35 + Math.random() * 0.38;
      bgCol[i * 3] = c.r * lum;
      bgCol[i * 3 + 1] = c.g * lum;
      bgCol[i * 3 + 2] = c.b * lum;
      bgScale[i] = 0.14 + Math.pow(Math.random(), 3.0) * 0.48;
    }

    const bgGeo = new THREE.BufferGeometry();
    bgGeo.setAttribute("position", new THREE.BufferAttribute(bgPos, 3));
    bgGeo.setAttribute("color", new THREE.BufferAttribute(bgCol, 3));
    bgGeo.setAttribute("aScale", new THREE.BufferAttribute(bgScale, 1));
    const bgStars = new THREE.Points(bgGeo, steadyStarMat);
    scene.add(bgStars);

    // =========================================================================
    // 3. USER-BIRTHED WISH STARS: Regular White Star + Golden Glare to Differentiate
    // =========================================================================
    localToWorldFnRef.current = (localPos: THREE.Vector3) => {
      galaxyGroup.updateMatrixWorld(true);
      return localPos.clone().applyMatrix4(galaxyGroup.matrixWorld);
    };

    const coreGeo = new THREE.SphereGeometry(0.24, 18, 18);
    const coreMatShared = new THREE.MeshBasicMaterial({ color: 0xfffaf0 });
    const hitGeo = new THREE.SphereGeometry(1.75, 12, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });

    const starEntries = new Map<
      string,
      {
        group: THREE.Group;
        core: THREE.Mesh;
        goldenGlare: THREE.Sprite;
        hit: THREE.Mesh;
        bornAt: number;
      }
    >();

    const activeBirths: BirthEffect[] = [];
    const clock = new THREE.Clock();

    const triggerBirth = (localPos: THREE.Vector3) => {
      const g = new THREE.Group();
      g.position.copy(localPos);

      // Luminous natural nebula cloud collapsing into a regular star with golden glare
      const pCount = 320;
      const pPos = new Float32Array(pCount * 3);
      const pOrig = new Float32Array(pCount * 3);
      const pCol = new Float32Array(pCount * 3);
      const cWarm = new THREE.Color(0xffe4ad);
      const cDust = new THREE.Color(0xd8a86a);
      const cWhite = new THREE.Color(0xfff9ee);

      for (let i = 0; i < pCount; i++) {
        const angle = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.5) * Math.PI * 0.7;
        const rad = 1.6 + Math.random() * 6.0;
        const x = Math.cos(angle) * Math.cos(elev) * rad;
        const y = Math.sin(elev) * rad * 0.6;
        const z = Math.sin(angle) * Math.cos(elev) * rad;
        pPos[i * 3] = x;
        pPos[i * 3 + 1] = y;
        pPos[i * 3 + 2] = z;
        pOrig[i * 3] = x;
        pOrig[i * 3 + 1] = y;
        pOrig[i * 3 + 2] = z;

        const mix = cDust.clone().lerp(Math.random() > 0.65 ? cWhite : cWarm, Math.random() * 0.75);
        pCol[i * 3] = mix.r;
        pCol[i * 3 + 1] = mix.g;
        pCol[i * 3 + 2] = mix.b;
      }

      const nGeo = new THREE.BufferGeometry();
      nGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
      nGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 3));
      const nMat = new THREE.PointsMaterial({
        size: 1.45,
        map: softGlowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const nebula = new THREE.Points(nGeo, nMat);
      g.add(nebula);

      const protoMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: 0xf4c47a,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const protoCloud = new THREE.Sprite(protoMat);
      protoCloud.scale.set(1, 1, 1);
      g.add(protoCloud);

      const sGeo = new THREE.RingGeometry(0.42, 0.54, 56);
      const sMat = new THREE.MeshBasicMaterial({
        color: 0xffe4a8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const shockwave = new THREE.Mesh(sGeo, sMat);
      g.add(shockwave);

      const fMat = new THREE.SpriteMaterial({
        map: goldenGlareTex,
        color: 0xffebb8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const flash = new THREE.Sprite(fMat);
      flash.scale.set(0.5, 0.5, 1);
      g.add(flash);

      galaxyGroup.add(g);
      activeBirths.push({
        group: g,
        nebula,
        nebulaOrig: pOrig,
        protoCloud,
        shockwave,
        flash,
        startTime: clock.getElapsedTime(),
        duration: 3.8
      });
    };

    triggerBirthFnRef.current = triggerBirth;

    const syncStars = (list: UniverseStar[]) => {
      for (const [id, entry] of starEntries.entries()) {
        if (!list.some((s) => s.id === id)) {
          galaxyGroup.remove(entry.group);
          entry.goldenGlare.material.dispose();
          starEntries.delete(id);
        }
      }

      list.forEach((star) => {
        if (starEntries.has(star.id)) return;
        const pos = getGalaxyStarPosition(star);

        const g = new THREE.Group();
        g.position.copy(pos);

        // Regular pure-white natural star core
        const core = new THREE.Mesh(coreGeo, coreMatShared);

        // Subtle golden glare to differentiate user wish stars from Milky Way stars
        const glareMat = new THREE.SpriteMaterial({
          map: goldenGlareTex,
          color: 0xffd984,
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false
        });
        const goldenGlare = new THREE.Sprite(glareMat);
        goldenGlare.scale.set(3.8, 3.8, 1);

        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.userData = { starId: star.id };

        g.add(core, goldenGlare, hit);
        galaxyGroup.add(g);
        starEntries.set(star.id, {
          group: g,
          core,
          goldenGlare,
          hit,
          bornAt: clock.getElapsedTime()
        });
      });
    };

    syncStarsFnRef.current = syncStars;
    syncStars(starsRef.current);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const pickStar = (clientX: number, clientY: number): string | null => {
      const hitMeshes = Array.from(starEntries.values()).map((e) => e.hit);
      if (hitMeshes.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(hitMeshes, false);
      return hits.length > 0 ? String(hits[0].object.userData.starId) : null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const hitId = pickStar(e.clientX, e.clientY);
      renderer.domElement.style.cursor = hitId ? "pointer" : "grab";
      if (hitId && hitId !== activeIdRef.current) {
        setActiveId(hitId);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const hitId = pickStar(e.clientX, e.clientY);
      if (hitId) {
        const found = starsRef.current.find((s) => s.id === hitId);
        if (found) {
          sound.playTabTick();
          gentlyFrameStar(found);
        }
      }
    };

    renderer.domElement.addEventListener("pointermove", onPointerMove, { passive: true });
    renderer.domElement.addEventListener("pointerdown", onPointerDown, { passive: true });
    renderer.domElement.addEventListener("pointerup", onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (document.hidden) return;

      const t = clock.getElapsedTime();
      galaxyGroup.rotation.y = t * 0.009;

      // Subtle slow cosmic expansion
      const expansion = 1 + Math.min(0.25, t * 0.001);
      galaxyGroup.scale.setScalar(expansion);

      if (cameraGoalRef.current) {
        camera.position.lerp(cameraGoalRef.current.pos, 0.038);
        controls.target.lerp(cameraGoalRef.current.target, 0.045);
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.25 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.15
        ) {
          cameraGoalRef.current = null;
        }
      }

      const curActive = activeIdRef.current;
      for (const [id, entry] of starEntries.entries()) {
        const isLit = id === curActive;
        const age = Math.min(1, Math.max(0, (t - entry.bornAt) / 1.1));
        const birthEase = 1 - Math.pow(1 - age, 3);
        entry.core.scale.setScalar((isLit ? 1.25 : 1.0) * birthEase);
        entry.goldenGlare.scale.setScalar((isLit ? 5.2 : 3.6) * birthEase);
      }

      for (let i = activeBirths.length - 1; i >= 0; i--) {
        const b = activeBirths[i];
        const p = (t - b.startTime) / b.duration;
        if (p >= 1) {
          galaxyGroup.remove(b.group);
          b.nebula.geometry.dispose();
          (b.nebula.material as THREE.Material).dispose();
          b.protoCloud.material.dispose();
          b.shockwave.geometry.dispose();
          (b.shockwave.material as THREE.Material).dispose();
          b.flash.material.dispose();
          activeBirths.splice(i, 1);
          continue;
        }

        const posAttr = b.nebula.geometry.getAttribute("position") as THREE.BufferAttribute;
        const collapse =
          p < 0.44
            ? 1 - Math.pow(p / 0.44, 2.0) * 0.88
            : 0.12 + ((p - 0.44) / 0.56) * 0.68;
        const spin = p * 5.2;
        const cosS = Math.cos(spin);
        const sinS = Math.sin(spin);
        for (let j = 0; j < posAttr.count; j++) {
          const ox = b.nebulaOrig[j * 3] * collapse;
          const oy = b.nebulaOrig[j * 3 + 1] * collapse;
          const oz = b.nebulaOrig[j * 3 + 2] * collapse;
          posAttr.setXYZ(j, ox * cosS - oz * sinS, oy, ox * sinS + oz * cosS);
        }
        posAttr.needsUpdate = true;
        const nMat = b.nebula.material as THREE.PointsMaterial;
        nMat.opacity = p < 0.18 ? (p / 0.18) * 0.72 : Math.max(0, (1 - p) * 0.72);

        const cloudP = Math.sin(Math.min(1, p / 0.75) * Math.PI);
        b.protoCloud.scale.setScalar(2.0 + cloudP * 6.5);
        b.protoCloud.material.opacity = cloudP * 0.34;

        const flashP = Math.max(0, Math.min(1, (p - 0.38) / 0.42));
        const flashScale = flashP > 0 ? Math.sin(flashP * Math.PI) * 10.5 : 0.1;
        b.flash.scale.set(flashScale, flashScale, 1);
        b.flash.material.opacity = flashP > 0 ? Math.sin(flashP * Math.PI) * 0.82 : 0;

        b.shockwave.lookAt(camera.position);
        const ringP = Math.max(0, Math.min(1, (p - 0.42) / 0.55));
        b.shockwave.scale.setScalar(0.5 + ringP * 10.5);
        (b.shockwave.material as THREE.MeshBasicMaterial).opacity = ringP > 0 ? (1 - ringP) * 0.5 : 0;
      }

      controls.update();
      composer.render();
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      controls.removeEventListener("start", onControlStart);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      controls.dispose();
      discGeo.dispose();
      discMat.dispose();
      milkyWayDiscTex.dispose();
      galGeo.dispose();
      bgGeo.dispose();
      steadyStarMat.dispose();
      coreGeo.dispose();
      coreMatShared.dispose();
      hitGeo.dispose();
      hitMat.dispose();
      softGlowTex.dispose();
      goldenGlareTex.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      syncStarsFnRef.current = null;
      triggerBirthFnRef.current = null;
      localToWorldFnRef.current = null;
    };
  }, []);

  const activeStar = stars.find((s) => s.id === activeId) ?? stars[0] ?? null;

  const handleBirthStar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (draft.trim().length < 3 || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    const timeLabel = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit"
    })
      .format(new Date())
      .toLowerCase();

    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: draft.trim(), timeLabel, season: "winter", tint: "gold" })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not birth star.");
      } else {
        const created: UniverseStar = data.note;
        locallyBirthedIds.current.add(created.id);
        sound.playCopyChime();
        setDraft("");
        setComposerOpen(false);
        setIsBirthing(true);

        const birthPos = getGalaxyStarPosition(created);
        frameStarPosition(birthPos, 22);
        triggerBirthFnRef.current?.(birthPos);

        window.setTimeout(() => {
          setStars((prev) => (prev.some((s) => s.id === created.id) ? prev : [created, ...prev]));
          setActiveId(created.id);
        }, 1600);

        window.setTimeout(() => {
          setIsBirthing(false);
        }, 3800);
      }
    } catch {
      setErrorMsg("Could not reach the universe—try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const driftToAnotherStar = () => {
    if (stars.length === 0) return;
    sound.playTabTick();
    const pool = stars.length > 1 ? stars.filter((s) => s.id !== activeId) : stars;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) gentlyFrameStar(pick);
  };

  return (
    <div className="universe-page">
      <div ref={mountRef} className="moon-3d-mount" />

      {/* Minimal Astronomical Observatory Corner Frame */}
      <header className="obs-top">
        <button
          type="button"
          className="obs-link icon-trigger"
          onClick={() => {
            sound.playTabTick();
            onBackHome();
          }}
        >
          <ArrowIcon direction="left" size={14} />
          <SunIcon size={15} />
          <span>salt &amp; pixels</span>
        </button>

        <span className="obs-coords">
          {stars.length} {stars.length === 1 ? "WISH" : "WISHES"} IN THE MILKY WAY
        </span>
      </header>

      {/* Bottom Observatory Corners: Left = Active Wish, Right = Actions */}
      {!composerOpen && (
        <footer className="obs-bottom">
          <div className="obs-wish-corner" aria-live="polite">
            <AnimatePresence mode="wait">
              {isBirthing ? (
                <motion.p
                  key="birthing"
                  className="obs-birthing-note"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                >
                  ✦ A nebula gathers… a star is being born.
                </motion.p>
              ) : activeStar ? (
                <motion.div
                  key={activeStar.id}
                  initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
                  animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                  exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                  transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                >
                  <p className="obs-wish-text">“{activeStar.text}”</p>
                  <span className="obs-wish-meta">
                    born {activeStar.timeLabel} · {activeStar.season}
                  </span>
                </motion.div>
              ) : (
                <motion.p
                  key="quiet"
                  className="obs-quiet-hint"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.6 }}
                >
                  Drag to orbit the Milky Way · scroll to zoom · birth the first star
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <div className="obs-actions-corner">
            {stars.length > 0 && (
              <button type="button" className="obs-link" onClick={driftToAnotherStar}>
                <RandomSparkIcon size={14} />
                <span>Drift</span>
              </button>
            )}

            <SharePopover
              variant="universe"
              align="right"
              direction="up"
              label="Share"
              filename={activeStar ? `salt-and-pixels-star-${activeStar.id}` : "salt-and-pixels-universe"}
              options={
                activeStar
                  ? {
                      theme: "universe",
                      eyebrow: "a star in the milky way",
                      title: `“${activeStar.text}”`,
                      meta: `born ${activeStar.timeLabel} · ${activeStar.season}`,
                      accent: "gold",
                      cleanPath: "/universe"
                    }
                  : {
                      theme: "universe",
                      eyebrow: "salt & pixels observatory",
                      title: "Birth a star in a quiet expanding Milky Way.",
                      meta: `${stars.length} ${stars.length === 1 ? "wish" : "wishes"} in the galaxy`,
                      accent: "gold",
                      cleanPath: "/universe"
                    }
              }
            />

            <button
              type="button"
              className="obs-birth-trigger"
              onClick={() => {
                sound.playPageFlip();
                setErrorMsg(null);
                setComposerOpen(true);
              }}
            >
              <span>✦ Birth a star</span>
            </button>
          </div>
        </footer>
      )}

      {/* Borderless Full-Sky Wish Composer Overlay (No Color Picker — Pure Star + Golden Glare) */}
      <AnimatePresence>
        {composerOpen && (
          <motion.div
            className="obs-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setComposerOpen(false);
            }}
          >
            <motion.form
              className="obs-composer"
              onSubmit={handleBirthStar}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              <p className="obs-composer-eyebrow">NEW STAR IN THE MILKY WAY</p>
              <h1 className="obs-composer-heading">Make a wish.</h1>

              <textarea
                className="obs-composer-input"
                rows={2}
                maxLength={180}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a wish, a quiet hope, or a note for whoever finds this star…"
                autoFocus
              />

              <div className="obs-composer-bar">
                <span className="obs-char-count">{180 - draft.length} characters left</span>

                <div className="obs-composer-actions">
                  <button
                    type="button"
                    className="obs-cancel-btn"
                    onClick={() => setComposerOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="obs-release-btn"
                    disabled={draft.trim().length < 3 || submitting}
                  >
                    {submitting ? "Gathering…" : "Release into space ✦"}
                  </button>
                </div>
              </div>

              {errorMsg && <p className="obs-error">{errorMsg}</p>}
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
