import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createSurfacePbr } from '../lib/three/surfacePbr';
import { sfx } from '../lib/audio';
import {
  createPlanarReflector,
  createPostPipeline,
  createRainSystem,
  createVolumetricBeamMaterial,
} from '../lib/three/atmosphere';
import { applyParallaxOcclusionMapping } from '../lib/three/shaders';
import {
  PHOTOSCAN_TEXTURES,
  createStudioContext,
  loadPhotoscannedPBR,
} from '../lib/three/studio';
import type { GameComponentProps } from '../types';

const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const BOARD_R = 2.0;

function scoreAtLocal(x: number, y: number): { points: number; label: string } {
  const dist = Math.hypot(x, y);
  const ratio = dist / BOARD_R;

  if (ratio <= 0.068) return { points: 50, label: 'BULLSEYE · 50' };
  if (ratio <= 0.145) return { points: 25, label: 'OUTER BULL · 25' };
  if (ratio > 1.0) return { points: 0, label: 'MISS' };

  // Clockwise angle from +Y axis (top = sector 20)
  let angle = Math.atan2(x, y) + Math.PI / 20;
  if (angle < 0) angle += Math.PI * 2;
  if (angle >= Math.PI * 2) angle -= Math.PI * 2;
  const idx = Math.floor(angle / ((Math.PI * 2) / 20)) % 20;
  const base = SECTORS[idx];

  if (ratio >= 0.54 && ratio <= 0.635) return { points: base * 3, label: `TRIPLE ${base} · ${base * 3}` };
  if (ratio >= 0.90 && ratio <= 1.0) return { points: base * 2, label: `DOUBLE ${base} · ${base * 2}` };
  return { points: base, label: `${base}` };
}

function paintDartboardAlbedo(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.42;

  ctx.fillStyle = '#111216';
  ctx.fillRect(0, 0, size, size);

  const seg = (Math.PI * 2) / 20;
  for (let i = 0; i < 20; i++) {
    const a0 = -Math.PI / 2 - seg / 2 + i * seg;
    const a1 = a0 + seg;
    const isDark = i % 2 === 0;
    const single = isDark ? '#18181b' : '#f1e5cb';
    const ring = isDark ? '#c81e1e' : '#047857';

    ctx.fillStyle = single;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r * 0.9, a0, a1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.arc(cx, cy, r * 0.9, a1, a0, true);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.635, a0, a1);
    ctx.arc(cx, cy, r * 0.54, a1, a0, true);
    ctx.closePath();
    ctx.fill();

    // Sector numbers
    const mid = a0 + seg / 2;
    ctx.fillStyle = '#f3f4f6';
    ctx.font = '700 42px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      String(SECTORS[i]),
      cx + Math.cos(mid) * (r * 1.11),
      cy + Math.sin(mid) * (r * 1.11),
    );
  }

  ctx.fillStyle = '#047857';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.145, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#c81e1e';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.068, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildProceduralDart(
  brassMat: THREE.MeshStandardMaterial,
  steelMat: THREE.MeshStandardMaterial,
  flightMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();

  // Sharp steel point along -Z (pointing straight into the board)
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.24, 12), steelMat);
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -0.12;
  g.add(tip);

  // Knurled LatheGeometry brass barrel
  const barrelPts = [
    new THREE.Vector2(0.016, 0),
    new THREE.Vector2(0.044, 0.06),
    new THREE.Vector2(0.052, 0.2),
    new THREE.Vector2(0.046, 0.34),
    new THREE.Vector2(0.032, 0.44),
    new THREE.Vector2(0.018, 0.48),
  ];
  const barrelGeo = new THREE.LatheGeometry(barrelPts, 18);
  barrelGeo.rotateX(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, brassMat);
  barrel.castShadow = true;
  g.add(barrel);

  // Knurled grip rings along brass barrel
  for (const rz of [0.11, 0.2, 0.29]) {
    const knurl = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.006, 6, 18), steelMat);
    knurl.position.z = rz;
    g.add(knurl);
  }

  // Shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.34, 10), steelMat);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.64;
  g.add(shaft);

  // Crossed Extruded Flights
  const flightShape = new THREE.Shape();
  flightShape.moveTo(0, 0);
  flightShape.lineTo(0.28, 0.14);
  flightShape.lineTo(0.32, 0);
  flightShape.lineTo(0.28, -0.14);
  flightShape.closePath();
  const flightGeo = new THREE.ExtrudeGeometry(flightShape, { depth: 0.006, bevelEnabled: false });
  flightGeo.translate(0, 0, -0.003);

  for (let i = 0; i < 2; i++) {
    const f = new THREE.Mesh(flightGeo, flightMat);
    f.rotation.y = -Math.PI / 2;
    f.rotation.z = (i * Math.PI) / 2;
    f.position.z = 0.62;
    g.add(f);
  }

  return g;
}

type Mode = 'classic' | '301';

export function DartsGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  onGameOver,
  resetSignal,
}: GameComponentProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef(phase);
  const soundRef = useRef(soundEnabled);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onScoreChangeRef = useRef(onScoreChange);
  const onGameOverRef = useRef(onGameOver);

  phaseRef.current = phase;
  soundRef.current = soundEnabled;
  onPhaseChangeRef.current = onPhaseChange;
  onScoreChangeRef.current = onScoreChange;
  onGameOverRef.current = onGameOver;

  const [mode, setMode] = useState<Mode>('classic');
  const modeRef = useRef<Mode>('classic');
  const [dartsLeft, setDartsLeft] = useState(15);
  const [scoreUi, setScoreUi] = useState(0);
  const [callout, setCallout] = useState('');

  const actionsRef = useRef<{
    setPointerNorm: (nx: number, ny: number) => void;
    throwDart: () => void;
    reset: (m?: Mode) => void;
  }>({ setPointerNorm: () => {}, throwDart: () => {}, reset: () => {} });

  const prevResetRef = useRef(resetSignal);

  useEffect(() => {
    modeRef.current = mode;
    actionsRef.current.reset(mode);
  }, [mode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = createStudioContext(container);
    const { renderer, scene, maxAnisotropy, scheduleNext } = studio;

    scene.background = new THREE.Color(0x131720);
    scene.fog = new THREE.FogExp2(0x161b26, 0.042);

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      40,
    );
    camera.position.set(0, 0.15, 7.6);
    camera.lookAt(0, 0, 0);

    const post = createPostPipeline({
      renderer,
      scene,
      camera,
      width: Math.max(320, container.clientWidth),
      height: Math.max(240, container.clientHeight),
      isSoftwareGl: studio.isSoftwareGl,
      colorGrade: {
        exposure: 1.05,
        contrast: 1.1,
        saturation: 1.14,
        shadowTint: 0x1a2e4a,
        highlightTint: 0xffd796,
        splitStrength: 0.2,
        vignette: 0.32,
        grain: 0.014,
      },
    });

    const hemi = new THREE.HemisphereLight(0xfde6ba, 0x1b2434, 0.72);
    scene.add(hemi);

    const spot = new THREE.SpotLight(0xfff1d6, 36, 18, 0.65, 0.45, 1.2);
    spot.position.set(1.2, 3.6, 5.2);
    spot.castShadow = !studio.isSoftwareGl;
    spot.shadow.mapSize.set(1024, 1024);
    scene.add(spot);

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.5);
    rim.position.set(-4, -1, 3);
    scene.add(rim);

    // Photoscanned sisal bristle PBR + dark weathered timber backboard wall
    const sisalPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.sisalDart, {
      repeatX: 4,
      repeatY: 4,
      anisotropy: maxAnisotropy,
      normalStrength: 3.4,
      roughnessBase: 0.78,
      roughnessRange: 0.2,
    });
    const wallPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.jungleBark, {
      repeatX: 3,
      repeatY: 2.5,
      anisotropy: maxAnisotropy,
      normalStrength: 2.8,
      roughnessBase: 0.62,
      roughnessRange: 0.3,
    });

    const wallMat = new THREE.MeshStandardMaterial({
      map: wallPbr.map,
      normalMap: wallPbr.normalMap,
      roughnessMap: wallPbr.roughnessMap,
      displacementMap: wallPbr.displacementMap,
      displacementScale: 0.05,
      roughness: 0.85,
      color: 0x6b6259,
    });
    applyParallaxOcclusionMapping(wallMat, wallPbr.displacementMap, {
      heightScale: 0.044,
      minLayers: 6,
      maxLayers: 15,
      shadowStrength: 0.4,
      cacheKey: 'darts_wall_pom',
    });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(16, 12, 40, 32), wallMat);
    wall.position.z = -0.35;
    wall.receiveShadow = true;
    scene.add(wall);

    // Dartboard cabinet surround ring
    const surroundTex = paintDartboardAlbedo();
    surroundTex.anisotropy = maxAnisotropy;

    const boardDiscGeo = new THREE.CircleGeometry(BOARD_R / 0.84, 72);
    const boardMat = new THREE.MeshStandardMaterial({
      map: surroundTex,
      normalMap: sisalPbr.normalMap,
      normalScale: new THREE.Vector2(1.4, 1.4),
      displacementMap: sisalPbr.displacementMap,
      displacementScale: 0.012,
      roughnessMap: sisalPbr.roughnessMap,
      aoMap: sisalPbr.aoMap,
      roughness: 0.9,
      metalness: 0.02,
    });
    applyParallaxOcclusionMapping(boardMat, sisalPbr.displacementMap, {
      heightScale: 0.016,
      minLayers: 6,
      maxLayers: 14,
      shadowStrength: 0.28,
      heightUvScale: 4.0,
      cacheKey: 'darts_sisal_pom',
    });
    const boardDisc = new THREE.Mesh(boardDiscGeo, boardMat);
    boardDisc.receiveShadow = true;
    scene.add(boardDisc);

    // Thick wood rim cylinder behind dartboard
    const rimMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(BOARD_R / 0.84 + 0.08, BOARD_R / 0.84 + 0.08, 0.3, 64),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.48, metalness: 0.25 }),
    );
    rimMesh.rotation.x = Math.PI / 2;
    rimMesh.position.z = -0.16;
    scene.add(rimMesh);

    // Detailed openable mahogany dartboard cabinet with brass corner hardware
    const cabinetMat = new THREE.MeshStandardMaterial({
      map: wallPbr.map,
      normalMap: wallPbr.normalMap,
      roughness: 0.46,
      metalness: 0.08,
      color: 0x5c3621,
    });
    const brassFrameMat = new THREE.MeshStandardMaterial({
      color: 0xd9a05b,
      roughness: 0.26,
      metalness: 0.9,
    });
    const cabHalf = 2.68;
    const cabDepth = 0.46;
    for (const side of [-1, 1]) {
      const stile = new THREE.Mesh(new THREE.BoxGeometry(0.18, cabHalf * 2 + 0.2, cabDepth), cabinetMat);
      stile.position.set(side * (cabHalf + 0.06), 0, -0.14);
      scene.add(stile);
      const railH = new THREE.Mesh(new THREE.BoxGeometry(cabHalf * 2 + 0.3, 0.18, cabDepth), cabinetMat);
      railH.position.set(0, side * (cabHalf + 0.06), -0.14);
      scene.add(railH);

      // Hinged open side cabinet door wings
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, cabHalf * 2, 0.08), cabinetMat);
      door.position.set(side * (cabHalf + 0.56), 0, 0.38);
      door.rotation.y = side * -0.52;
      scene.add(door);

      // Brass hinges
      for (const hy of [-1.6, 1.6]) {
        const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.22, 10), brassFrameMat);
        hinge.position.set(side * (cabHalf + 0.15), hy, 0.08);
        scene.add(hinge);
      }
    }

    // 360-degree brass LED halo light ring around the board
    const haloGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffb347,
      emissiveIntensity: 0.95,
      roughness: 0.2,
    });
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(BOARD_R / 0.84 + 0.24, 0.035, 10, 72), haloGlowMat);
    haloRing.position.z = 0.26;
    scene.add(haloRing);
    for (let a = 0; a < 4; a++) {
      const ang = (a * Math.PI) / 2 + Math.PI / 4;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 8), brassFrameMat);
      arm.rotation.x = Math.PI / 2;
      arm.position.set(Math.cos(ang) * (BOARD_R / 0.84 + 0.22), Math.sin(ang) * (BOARD_R / 0.84 + 0.22), 0.06);
      scene.add(arm);
    }

    // Reflective polished mahogany bar shelf below cabinet (planar Reflector)
    const shelfY = -2.85;
    const shelfReflector = createPlanarReflector({
      width: 11.2,
      height: 2.2,
      isSoftwareGl: studio.isSoftwareGl,
      color: 0x5c4230,
      textureSize: 512,
    });
    shelfReflector.mesh.position.set(0, shelfY, 0.72);
    scene.add(shelfReflector.mesh);

    const shelfTopMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2316,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: shelfReflector.isRealReflector,
      opacity: shelfReflector.isRealReflector ? 0.56 : 1.0,
    });
    const shelfTop = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.06, 2.2), shelfTopMat);
    shelfTop.position.set(0, shelfY - 0.02, 0.72);
    scene.add(shelfTop);

    // Rainy side pub window casting moody blue light & animated rain streaks
    const winBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 4.6),
      new THREE.MeshBasicMaterial({ color: 0x1e4066 }),
    );
    winBg.position.set(-5.25, 0.25, -0.32);
    scene.add(winBg);
    for (const [wx, wy, ww, wh] of [
      [-6.2, 0.25, 0.14, 4.74],
      [-4.3, 0.25, 0.14, 4.74],
      [-5.25, 2.55, 2.04, 0.14],
      [-5.25, -2.05, 2.04, 0.14],
      [-5.25, 0.25, 1.9, 0.08],
      [-5.25, 0.25, 0.08, 4.6],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, 0.12), cabinetMat);
      m.position.set(wx, wy, -0.26);
      scene.add(m);
    }
    const rain = createRainSystem({
      count: 140,
      width: 1.85,
      height: 4.5,
      depth: 0.25,
      center: new THREE.Vector3(-5.25, 0.25, -0.2),
      speed: 11,
      streakLength: 0.42,
      windX: -0.9,
      windZ: 0.0,
      color: 0xaad8ff,
      opacity: 0.48,
    });
    scene.add(rain.group);

    // Volumetric overhead warm spotlight cone & cool window rainlight beam
    const spotBeamMat = createVolumetricBeamMaterial({ color: 0xffd796, opacity: 0.1, fadePower: 1.85 });
    const spotBeamGeo = new THREE.CylinderGeometry(0.55, 2.85, 5.2, 18, 1, true);
    const spotBeam = new THREE.Mesh(spotBeamGeo, spotBeamMat);
    spotBeam.position.set(0.1, 2.2, 1.25);
    spotBeam.rotation.x = 0.34;
    scene.add(spotBeam);

    const winBeamMat = createVolumetricBeamMaterial({ color: 0x6ba6e5, opacity: 0.08, fadePower: 1.7 });
    const winBeamGeo = new THREE.CylinderGeometry(0.65, 2.2, 6.2, 16, 1, true);
    const winBeam = new THREE.Mesh(winBeamGeo, winBeamMat);
    winBeam.position.set(-3.4, 0.2, 0.85);
    winBeam.rotation.z = -1.25;
    scene.add(winBeam);

    // Real 3D Metallic Wire Spider
    const wireMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.22,
      metalness: 0.94,
    });
    for (const r of [BOARD_R, BOARD_R * 0.9, BOARD_R * 0.635, BOARD_R * 0.54, BOARD_R * 0.145, BOARD_R * 0.068]) {
      const torus = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 72), wireMat);
      torus.position.z = 0.022;
      scene.add(torus);
    }
    const seg = (Math.PI * 2) / 20;
    for (let i = 0; i < 20; i++) {
      const a = -Math.PI / 2 - seg / 2 + i * seg;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.011, BOARD_R, 0.012), wireMat);
      spoke.rotation.z = a + Math.PI / 2;
      spoke.position.set(
        Math.cos(a) * (BOARD_R * 0.5),
        Math.sin(a) * (BOARD_R * 0.5),
        0.022,
      );
      scene.add(spoke);
    }

    // 3D aiming crosshair ring floating cleanly right in front of the board
    const reticle = new THREE.Group();
    const retMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 });
    const retRing = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.012, 8, 28), retMat);
    reticle.add(retRing);
    for (const [rx, ry, rz] of [
      [0.2, 0, 0],
      [-0.2, 0, 0],
      [0, 0.2, Math.PI / 2],
      [0, -0.2, Math.PI / 2],
    ]) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.01), retMat);
      tick.position.set(rx, ry, 0);
      tick.rotation.z = rz;
      reticle.add(tick);
    }
    reticle.position.z = 0.14;
    scene.add(reticle);

    // Materials for procedural darts
    const brassMat = new THREE.MeshPhysicalMaterial({ color: 0xf59e0b, roughness: 0.22, metalness: 0.92 });
    const steelMat = new THREE.MeshPhysicalMaterial({ color: 0xd1d5db, roughness: 0.2, metalness: 0.95 });
    const flightMat = new THREE.MeshPhysicalMaterial({ color: 0x2563eb, roughness: 0.45, metalness: 0.1 });

    // PBR surface maps for every dart and board metal
    const knurlPbr = createSurfacePbr('knurl', 3);
    const brushedPbr = createSurfacePbr('brushed', 2);
    const weavePbr = createSurfacePbr('weave', 6);
    const applyPbr = (mat: THREE.MeshStandardMaterial, set: typeof knurlPbr, depth: number) => {
      mat.normalMap = set.normalMap;
      mat.roughnessMap = set.roughnessMap;
      mat.normalScale.set(depth, depth);
      mat.needsUpdate = true;
    };
    applyPbr(brassMat, knurlPbr, 0.8);
    brassMat.roughness = 0.34;
    applyPbr(steelMat, brushedPbr, 0.4);
    applyPbr(flightMat, weavePbr, 0.6);
    flightMat.clearcoat = 0.6;
    flightMat.clearcoatRoughness = 0.15;
    applyPbr(brassFrameMat, brushedPbr, 0.35);
    applyPbr(wireMat, brushedPbr, 0.3);
    applyPbr(cabinetMat, brushedPbr, 0.25);

    const stuckGroup = new THREE.Group();
    scene.add(stuckGroup);
    const stuckDarts: THREE.Group[] = [];

    let flyingDart: { mesh: THREE.Group; targetX: number; targetY: number; t: number } | null = null;
    let pointerX = 0;
    let pointerY = 0;
    let swayTime = 0;
    let score = 0;
    let throws = 0;
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    const getAim = () => {
      const t = swayTime;
      return {
        x: Math.max(-2.25, Math.min(2.25, pointerX + Math.sin(t * 2.2) * 0.16 + Math.cos(t * 1.1) * 0.07)),
        y: Math.max(-2.25, Math.min(2.25, pointerY + Math.cos(t * 1.8) * 0.14 + Math.sin(t * 1.3) * 0.06)),
      };
    };

    const landDart = (x: number, y: number, dartMesh: THREE.Group) => {
      stuckDarts.push(dartMesh);
      if (stuckDarts.length > 6) {
        const old = stuckDarts.shift()!;
        stuckGroup.remove(old);
      }

      const res = scoreAtLocal(x, y);
      throws += 1;
      setCallout(res.label);

      if (res.points >= 50) sfx.win(soundRef.current);
      else if (res.points >= 25) sfx.perfect(soundRef.current);
      else sfx.dart(soundRef.current);

      if (modeRef.current === 'classic') {
        score += res.points;
        setScoreUi(score);
        onScoreChangeRef.current(score);
        const left = 15 - throws;
        setDartsLeft(left);
        if (left <= 0) {
          onGameOverRef.current(score, `Scored ${score} in 15 darts`);
        }
      } else {
        const remaining = score - res.points;
        if (remaining === 0) {
          score = 0;
          setScoreUi(0);
          const bonus = Math.max(50, 400 - throws * 10);
          onScoreChangeRef.current(bonus);
          sfx.win(soundRef.current);
          onGameOverRef.current(bonus, `Checkout in ${throws} darts!`);
        } else if (remaining < 0) {
          setCallout(`Bust! Stay on ${score}`);
        } else {
          score = remaining;
          setScoreUi(remaining);
        }
        const left = 30 - throws;
        setDartsLeft(left);
        if (left <= 0 && remaining !== 0) {
          const pts = Math.max(0, 301 - score);
          onScoreChangeRef.current(pts);
          onGameOverRef.current(pts, `${score} left after 30 darts`);
        }
      }
    };

    const reset = (nextMode: Mode = modeRef.current) => {
      for (const d of stuckDarts) stuckGroup.remove(d);
      stuckDarts.length = 0;
      if (flyingDart) {
        stuckGroup.remove(flyingDart.mesh);
        flyingDart = null;
      }
      throws = 0;
      score = nextMode === '301' ? 301 : 0;
      setScoreUi(score);
      setDartsLeft(nextMode === 'classic' ? 15 : 30);
      setCallout('');
      onScoreChangeRef.current(score);
    };

    actionsRef.current = {
      setPointerNorm: (nx, ny) => {
        pointerX = nx * 2.55;
        pointerY = ny * 2.55;
      },
      throwDart: () => {
        if (phaseRef.current === 'IDLE') {
          onPhaseChangeRef.current('PLAYING');
          return;
        }
        if (phaseRef.current !== 'PLAYING' || flyingDart) return;
        const aim = getAim();
        const mesh = buildProceduralDart(brassMat, steelMat, flightMat);
        mesh.position.set(aim.x, aim.y - 0.5, 4.8);
        stuckGroup.add(mesh);
        flyingDart = { mesh, targetX: aim.x, targetY: aim.y, t: 0 };
      },
      reset,
    };

    let lastW = Math.max(320, container.clientWidth);
    let lastH = Math.max(240, container.clientHeight);
    let resizeRaf = 0;
    const handleResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        if (!container || disposed) return;
        const w = Math.max(320, container.clientWidth);
        const h = Math.max(240, container.clientHeight);
        if (w === lastW && h === lastH) return;
        lastW = w;
        lastH = h;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
        post.resize(w, h);
      });
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      swayTime += dt;

      if (phaseRef.current === 'PLAYING') {
        const aim = getAim();
        reticle.visible = !flyingDart;
        reticle.position.x = aim.x;
        reticle.position.y = aim.y;

        if (flyingDart) {
          flyingDart.t += dt * 4.8;
          const t = Math.min(1, flyingDart.t);
          const arcY = Math.sin(t * Math.PI) * 0.45;
          flyingDart.mesh.position.set(
            THREE.MathUtils.lerp(flyingDart.targetX * 0.85, flyingDart.targetX, t),
            THREE.MathUtils.lerp(flyingDart.targetY - 0.45, flyingDart.targetY, t) + arcY,
            THREE.MathUtils.lerp(4.8, 0.14, t),
          );
          flyingDart.mesh.rotation.x = (1 - t) * 0.25 - 0.08;
          flyingDart.mesh.rotation.z = t * Math.PI * 1.5;

          if (t >= 1) {
            const done = flyingDart;
            flyingDart = null;
            done.mesh.position.set(done.targetX, done.targetY, 0.15);
            done.mesh.rotation.set(-0.08, (Math.random() - 0.5) * 0.12, Math.random() * Math.PI * 2);
            landDart(done.targetX, done.targetY, done.mesh);
          }
        }
      } else {
        reticle.visible = false;
      }

      rain.update(dt);
      const tNow = performance.now() * 0.001;
      spotBeamMat.uniforms.uTime.value = tNow;
      winBeamMat.uniforms.uTime.value = tNow;
      post.render(tNow);
      frameId = scheduleNext(tick);
    };

    if (!studio.isSoftwareGl) renderer.compile(scene, camera);
    frameId = scheduleNext(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      clearTimeout(frameId);
      ro.disconnect();
      post.dispose();
      knurlPbr.dispose();
      brushedPbr.dispose();
      weavePbr.dispose();
      shelfReflector.dispose();
      rain.dispose();
      spotBeamGeo.dispose();
      spotBeamMat.dispose();
      winBeamGeo.dispose();
      winBeamMat.dispose();
      surroundTex.dispose();
      sisalPbr.dispose();
      wallPbr.dispose();
      studio.dispose();
    };
  }, []);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      actionsRef.current.reset(modeRef.current);
    }
  }, [resetSignal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && (phaseRef.current === 'PLAYING' || phaseRef.current === 'IDLE')) {
        e.preventDefault();
        actionsRef.current.throwDart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex flex-col w-full h-full bg-[#15171C] p-3 sm:p-4 select-none">
      <div className="w-full max-w-[680px] mx-auto flex flex-wrap items-center justify-between gap-2 mb-2 text-xs text-slate-300">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-white/10">
          <button
            type="button"
            onClick={() => {
              setMode('classic');
              if (phase === 'GAME_OVER') onPhaseChange('IDLE');
            }}
            className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
              mode === 'classic' ? 'bg-white text-[#111827]' : 'text-slate-300 hover:text-white'
            }`}
          >
            15-Dart High
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('301');
              if (phase === 'GAME_OVER') onPhaseChange('IDLE');
            }}
            className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
              mode === '301' ? 'bg-white text-[#111827]' : 'text-slate-300 hover:text-white'
            }`}
          >
            301 Countdown
          </button>
        </div>

        <span className="font-mono tabular-nums">
          {mode === '301' ? 'Left' : 'Score'}: <strong className="text-white">{scoreUi}</strong> · Darts:{' '}
          <strong className="text-amber-300">{dartsLeft}</strong>
        </span>
      </div>

      <div
        ref={mountRef}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
          actionsRef.current.setPointerNorm(nx, ny);
        }}
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
          actionsRef.current.setPointerNorm(nx, ny);
          actionsRef.current.throwDart();
        }}
        className="w-full flex-1 min-h-[450px] rounded-xl overflow-hidden border border-white/10 shadow-2xl cursor-crosshair touch-none"
      />

      <p className="mt-2 text-center text-xs font-mono text-amber-300 h-4">
        {callout || 'Cabinet · Halo Ring · Shelf Reflections · Rain Window'}
      </p>
    </div>
  );
}
