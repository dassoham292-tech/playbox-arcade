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

interface PinBody {
  group: THREE.Group;
  x: number;
  z: number;
  vx: number;
  vz: number;
  rotX: number;
  rotZ: number;
  vRotX: number;
  vRotZ: number;
  standing: boolean;
  fallen: boolean;
}

const LANE_HALF_W = 1.05;
const LANE_LEN = 18.0;
const PIN_DECK_Z = -7.6;
const BALL_START_Z = 7.2;
const BALL_R = 0.24;
const PIN_R = 0.12;

function createPinGeometry(): THREE.LatheGeometry {
  // Authentic USBC bowling pin silhouette
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.095, 0.0),
    new THREE.Vector2(0.118, 0.16),
    new THREE.Vector2(0.125, 0.28),
    new THREE.Vector2(0.105, 0.42),
    new THREE.Vector2(0.056, 0.56),
    new THREE.Vector2(0.052, 0.64),
    new THREE.Vector2(0.072, 0.72),
    new THREE.Vector2(0.068, 0.8),
    new THREE.Vector2(0.04, 0.86),
    new THREE.Vector2(0.0, 0.88),
  ];
  return new THREE.LatheGeometry(pts, 22);
}

function buildPinMesh(
  geo: THREE.LatheGeometry,
  bodyMat: THREE.MeshPhysicalMaterial,
  stripeMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(geo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  for (const sy of [0.58, 0.645]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 8, 20), stripeMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = sy;
    g.add(ring);
  }
  return g;
}

function computeFrameTotals(rolls: number[]): { frameScores: (number | null)[]; labels: string[] } {
  const frameScores: (number | null)[] = Array(10).fill(null);
  const labels: string[] = Array(10).fill('');
  let i = 0;
  let total = 0;

  for (let f = 0; f < 10; f++) {
    if (i >= rolls.length) break;
    if (f < 9) {
      if (rolls[i] === 10) {
        labels[f] = 'X';
        if (i + 2 < rolls.length) {
          total += 10 + rolls[i + 1] + rolls[i + 2];
          frameScores[f] = total;
        }
        i += 1;
      } else if (i + 1 < rolls.length) {
        const a = rolls[i];
        const b = rolls[i + 1];
        const fmt = (n: number) => (n === 0 ? '-' : String(n));
        if (a + b === 10) {
          labels[f] = `${fmt(a)} /`;
          if (i + 2 < rolls.length) {
            total += 10 + rolls[i + 2];
            frameScores[f] = total;
          }
        } else {
          labels[f] = `${fmt(a)} ${fmt(b)}`;
          total += a + b;
          frameScores[f] = total;
        }
        i += 2;
      } else {
        labels[f] = rolls[i] === 0 ? '-' : String(rolls[i]);
        break;
      }
    } else {
      const rem = rolls.slice(i);
      const fmt = (n: number) => (n === 10 ? 'X' : n === 0 ? '-' : String(n));
      labels[9] = rem
        .map((n, idx) => (idx === 1 && rem[0] < 10 && rem[0] + n === 10 ? '/' : fmt(n)))
        .join(' ');
      if ((rem.length >= 2 && rem[0] + rem[1] < 10) || rem.length >= 3) {
        total += rem.reduce((s, v) => s + v, 0);
        frameScores[9] = total;
      }
    }
  }
  return { frameScores, labels };
}

function isGameComplete(rolls: number[]): boolean {
  let i = 0;
  for (let f = 0; f < 9; f++) {
    if (i >= rolls.length) return false;
    if (rolls[i] === 10) i += 1;
    else if (i + 1 < rolls.length) i += 2;
    else return false;
  }
  const tenth = rolls.slice(i);
  if (tenth.length < 2) return false;
  if (tenth[0] === 10 || tenth[0] + tenth[1] === 10) return tenth.length >= 3;
  return true;
}

export function BowlingGame({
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

  const [banner, setBanner] = useState('');
  const [rollsUi, setRollsUi] = useState<number[]>([]);
  const [frameUi, setFrameUi] = useState(1);

  const actionsRef = useRef<{
    roll: () => void;
    nudge: (dx: number) => void;
    setBallNormX: (nx: number) => void;
    reset: () => void;
  }>({ roll: () => {}, nudge: () => {}, setBallNormX: () => {}, reset: () => {} });

  const prevResetRef = useRef(resetSignal);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = createStudioContext(container);
    const { renderer, scene, maxAnisotropy, scheduleNext } = studio;

    scene.background = new THREE.Color(0x101319);
    scene.fog = new THREE.FogExp2(0x141922, 0.03);

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      60,
    );
    camera.position.set(0, 3.2, 11.2);
    camera.lookAt(0, 0.4, -3.5);

    const post = createPostPipeline({
      renderer,
      scene,
      camera,
      width: Math.max(320, container.clientWidth),
      height: Math.max(240, container.clientHeight),
      isSoftwareGl: studio.isSoftwareGl,
      colorGrade: {
        exposure: 0.53,
        contrast: 1.14,
        saturation: 1.1,
        shadowTint: 0x0e1c36,
        highlightTint: 0xe6bf8a,
        splitStrength: 0.2,
        vignette: 0.38,
        grain: 0.012,
      },
    });

    const hemi = new THREE.HemisphereLight(0xffe9c7, 0x101420, 0.38);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe8bd, 1.05);
    key.position.set(2.5, 6.5, 5.5);
    key.castShadow = !studio.isSoftwareGl;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -4;
    key.shadow.camera.right = 4;
    key.shadow.camera.top = 12;
    key.shadow.camera.bottom = -12;
    key.shadow.bias = -0.0005;
    scene.add(key);

    // Warm pendant pin-deck spotlight (dimmed)
    const pinSpot = new THREE.SpotLight(0xfff4d6, 13, 20, 0.65, 0.5, 1.3);
    pinSpot.position.set(0, 4.6, -6.2);
    pinSpot.target.position.set(0, 0, -8.1);
    scene.add(pinSpot);
    scene.add(pinSpot.target);

    // Photoscanned honey maple planks PBR + displacement
    const maplePbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.mapleLane, {
      repeatX: 1.5,
      repeatY: 7,
      anisotropy: maxAnisotropy,
      normalStrength: 2.0,
      roughnessBase: 0.16,
      roughnessRange: 0.25,
    });
    const timberPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.jungleBark, {
      repeatX: 1,
      repeatY: 4,
      anisotropy: maxAnisotropy,
      normalStrength: 3.0,
      roughnessBase: 0.55,
      roughnessRange: 0.3,
    });

    // Real-time planar mirror Reflector seated flush beneath the oiled maple lane
    const laneReflector = createPlanarReflector({
      width: LANE_HALF_W * 2,
      height: LANE_LEN,
      isSoftwareGl: studio.isSoftwareGl,
      color: 0x9b8264,
      textureSize: 1024,
    });
    laneReflector.mesh.position.set(0, -0.025, 0);
    scene.add(laneReflector.mesh);

    const laneMat = new THREE.MeshPhysicalMaterial({
      map: maplePbr.map,
      normalMap: maplePbr.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      displacementMap: maplePbr.displacementMap,
      displacementScale: 0.01,
      roughnessMap: maplePbr.roughnessMap,
      aoMap: maplePbr.aoMap,
      roughness: 0.28,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: laneReflector.isRealReflector,
      opacity: laneReflector.isRealReflector ? 0.52 : 1.0,
    });
    applyParallaxOcclusionMapping(laneMat, maplePbr.displacementMap, {
      heightScale: 0.014,
      minLayers: 5,
      maxLayers: 12,
      shadowStrength: 0.24,
      cacheKey: 'bowling_maple_pom',
    });

    const laneGeo = new THREE.PlaneGeometry(LANE_HALF_W * 2, LANE_LEN, 28, 64);
    laneGeo.rotateX(-Math.PI / 2);
    const lane = new THREE.Mesh(laneGeo, laneMat);
    lane.receiveShadow = true;
    scene.add(lane);

    // Detailed inlaid wooden aiming arrows & foul dots along the lane
    const inlayMat = new THREE.MeshStandardMaterial({
      color: 0x2b1d12,
      roughness: 0.35,
      metalness: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const arrowGeo = new THREE.ConeGeometry(0.055, 0.26, 3);
    arrowGeo.rotateX(-Math.PI / 2);
    arrowGeo.scale(1.0, 0.12, 1.0);
    for (let a = -3; a <= 3; a++) {
      const arrow = new THREE.Mesh(arrowGeo, inlayMat);
      arrow.position.set(a * 0.24, 0.012, 2.2 - Math.abs(a) * 0.28);
      scene.add(arrow);
    }

    // Gutters (curved dark troughs) + neon LED edge strips
    const gutterMat = new THREE.MeshStandardMaterial({ color: 0x161412, roughness: 0.36, metalness: 0.35 });
    const gutterGeo = new THREE.CylinderGeometry(0.18, 0.18, LANE_LEN, 14, 1, false, Math.PI, Math.PI);
    gutterGeo.rotateX(Math.PI / 2);
    const neonCyanMat = new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    const neonAmberMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      roughness: 0.14,
      metalness: 0.96,
    });
    for (const side of [-1, 1]) {
      const gutter = new THREE.Mesh(gutterGeo, gutterMat);
      gutter.position.set(side * (LANE_HALF_W + 0.18), 0.0, 0);
      gutter.receiveShadow = true;
      scene.add(gutter);

      const led = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.04, LANE_LEN - 1.2), neonCyanMat);
      led.position.set(side * (LANE_HALF_W + 0.34), 0.06, 0);
      scene.add(led);

      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, LANE_LEN, 10), chromeMat);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(side * (LANE_HALF_W + 0.34), 0.56, 0);
      scene.add(rail);
    }

    // Side walnut kickback walls with photoscanned wood PBR + POM
    const wallMat = new THREE.MeshStandardMaterial({
      map: timberPbr.map,
      normalMap: timberPbr.normalMap,
      roughnessMap: timberPbr.roughnessMap,
      roughness: 0.7,
      metalness: 0.08,
      color: 0x9c724e,
    });
    applyParallaxOcclusionMapping(wallMat, timberPbr.displacementMap, {
      heightScale: 0.036,
      minLayers: 6,
      maxLayers: 14,
      shadowStrength: 0.36,
      cacheKey: 'bowling_walnut_pom',
    });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.6, LANE_LEN), wallMat);
      wall.position.set(side * (LANE_HALF_W + 0.48), 0.25, 0);
      wall.receiveShadow = true;
      scene.add(wall);
    }

    // Ball return console + spare house balls parked to the left of approach
    const returnGroup = new THREE.Group();
    const consoleBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.52, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.34, metalness: 0.45 }),
    );
    consoleBody.position.y = 0.26;
    returnGroup.add(consoleBody);
    const chromeTrim = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 2.24), chromeMat);
    chromeTrim.position.y = 0.53;
    returnGroup.add(chromeTrim);
    const spareColors = [0xdc2626, 0x059669];
    spareColors.forEach((col, idx) => {
      const sb = new THREE.Mesh(
        new THREE.SphereGeometry(BALL_R * 0.92, 20, 20),
        new THREE.MeshPhysicalMaterial({
          color: col,
          roughness: 0.16,
          metalness: 0.25,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
        }),
      );
      sb.position.set(0, 0.55 + BALL_R * 0.85, -0.45 + idx * 0.68);
      returnGroup.add(sb);
    });
    returnGroup.position.set(-(LANE_HALF_W + 0.88), 0, 5.4);
    scene.add(returnGroup);

    // Pinsetter hood, neon marquee strip & dark pin pit backdrop
    const hoodMat = new THREE.MeshStandardMaterial({ color: 0x1f222a, roughness: 0.48, metalness: 0.22 });
    const hood = new THREE.Mesh(new THREE.BoxGeometry(LANE_HALF_W * 2 + 1.6, 2.1, 0.9), hoodMat);
    hood.position.set(0, 2.35, -9.0);
    scene.add(hood);

    const marqueeBar = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_HALF_W * 2 + 1.2, 0.1, 0.08),
      neonAmberMat,
    );
    marqueeBar.position.set(0, 1.42, -8.52);
    scene.add(marqueeBar);

    const topNeonBar = new THREE.Mesh(
      new THREE.BoxGeometry(LANE_HALF_W * 2 + 1.2, 0.08, 0.08),
      neonCyanMat,
    );
    topNeonBar.position.set(0, 3.25, -8.52);
    scene.add(topNeonBar);

    const pitBack = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_HALF_W * 2 + 1.5, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.92 }),
    );
    pitBack.position.set(0, 0.8, -9.6);
    scene.add(pitBack);

    // Rainy arched skylight window glowing with stormy blue light above pinsetter
    const windowBack = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 2.8),
      new THREE.MeshBasicMaterial({ color: 0x1f3d5e }),
    );
    windowBack.position.set(0, 5.05, -10.8);
    scene.add(windowBack);
    for (let m = -2; m <= 2; m++) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.9, 0.12), hoodMat);
      mullion.position.set(m * 1.4, 5.05, -10.7);
      scene.add(mullion);
    }
    const rain = createRainSystem({
      count: 180,
      width: 7.4,
      height: 3.4,
      depth: 0.6,
      center: new THREE.Vector3(0, 5.0, -10.35),
      speed: 10.5,
      streakLength: 0.45,
      windX: -1.4,
      windZ: 0.0,
      color: 0xaad8ff,
      opacity: 0.42,
    });
    scene.add(rain.group);

    // Pendant lamps with volumetric light cones & structural ceiling rafters
    const lampGlassMat = new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xffa733,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.26, metalness: 0.9 });
    const beamMat = createVolumetricBeamMaterial({ color: 0xffd28a, opacity: 0.06, fadePower: 1.9 });
    const coneGeo = new THREE.CylinderGeometry(0.32, 2.1, 3.6, 18, 1, true);
    for (const lz of [-5.2, -1.0, 3.0]) {
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(LANE_HALF_W * 2 + 2.8, 0.24, 0.3), hoodMat);
      rafter.position.set(0, 5.65, lz);
      scene.add(rafter);

      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.2, 8), brassMat);
      cord.position.set(0, 4.6, lz);
      scene.add(cord);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.26, 20, 1, true), brassMat);
      shade.position.set(0, 3.5, lz);
      scene.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), lampGlassMat);
      bulb.position.set(0, 3.38, lz);
      scene.add(bulb);

      const beam = new THREE.Mesh(coneGeo, beamMat);
      beam.position.set(0, 1.72, lz);
      scene.add(beam);
    }

    // Glowing LED foul line decal
    const foulLine = new THREE.Mesh(
      new THREE.PlaneGeometry(LANE_HALF_W * 2, 0.08),
      new THREE.MeshStandardMaterial({
        color: 0xff7b24,
        emissive: 0xea580c,
        emissiveIntensity: 0.75,
        roughness: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
    foulLine.rotation.x = -Math.PI / 2;
    foulLine.position.set(0, 0.015, 5.8);
    scene.add(foulLine);

    // Bowling ball (glossy clearcoat cobalt urethane with finger holes)
    const ballGroup = new THREE.Group();
    // Metallic-flake base under a smooth clearcoat lacquer layer
    const flakes = createSurfacePbr('flakes', 4);
    const ballMat = new THREE.MeshPhysicalMaterial({
      color: 0x1d4ed8,
      roughness: 0.38,
      metalness: 0.6,
      normalMap: flakes.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    });
    const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 32), ballMat);
    ballMesh.castShadow = true;
    ballGroup.add(ballMesh);

    const holeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
    for (const [hx, hy, hz] of [
      [-0.055, 0.18, 0.14],
      [0.055, 0.18, 0.14],
      [0, 0.08, 0.21],
    ]) {
      const hole = new THREE.Mesh(new THREE.CircleGeometry(0.026, 12), holeMat);
      hole.position.set(hx, hy, hz);
      hole.lookAt(hx * 2, hy * 2, hz * 2);
      ballGroup.add(hole);
    }
    ballGroup.position.set(0, BALL_R, BALL_START_Z);
    scene.add(ballGroup);

    // Aiming guide dashed line
    const aimPts = [new THREE.Vector3(0, 0.03, 0), new THREE.Vector3(0, 0.03, -6)];
    const aimGeo = new THREE.BufferGeometry().setFromPoints(aimPts);
    const aimLine = new THREE.Line(
      aimGeo,
      new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.8 }),
    );
    scene.add(aimLine);

    // Regulation LatheGeometry pins
    const pinGeo = createPinGeometry();
    const pinBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0xf9fafb,
      roughness: 0.22,
      metalness: 0.04,
      clearcoat: 0.88,
      clearcoatRoughness: 0.1,
    });
    const pinStripeMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.28, metalness: 0.06 });

    const pinsGroup = new THREE.Group();
    let pins: PinBody[] = [];

    // GPU instancing: pin groups only hold transforms (they are not in the scene);
    // each part of a pin is drawn for all ten pins with a single draw call.
    const pinTemplate = buildPinMesh(pinGeo, pinBodyMat, pinStripeMat);
    pinTemplate.updateMatrixWorld(true);
    const pinParts: { local: THREE.Matrix4; inst: THREE.InstancedMesh }[] = [];
    pinTemplate.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, 10);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      scene.add(inst);
      pinParts.push({ local: mesh.matrixWorld.clone(), inst });
    });
    const pinMatrix = new THREE.Matrix4();
    const syncPins = () => {
      pinsGroup.updateMatrixWorld(true);
      for (const { local, inst } of pinParts) {
        inst.count = pinsGroup.children.length;
        pinsGroup.children.forEach((g, i) => inst.setMatrixAt(i, pinMatrix.multiplyMatrices(g.matrixWorld, local)));
        inst.instanceMatrix.needsUpdate = true;
      }
    };

    const spawnPins = () => {
      for (const p of pins) pinsGroup.remove(p.group);
      pins = [];
      for (let row = 0; row < 4; row++) {
        for (let i = 0; i <= row; i++) {
          const x = (i - row / 2) * 0.44;
          const z = PIN_DECK_Z - row * 0.38;
          const group = buildPinMesh(pinGeo, pinBodyMat, pinStripeMat);
          group.position.set(x, 0, z);
          pinsGroup.add(group);
          pins.push({
            group,
            x,
            z,
            vx: 0,
            vz: 0,
            rotX: 0,
            rotZ: 0,
            vRotX: 0,
            vRotZ: 0,
            standing: true,
            fallen: false,
          });
        }
      }
    };
    spawnPins();

    // Game state
    let ballX = 0;
    let ballZ = BALL_START_Z;
    let ballVx = 0;
    let ballVz = 0;
    let ballSpin = 0;
    let rolling = false;
    let aimAngle = 0;
    let aimTime = 0;
    let settleTimer = 0;
    let hitSounded = false;
    let standingBefore = 10;
    let frame = 1;
    let rollInFrame = 1;
    let rolls: number[] = [];
    let tenthPins = 10;
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    const finishRoll = () => {
      const remaining = pins.filter((p) => p.standing).length;
      const knocked = Math.max(0, standingBefore - remaining);
      rolls = [...rolls, knocked];
      setRollsUi(rolls);

      const { frameScores } = computeFrameTotals(rolls);
      const latestTotal = [...frameScores].reverse().find((s) => s !== null) ?? 0;
      onScoreChangeRef.current(latestTotal);

      if (knocked === standingBefore && (rollInFrame === 1 || (frame === 10 && tenthPins === 10))) {
        setBanner('Strike!');
        sfx.win(soundRef.current);
      } else if (remaining === 0) {
        setBanner('Spare!');
        sfx.perfect(soundRef.current);
      } else if (knocked === 0) {
        setBanner('Gutter ball');
      } else {
        setBanner(`${knocked} pin${knocked === 1 ? '' : 's'}`);
      }

      if (isGameComplete(rolls)) {
        const finalScore = frameScores[9] ?? latestTotal;
        onScoreChangeRef.current(finalScore);
        onGameOverRef.current(finalScore, `Finished 10 frames (${finalScore} pts)`);
        return;
      }

      if (frame < 10) {
        if (knocked === 10 || rollInFrame === 2) {
          frame += 1;
          rollInFrame = 1;
          spawnPins();
        } else {
          rollInFrame = 2;
          for (const p of pins) {
            if (!p.standing) pinsGroup.remove(p.group);
          }
          pins = pins.filter((p) => p.standing);
        }
      } else {
        if (remaining === 0) {
          spawnPins();
          tenthPins = 10;
        } else {
          for (const p of pins) {
            if (!p.standing) pinsGroup.remove(p.group);
          }
          pins = pins.filter((p) => p.standing);
          tenthPins = remaining;
        }
        rollInFrame += 1;
      }

      setFrameUi(frame);
      standingBefore = pins.filter((p) => p.standing).length;
      ballX = 0;
      ballZ = BALL_START_Z;
      ballVx = 0;
      ballVz = 0;
      rolling = false;
      hitSounded = false;
      settleTimer = 0;
      ballGroup.position.set(ballX, BALL_R, ballZ);
      ballGroup.rotation.set(0, 0, 0);
    };

    const reset = () => {
      rolls = [];
      frame = 1;
      rollInFrame = 1;
      tenthPins = 10;
      standingBefore = 10;
      ballX = 0;
      ballZ = BALL_START_Z;
      ballVx = 0;
      ballVz = 0;
      rolling = false;
      hitSounded = false;
      settleTimer = 0;
      ballGroup.position.set(ballX, BALL_R, ballZ);
      ballGroup.rotation.set(0, 0, 0);
      spawnPins();
      setRollsUi([]);
      setFrameUi(1);
      setBanner('');
      onScoreChangeRef.current(0);
    };

    actionsRef.current = {
      roll: () => {
        if (phaseRef.current === 'IDLE') {
          onPhaseChangeRef.current('PLAYING');
          return;
        }
        if (phaseRef.current !== 'PLAYING' || rolling) return;
        const speed = 13.5;
        rolling = true;
        ballVx = Math.sin(aimAngle) * speed;
        ballVz = -Math.cos(aimAngle) * speed;
        ballSpin = -aimAngle * 1.4;
        setBanner('');
        settleTimer = 0;
        hitSounded = false;
        sfx.click(soundRef.current);
      },
      nudge: (dx: number) => {
        if (rolling) return;
        ballX = Math.max(-LANE_HALF_W + BALL_R + 0.04, Math.min(LANE_HALF_W - BALL_R - 0.04, ballX + dx));
      },
      setBallNormX: (nx: number) => {
        if (rolling) return;
        const clamped = Math.max(-1, Math.min(1, nx));
        ballX = clamped * (LANE_HALF_W - BALL_R - 0.05);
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

      const curPhase = phaseRef.current;

      if (curPhase === 'PLAYING') {
        if (!rolling) {
          aimTime += dt * 2.1;
          aimAngle = Math.sin(aimTime) * 0.21;
          ballGroup.position.set(ballX, BALL_R, BALL_START_Z);
          aimLine.visible = true;
          const posAttr = aimGeo.attributes.position as THREE.BufferAttribute;
          posAttr.setXYZ(0, ballX, 0.03, BALL_START_Z - 0.2);
          posAttr.setXYZ(
            1,
            ballX + Math.sin(aimAngle) * 7.8,
            0.03,
            BALL_START_Z - Math.cos(aimAngle) * 7.8,
          );
          posAttr.needsUpdate = true;
        } else {
          aimLine.visible = false;
          ballVx += ballSpin * dt * 0.55;
          ballX += ballVx * dt;
          ballZ += ballVz * dt;

          // Gutter drop
          if (Math.abs(ballX) > LANE_HALF_W - 0.02) {
            ballX = ballX > 0 ? LANE_HALF_W + 0.16 : -(LANE_HALF_W + 0.16);
            ballVx = 0;
            ballGroup.position.y = BALL_R - 0.08;
          } else {
            ballGroup.position.y = BALL_R;
          }

          ballGroup.position.x = ballX;
          ballGroup.position.z = ballZ;
          ballGroup.rotation.x += (ballVz * dt) / BALL_R;
          ballGroup.rotation.z -= (ballVx * dt) / BALL_R;

          // Ball -> pin collisions
          if (Math.abs(ballX) <= LANE_HALF_W + 0.05) {
            for (const p of pins) {
              const dx = p.x - ballX;
              const dz = p.z - ballZ;
              const dist = Math.hypot(dx, dz);
              if (dist > 0 && dist < BALL_R + PIN_R + 0.03) {
                if (!hitSounded) {
                  hitSounded = true;
                  sfx.pins(soundRef.current);
                }
                const nx = dx / dist;
                const nz = dz / dist;
                p.vx += nx * 5.2 + ballVx * 0.65;
                p.vz += nz * 5.2 + ballVz * 0.58;
                p.vRotZ = -nx * 9.5 + (Math.random() - 0.5) * 4;
                p.vRotX = nz * 9.5 + (Math.random() - 0.5) * 4;
                p.standing = false;
                p.fallen = true;
                ballVx *= 0.96;
                ballVz *= 0.97;
              }
            }
          }

          // Pin -> pin chain collisions
          for (let i = 0; i < pins.length; i++) {
            const a = pins[i];
            if (!a.standing) {
              a.x += a.vx * dt;
              a.z += a.vz * dt;
              a.vx *= 0.94;
              a.vz *= 0.94;
              a.rotX += a.vRotX * dt;
              a.rotZ += a.vRotZ * dt;
              a.rotX = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, a.rotX));
              a.rotZ = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, a.rotZ));
              a.group.position.set(a.x, Math.min(0.18, Math.abs(Math.sin(a.rotX)) * 0.14), a.z);
              a.group.rotation.set(a.rotX, 0, a.rotZ);
            }
            for (let j = i + 1; j < pins.length; j++) {
              const b = pins[j];
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const dist = Math.hypot(dx, dz);
              if (dist > 0 && dist < PIN_R * 2.5 && (!a.standing || !b.standing)) {
                const nx = dx / dist;
                const nz = dz / dist;
                const sa = Math.hypot(a.vx, a.vz);
                const sb = Math.hypot(b.vx, b.vz);
                if (sa > 0.65 && b.standing) {
                  b.vx += nx * sa * 0.72;
                  b.vz += nz * sa * 0.72;
                  b.vRotZ = -nx * 8.5;
                  b.vRotX = nz * 8.5;
                  b.standing = false;
                  b.fallen = true;
                } else if (sb > 0.65 && a.standing) {
                  a.vx -= nx * sb * 0.72;
                  a.vz -= nz * sb * 0.72;
                  a.vRotZ = nx * 8.5;
                  a.vRotX = -nz * 8.5;
                  a.standing = false;
                  a.fallen = true;
                }
              }
            }
          }

          if (ballZ < -9.2) {
            settleTimer += dt;
            if (settleTimer > 1.15) finishRoll();
          }
        }

        // Gentle camera tracking behind rolling ball
        const targetCamZ = rolling ? Math.max(4.8, 11.2 - (BALL_START_Z - ballZ) * 0.42) : 11.2;
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamZ, 3.2, dt);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, ballX * 0.35, 3.5, dt);
        camera.lookAt(0, 0.35, -5.5);
      } else {
        aimLine.visible = false;
      }

      rain.update(dt);
      beamMat.uniforms.uTime.value = performance.now() * 0.001;
      syncPins();
      post.render(performance.now() * 0.001);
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
      laneReflector.dispose();
      rain.dispose();
      coneGeo.dispose();
      beamMat.dispose();
      arrowGeo.dispose();
      maplePbr.dispose();
      timberPbr.dispose();
      pinGeo.dispose();
      pinParts.forEach((p) => p.inst.dispose());
      flakes.dispose();
      studio.dispose();
    };
  }, []);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      actionsRef.current.reset();
    }
  }, [resetSignal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (phaseRef.current !== 'PLAYING' && phaseRef.current !== 'IDLE') return;
      if (e.code === 'Space') {
        e.preventDefault();
        actionsRef.current.roll();
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        actionsRef.current.nudge(-0.14);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        actionsRef.current.nudge(0.14);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const { frameScores, labels } = computeFrameTotals(rollsUi);

  return (
    <div className="flex flex-col w-full h-full bg-[#191614] p-3 sm:p-4 select-none">
      {/* Official 10-frame bowling scoreboard */}
      <div className="w-full max-w-[680px] mx-auto mb-2.5 overflow-x-auto">
        <div className="grid grid-cols-10 min-w-[500px] rounded-lg overflow-hidden border border-white/15 bg-[#0F0E0D] text-center font-mono tabular-nums">
          {Array.from({ length: 10 }, (_, idx) => (
            <div
              key={idx}
              className={`border-r last:border-r-0 border-white/10 ${
                frameUi === idx + 1 && phase !== 'GAME_OVER' ? 'bg-blue-950/60' : ''
              }`}
            >
              <div className="text-[10px] text-slate-400 border-b border-white/10 py-0.5">{idx + 1}</div>
              <div className="text-[11px] text-amber-300 h-5 flex items-center justify-center px-0.5">
                {labels[idx] || ''}
              </div>
              <div className="text-xs font-semibold text-white h-6 flex items-center justify-center border-t border-white/10">
                {frameScores[idx] !== null ? frameScores[idx] : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between mb-2 px-1 text-xs text-slate-300">
        <span>Move mouse or Arrows to line up · Click / Space to roll</span>
        <span className="font-semibold text-amber-300 min-w-[80px] text-right">{banner}</span>
      </div>

      <div
        ref={mountRef}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          actionsRef.current.setBallNormX(nx * 1.45);
        }}
        onPointerDown={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          actionsRef.current.setBallNormX(nx * 1.45);
          actionsRef.current.roll();
        }}
        className="w-full flex-1 min-h-[440px] rounded-xl overflow-hidden border border-white/10 shadow-2xl cursor-pointer touch-none"
      />
    </div>
  );
}
