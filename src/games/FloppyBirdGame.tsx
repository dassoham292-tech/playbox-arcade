import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { sfx } from '../lib/audio';
import {
  createPlanarReflector,
  createPostPipeline,
  createRainSystem,
  createVolumetricBeamMaterial,
  createVolumetricMistMaterial,
} from '../lib/three/atmosphere';
import {
  applyLeafTranslucency,
  applyParallaxOcclusionMapping,
  buildFernCluster,
  buildPalmTree,
  createCascadeShadows,
} from '../lib/three/shaders';
import {
  PHOTOSCAN_TEXTURES,
  createStudioContext,
  displaceTerrainGeometry,
  loadPhotoscannedPBR,
} from '../lib/three/studio';
import type { GameComponentProps } from '../types';

interface ColumnPair {
  x: number;
  gapY: number;
  passed: boolean;
  group: THREE.Group;
  topCapY: number;
  botCapY: number;
}

const GAP_H = 3.85;
const COLUMN_R = 0.72;
const BIRD_X = -2.2;
const BIRD_R = 0.42;
const CEILING_Y = 5.4;
const GROUND_Y = -4.0;
const GRAVITY = -21.5;
const JUMP_VY = 7.6;
const SCROLL_SPEED = 4.2;

function buildProceduralBird(
  featherMat: THREE.MeshStandardMaterial,
): {
  root: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
} {
  const root = new THREE.Group();

  // LatheGeometry sculpted bird body profile
  const bodyPts = [
    new THREE.Vector2(0.0, -0.46),
    new THREE.Vector2(0.22, -0.4),
    new THREE.Vector2(0.38, -0.18),
    new THREE.Vector2(0.42, 0.08),
    new THREE.Vector2(0.32, 0.34),
    new THREE.Vector2(0.14, 0.46),
    new THREE.Vector2(0.0, 0.5),
  ];
  const bodyGeo = new THREE.LatheGeometry(bodyPts, 28);
  bodyGeo.rotateZ(-Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, featherMat);
  body.scale.set(1.18, 0.92, 0.88);
  body.castShadow = true;
  root.add(body);

  // Cream belly breast plate
  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    roughness: 0.78,
    metalness: 0.02,
  });
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), bellyMat);
  belly.scale.set(1.18, 0.72, 0.76);
  belly.position.set(0.06, -0.14, 0);
  root.add(belly);

  // Beak (upper + lower sculpted cones)
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.38,
    metalness: 0.08,
  });
  const beakUpper = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 16), beakMat);
  beakUpper.rotation.z = -Math.PI / 2;
  beakUpper.position.set(0.62, 0.06, 0);
  beakUpper.castShadow = true;
  root.add(beakUpper);

  const beakLower = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 12), beakMat);
  beakLower.rotation.z = -Math.PI / 2 - 0.16;
  beakLower.position.set(0.56, -0.05, 0);
  root.add(beakLower);

  // Sculpted head crest feathers
  for (let c = 0; c < 3; c++) {
    const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24 - c * 0.04, 8), featherMat);
    tuft.position.set(0.16 - c * 0.08, 0.44 - c * 0.02, 0);
    tuft.rotation.z = 0.55 + c * 0.2;
    root.add(tuft);
  }

  // Eyes (both sides)
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.2 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 14), scleraMat);
    eye.position.set(0.34, 0.16, side * 0.24);
    root.add(eye);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), pupilMat);
    pupil.position.set(0.42, 0.16, side * 0.27);
    root.add(pupil);
  }

  // Extruded tail feathers fan
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.46, 0.2);
  tailShape.lineTo(-0.56, 0.08);
  tailShape.lineTo(-0.48, 0);
  tailShape.lineTo(-0.56, -0.12);
  tailShape.lineTo(-0.42, -0.18);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  tailGeo.center();
  const tail = new THREE.Mesh(tailGeo, featherMat);
  tail.position.set(-0.58, 0.06, 0);
  tail.rotation.y = Math.PI / 2;
  tail.rotation.x = 0.2;
  tail.castShadow = true;
  root.add(tail);

  // Articulated Extruded Wings (left & right)
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(0.28, 0.18, 0.1, 0.56);
  wingShape.quadraticCurveTo(-0.18, 0.58, -0.34, 0.28);
  wingShape.quadraticCurveTo(-0.22, 0.05, 0, 0);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.07,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  const wingMat = featherMat.clone();
  wingMat.color = new THREE.Color(0x60a5fa);

  const wingL = new THREE.Group();
  wingL.position.set(-0.04, 0.08, 0.3);
  const wingLMesh = new THREE.Mesh(wingGeo, wingMat);
  wingLMesh.rotation.x = Math.PI / 2;
  wingLMesh.castShadow = true;
  wingL.add(wingLMesh);
  root.add(wingL);

  const wingR = new THREE.Group();
  wingR.position.set(-0.04, 0.08, -0.3);
  const wingRMesh = new THREE.Mesh(wingGeo, wingMat);
  wingRMesh.rotation.x = -Math.PI / 2;
  wingRMesh.castShadow = true;
  wingR.add(wingRMesh);
  root.add(wingR);

  return { root, wingL, wingR };
}

function buildDoricColumn(
  marbleMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  bronzeMat: THREE.MeshStandardMaterial,
  beaconMat: THREE.MeshStandardMaterial,
  height: number,
  isTop: boolean,
): THREE.Group {
  const g = new THREE.Group();
  // Real sculpted radial Doric fluting grooves around the column shaft
  const shaftGeo = new THREE.CylinderGeometry(COLUMN_R, COLUMN_R * 1.04, height, 40, 12);
  const sPos = shaftGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const z = sPos.getZ(i);
    const r = Math.hypot(x, z);
    if (r > 0.01) {
      const ang = Math.atan2(z, x);
      const flute = 1.0 - Math.max(0, Math.cos(ang * 12)) * 0.055;
      sPos.setX(i, x * flute);
      sPos.setZ(i, z * flute);
    }
  }
  sPos.needsUpdate = true;
  shaftGeo.computeVertexNormals();
  const shaft = new THREE.Mesh(shaftGeo, marbleMat);
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  g.add(shaft);

  // LatheGeometry classical Doric capital / collar
  const capPts = [
    new THREE.Vector2(COLUMN_R * 0.98, 0),
    new THREE.Vector2(COLUMN_R * 1.06, 0.09),
    new THREE.Vector2(COLUMN_R * 1.18, 0.22),
    new THREE.Vector2(COLUMN_R * 1.24, 0.34),
    new THREE.Vector2(COLUMN_R * 1.24, 0.44),
    new THREE.Vector2(0, 0.44),
  ];
  const capGeo = new THREE.LatheGeometry(capPts, 28);
  const cap = new THREE.Mesh(capGeo, trimMat);
  if (isTop) {
    cap.rotation.x = Math.PI;
    cap.position.y = -height / 2 + 0.44;
  } else {
    cap.position.y = height / 2 - 0.44;
  }
  cap.castShadow = true;
  cap.receiveShadow = true;
  g.add(cap);

  // Ornate bronze astragal collar ring below the capital
  const collar = new THREE.Mesh(new THREE.TorusGeometry(COLUMN_R * 1.05, 0.048, 10, 28), bronzeMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = isTop ? -height / 2 + 0.56 : height / 2 - 0.56;
  g.add(collar);

  // Square abacus plinth slab
  const abacus = new THREE.Mesh(
    new THREE.BoxGeometry(COLUMN_R * 2.55, 0.24, COLUMN_R * 2.55),
    trimMat,
  );
  abacus.position.y = isTop ? -height / 2 + 0.06 : height / 2 - 0.06;
  abacus.castShadow = true;
  abacus.receiveShadow = true;
  g.add(abacus);

  // Emissive glowing crystal lip beacons marking the gap silhouette clearly
  const lipStrip = new THREE.Mesh(new THREE.TorusGeometry(COLUMN_R * 1.12, 0.036, 8, 28), beaconMat);
  lipStrip.rotation.x = Math.PI / 2;
  lipStrip.position.y = isTop ? -height / 2 - 0.04 : height / 2 + 0.04;
  g.add(lipStrip);

  return g;
}

export function FloppyBirdGame({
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

  const actionRef = useRef<{ flap: () => void; reset: () => void }>({
    flap: () => {},
    reset: () => {},
  });
  const prevResetRef = useRef(resetSignal);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = createStudioContext(container);
    const { renderer, scene, maxAnisotropy, scheduleNext } = studio;

    scene.background = new THREE.Color(0x284d62);
    scene.fog = new THREE.FogExp2(0x3a6477, 0.026);

    const camera = new THREE.PerspectiveCamera(
      46,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      90,
    );
    camera.position.set(0.5, 0.6, 13.8);
    camera.lookAt(0.5, 0.4, 0);

    const post = createPostPipeline({
      renderer,
      scene,
      camera,
      width: Math.max(320, container.clientWidth),
      height: Math.max(240, container.clientHeight),
      isSoftwareGl: studio.isSoftwareGl,
      colorGrade: {
        exposure: 1.04,
        contrast: 1.08,
        saturation: 1.15,
        shadowTint: 0x16394d,
        highlightTint: 0xffe8ba,
        splitStrength: 0.18,
        vignette: 0.25,
        grain: 0.01,
      },
    });

    // Warm sunlit key + cool sky hemisphere fill
    const hemi = new THREE.HemisphereLight(0xa5d8ef, 0x244738, 0.95);
    scene.add(hemi);

    const sunDirToScene = new THREE.Vector3(-0.48, -0.72, -0.45).normalize();
    const sunDirToSky = sunDirToScene.clone().negate();

    const csmCtrl = createCascadeShadows({
      camera,
      scene,
      isSoftwareGl: studio.isSoftwareGl,
      lightDirection: sunDirToScene,
      maxFar: 42,
      cascades: 3,
      shadowMapSize: 1024,
      lightIntensity: 2.25,
      lightColor: 0xfff4d6,
    });

    const rim = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rim.position.set(-8, 4, -8);
    scene.add(rim);

    // Photoscanned PBR texture sets with Sobel normal + displacement + roughness maps
    const marblePbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.marblePillar, {
      repeatX: 2,
      repeatY: 3,
      anisotropy: maxAnisotropy,
      normalStrength: 3.4,
      roughnessBase: 0.25,
      roughnessRange: 0.4,
    });
    const featherPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.birdFeather, {
      repeatX: 2,
      repeatY: 2,
      anisotropy: maxAnisotropy,
      normalStrength: 2.8,
      roughnessBase: 0.55,
      roughnessRange: 0.35,
    });
    const stonePbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.templeStone, {
      repeatX: 12,
      repeatY: 2,
      anisotropy: maxAnisotropy,
      normalStrength: 3.2,
      roughnessBase: 0.72,
      roughnessRange: 0.25,
    });
    const barkPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.jungleBark, {
      repeatX: 1,
      repeatY: 2,
      anisotropy: maxAnisotropy,
      normalStrength: 2.8,
      roughnessBase: 0.8,
      roughnessRange: 0.18,
    });

    const marbleMat = new THREE.MeshStandardMaterial({
      map: marblePbr.map,
      normalMap: marblePbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      displacementMap: marblePbr.displacementMap,
      displacementScale: 0.055,
      roughnessMap: marblePbr.roughnessMap,
      aoMap: marblePbr.aoMap,
      roughness: 0.7,
      metalness: 0.08,
    });
    csmCtrl.setupMaterial(marbleMat);
    applyParallaxOcclusionMapping(marbleMat, marblePbr.displacementMap, {
      heightScale: 0.036,
      minLayers: 6,
      maxLayers: 14,
      shadowStrength: 0.34,
      cacheKey: 'floppy_marble_pom',
    });

    const trimMat = new THREE.MeshStandardMaterial({
      color: 0xd1fae5,
      normalMap: marblePbr.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.36,
      metalness: 0.14,
    });
    csmCtrl.setupMaterial(trimMat);

    const featherMat = new THREE.MeshStandardMaterial({
      map: featherPbr.map,
      normalMap: featherPbr.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      displacementMap: featherPbr.displacementMap,
      displacementScale: 0.035,
      roughnessMap: featherPbr.roughnessMap,
      roughness: 0.8,
      metalness: 0.08,
    });
    csmCtrl.setupMaterial(featherMat);

    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0xd9a05b,
      roughness: 0.3,
      metalness: 0.88,
    });
    csmCtrl.setupMaterial(bronzeMat);

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0x6ee7b7,
      emissive: 0x10b981,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });

    // Real-time planar mirror reflector under rain-washed stone walkway
    const walkwayReflector = createPlanarReflector({
      width: 46,
      height: 5.5,
      isSoftwareGl: studio.isSoftwareGl,
      color: 0x5c727d,
      textureSize: 512,
    });
    walkwayReflector.mesh.position.set(0, GROUND_Y - 0.14, 0);
    scene.add(walkwayReflector.mesh);

    const groundMat = new THREE.MeshStandardMaterial({
      map: stonePbr.map,
      normalMap: stonePbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      displacementMap: stonePbr.displacementMap,
      displacementScale: 0.08,
      roughnessMap: stonePbr.roughnessMap,
      roughness: 0.42,
      metalness: 0.12,
      color: 0xcbd4d0,
      transparent: walkwayReflector.isRealReflector,
      opacity: walkwayReflector.isRealReflector ? 0.72 : 1.0,
    });
    csmCtrl.setupMaterial(groundMat);
    applyParallaxOcclusionMapping(groundMat, stonePbr.displacementMap, {
      heightScale: 0.046,
      minLayers: 6,
      maxLayers: 15,
      shadowStrength: 0.38,
      cacheKey: 'floppy_ground_pom',
    });

    // Procedural displaced rolling hills in background
    const hillsGeo = new THREE.PlaneGeometry(58, 22, 64, 24);
    displaceTerrainGeometry(hillsGeo, 1.85, 0.18, 4);
    hillsGeo.rotateX(-Math.PI / 2);
    const hillsMat = new THREE.MeshStandardMaterial({
      color: 0x2f7053,
      roughness: 0.92,
      metalness: 0.0,
    });
    csmCtrl.setupMaterial(hillsMat);
    const hills = new THREE.Mesh(hillsGeo, hillsMat);
    hills.position.set(0, -4.6, -12);
    hills.receiveShadow = true;
    scene.add(hills);

    // Translucent coastal palms, ferns & stone balustrade posts lining the walkway
    const palmBarkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      normalMap: barkPbr.normalMap,
      roughnessMap: barkPbr.roughnessMap,
      roughness: 0.86,
      color: 0x8d6e4c,
    });
    csmCtrl.setupMaterial(palmBarkMat);

    const palmLeafMat = new THREE.MeshStandardMaterial({
      color: 0x3ea357,
      roughness: 0.58,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    csmCtrl.setupMaterial(palmLeafMat);
    applyLeafTranslucency(palmLeafMat, {
      sunDirection: sunDirToSky,
      translucencyColor: 0xcdf55f,
      power: 2.5,
      scale: 1.25,
      distortion: 0.38,
      wrap: 0.32,
      cacheKey: 'floppy_palm_sss',
    });

    const foliage: THREE.Group[] = [];
    for (let i = 0; i < 8; i++) {
      const f = new THREE.Group();
      const palm = buildPalmTree(palmBarkMat, palmLeafMat, {
        height: 2.8 + (i % 3) * 0.75,
        lean: (i % 2 === 0 ? 1 : -1) * 0.38,
        frondCount: 7,
        seed: i * 1.4,
      });
      palm.position.set(0, 0, -4.8 - (i % 2) * 2.2);
      f.add(palm);

      const fern = buildFernCluster(palmLeafMat, {
        scale: 0.8 + (i % 3) * 0.16,
        bladeCount: 6,
        seed: i * 2.3,
      });
      fern.position.set(0.6, 0.05, -2.55);
      f.add(fern);

      // Detailed carved stone balustrade post on rear terrace edge
      const postMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.82, 0.28), trimMat);
      postMesh.position.set(0, 0.41, -2.15);
      f.add(postMesh);
      const postCap = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), beaconMat);
      postCap.position.set(0, 0.94, -2.15);
      f.add(postCap);

      f.position.set(-14 + i * 4.4, GROUND_Y - 0.1, 0);
      scene.add(f);
      foliage.push(f);
    }

    // Displaced wet stone walkway ground plane over planar reflector
    const groundGeo = new THREE.PlaneGeometry(46, 5.5, 64, 12);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(0, GROUND_Y - 0.08, 0);
    ground.receiveShadow = true;
    scene.add(ground);

    // Volumetric sunbeams piercing clouds + drifting coastal mist + rain
    const beamMat = createVolumetricBeamMaterial({ color: 0xffe4ad, opacity: 0.11, fadePower: 1.8 });
    const beamGeo = new THREE.CylinderGeometry(1.1, 3.2, 22, 16, 1, true);
    for (let b = 0; b < 4; b++) {
      const bm = new THREE.Mesh(beamGeo, beamMat);
      bm.position.set(-9 + b * 6.5, 3.8, -7.5);
      bm.rotation.z = 0.42;
      scene.add(bm);
    }

    const mistMat = createVolumetricMistMaterial({ color: 0x8cc0d1, opacity: 0.22, speed: 0.07 });
    const mistGeo = new THREE.PlaneGeometry(42, 6);
    const mist = new THREE.Mesh(mistGeo, mistMat);
    mist.position.set(0, -1.8, -7.8);
    scene.add(mist);

    // Distant sun disc
    const sunDiscGeo = new THREE.CircleGeometry(1.75, 28);
    const sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xfff0cc });
    const sunDisc = new THREE.Mesh(sunDiscGeo, sunDiscMat);
    sunDisc.position.set(11.5, 6.4, -28);
    scene.add(sunDisc);

    const rain = createRainSystem({
      count: 340,
      width: 28,
      height: 15,
      depth: 16,
      center: new THREE.Vector3(0.5, 1.5, -1.5),
      speed: 19,
      streakLength: 0.65,
      windX: -4.2,
      windZ: 0.2,
      color: 0xd0eeff,
      opacity: 0.3,
      groundY: GROUND_Y - 0.08,
      splashCount: 14,
    });
    scene.add(rain.group);

    // Volumetric multi-sphere clouds
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const clouds: THREE.Group[] = [];
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Group();
      for (let j = 0; j < 4; j++) {
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(0.65 + (j === 1 ? 0.3 : 0), 14, 12),
          cloudMat,
        );
        puff.position.set((j - 1.5) * 0.65, j % 2 === 0 ? 0 : 0.25, 0);
        c.add(puff);
      }
      c.position.set(-14 + i * 6.5, 3.2 + (i % 3) * 0.95, -9 - (i % 2) * 3);
      scene.add(c);
      clouds.push(c);
    }

    // Procedural Bird actor
    const { root: bird, wingL, wingR } = buildProceduralBird(featherMat);
    bird.position.set(BIRD_X, 0.8, 0);
    scene.add(bird);

    // Active column pool
    const columns: ColumnPair[] = [];
    const colGroup = new THREE.Group();
    scene.add(colGroup);

    let birdY = 0.8;
    let birdVy = 0;
    let score = 0;
    let spawnTimer = 0.4;
    let elapsed = 0;
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    const clearColumns = () => {
      for (const c of columns) colGroup.remove(c.group);
      columns.length = 0;
    };

    const spawnColumn = (xPos: number) => {
      const gapY = -1.2 + Math.random() * 3.1;
      const topBottom = gapY + GAP_H / 2;
      const botTop = gapY - GAP_H / 2;
      const topH = Math.max(1.2, 11 - topBottom);
      const botH = Math.max(1.2, botTop - (GROUND_Y - 0.5));

      const group = new THREE.Group();
      const topCol = buildDoricColumn(marbleMat, trimMat, bronzeMat, beaconMat, topH, true);
      topCol.position.y = topBottom + topH / 2;
      group.add(topCol);

      const botCol = buildDoricColumn(marbleMat, trimMat, bronzeMat, beaconMat, botH, false);
      botCol.position.y = botTop - botH / 2;
      group.add(botCol);

      group.position.x = xPos;
      colGroup.add(group);
      columns.push({ x: xPos, gapY, passed: false, group, topCapY: topBottom, botCapY: botTop });
    };

    const reset = () => {
      birdY = 0.8;
      birdVy = 0;
      score = 0;
      spawnTimer = 0.35;
      clearColumns();
      bird.position.set(BIRD_X, birdY, 0);
      bird.rotation.set(0, 0, 0);
      onScoreChangeRef.current(0);
    };

    const flap = () => {
      if (phaseRef.current === 'IDLE') {
        onPhaseChangeRef.current('PLAYING');
        birdVy = JUMP_VY;
        sfx.flap(soundRef.current);
      } else if (phaseRef.current === 'PLAYING') {
        birdVy = JUMP_VY;
        sfx.flap(soundRef.current);
      }
    };

    actionRef.current = { flap, reset };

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
      elapsed += dt;

      const curPhase = phaseRef.current;

      // Ambient cloud drift
      for (const c of clouds) {
        c.position.x -= dt * 0.45;
        if (c.position.x < -19) c.position.x = 20;
      }

      if (curPhase === 'IDLE') {
        birdY = 0.8 + Math.sin(elapsed * 3.1) * 0.28;
        bird.position.y = birdY;
        bird.rotation.z = Math.sin(elapsed * 3.1) * 0.1;
        wingL.rotation.x = Math.sin(elapsed * 8.5) * 0.55;
        wingR.rotation.x = -Math.sin(elapsed * 8.5) * 0.55;
        stonePbr.map.offset.x = (elapsed * 0.08) % 1;
        stonePbr.normalMap.offset.x = stonePbr.map.offset.x;
        stonePbr.displacementMap.offset.x = stonePbr.map.offset.x;
        stonePbr.roughnessMap.offset.x = stonePbr.map.offset.x;
        for (const f of foliage) {
          f.position.x -= dt * 0.55;
          if (f.position.x < -16) f.position.x += 35.2;
        }
      } else if (curPhase === 'PLAYING') {
        birdVy += GRAVITY * dt;
        birdY += birdVy * dt;
        bird.position.y = birdY;
        bird.rotation.z = Math.max(-0.65, Math.min(0.55, birdVy * 0.08));

        const flapRate = birdVy > 0 ? 18 : 8;
        const wingAngle = Math.sin(elapsed * flapRate) * (birdVy > 0 ? 0.82 : 0.35);
        wingL.rotation.x = wingAngle;
        wingR.rotation.x = -wingAngle;

        // Scroll ground photoscanned textures cleanly
        const shift = (dt * SCROLL_SPEED) / 3.8;
        stonePbr.map.offset.x = (stonePbr.map.offset.x + shift) % 1;
        stonePbr.normalMap.offset.x = stonePbr.map.offset.x;
        stonePbr.displacementMap.offset.x = stonePbr.map.offset.x;
        stonePbr.roughnessMap.offset.x = stonePbr.map.offset.x;
        for (const f of foliage) {
          f.position.x -= SCROLL_SPEED * 0.58 * dt;
          if (f.position.x < -16) f.position.x += 35.2;
        }

        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          spawnTimer = 1.85;
          spawnColumn(11.8);
        }

        let crashed = false;
        for (const c of columns) {
          c.x -= SCROLL_SPEED * dt;
          c.group.position.x = c.x;

          if (!c.passed && c.x + COLUMN_R < BIRD_X - BIRD_R) {
            c.passed = true;
            score += 1;
            onScoreChangeRef.current(score);
            sfx.score(soundRef.current);
          }

          if (Math.abs(c.x - BIRD_X) < COLUMN_R + BIRD_R - 0.1) {
            if (birdY + BIRD_R * 0.72 > c.topCapY || birdY - BIRD_R * 0.72 < c.botCapY) {
              crashed = true;
            }
          }
        }

        while (columns.length > 0 && columns[0].x < -12) {
          colGroup.remove(columns.shift()!.group);
        }

        if (birdY - BIRD_R < GROUND_Y || birdY + BIRD_R > CEILING_Y || crashed) {
          sfx.gameOver(soundRef.current);
          onGameOverRef.current(
            score,
            score >= 25
              ? 'Gold flight medal'
              : score >= 12
                ? 'Silver flight medal'
                : score >= 5
                  ? 'Bronze flight medal'
                  : 'Clipped a marble column',
          );
        }
      }

      rain.update(dt, elapsed);
      beamMat.uniforms.uTime.value = elapsed;
      mistMat.uniforms.uTime.value = elapsed;

      csmCtrl.update();
      post.render(elapsed);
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
      walkwayReflector.dispose();
      rain.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      mistGeo.dispose();
      mistMat.dispose();
      sunDiscGeo.dispose();
      sunDiscMat.dispose();
      csmCtrl.dispose();
      marblePbr.dispose();
      featherPbr.dispose();
      stonePbr.dispose();
      barkPbr.dispose();
      studio.dispose();
    };
  }, []);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      actionRef.current.reset();
    }
  }, [resetSignal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        if (phaseRef.current === 'PLAYING' || phaseRef.current === 'IDLE') {
          e.preventDefault();
          actionRef.current.flap();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex flex-col w-full h-full bg-[#11161D] p-3 sm:p-4 select-none">
      <div className="flex items-center justify-between mb-2 px-1 text-xs text-slate-300">
        <span>Click the sky or press Space to flap</span>
        <span>Fluted Columns · Rain · Mist · Planar Reflections</span>
      </div>
      <div
        ref={mountRef}
        onPointerDown={() => actionRef.current.flap()}
        className="w-full flex-1 min-h-[460px] rounded-xl overflow-hidden border border-white/10 shadow-2xl cursor-pointer touch-none"
      />
    </div>
  );
}
