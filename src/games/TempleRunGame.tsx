import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { sfx } from '../lib/audio';
import {
  createPlanarReflector,
  createPostPipeline,
  createRainSystem,
  createVolumetricBeamMaterial,
  createVolumetricMistMaterial,
} from '../lib/three/atmosphere';
import { buildGlbRunner } from '../lib/three/glbRunner';
import { createParticleSystem } from '../lib/three/particles';
import {
  applyLeafTranslucency,
  applyParallaxOcclusionMapping,
  buildBoulder,
  buildBroadleafTree,
  buildFernCluster,
  createCascadeShadows,
  subdivideGeometry,
} from '../lib/three/shaders';
import {
  PHOTOSCAN_TEXTURES,
  createBrickPBR,
  createContactShadowTexture,
  createGravelPBR,
  createStudioContext,
  displaceTerrainGeometry,
  loadPhotoscannedPBR,
} from '../lib/three/studio';
import type { GameComponentProps } from '../types';

type EntityKind = 'barrier' | 'arch' | 'pillar' | 'coin';

interface WorldEntity {
  lane: number; // -1, 0, 1
  z: number;
  kind: EntityKind;
  mesh: THREE.Object3D;
  collected?: boolean;
}

const LANE_WIDTH = 2.05;
const PLAYER_Z = 2.6;
const SPAWN_Z = -48;
const WORLD_SPAN = 71.5;

export function TempleRunGame({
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

  const [coinsUi, setCoinsUi] = useState(0);
  const touchRef = useRef<{ x: number; y: number } | null>(null);

  const actionsRef = useRef<{
    moveLane: (d: number) => void;
    jump: () => void;
    slide: () => void;
    reset: () => void;
  }>({ moveLane: () => {}, jump: () => {}, slide: () => {}, reset: () => {} });

  const prevResetRef = useRef(resetSignal);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const studio = createStudioContext(container);
    const { renderer, scene, maxAnisotropy, scheduleNext } = studio;

    // Pale mint-green daylight sky with misty haze matching template
    const fog = new THREE.FogExp2(0xc4d4c2, 0.044);
    scene.background = new THREE.Color(0xcfe0cc);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      50,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      90,
    );
    camera.position.set(0, 4.1, 9.8);
    camera.lookAt(0, 1.35, -12);

    const post = createPostPipeline({
      renderer,
      scene,
      camera,
      width: Math.max(320, container.clientWidth),
      height: Math.max(240, container.clientHeight),
      isSoftwareGl: studio.isSoftwareGl,
      colorGrade: {
        exposure: 1.04,
        contrast: 1.05,
        saturation: 1.06,
        shadowTint: 0x3b4d44,
        highlightTint: 0xfff5e0,
        splitStrength: 0.08,
        vignette: 0.14,
        grain: 0.008,
      },
    });

    // Physical sky (Preetham atmospheric scattering), sun matched to the shadow cascades
    const sky = new Sky();
    sky.scale.setScalar(1000);
    const skyU = sky.material.uniforms;
    skyU.rayleigh.value = 2.4;
    skyU.mieCoefficient.value = 0.002;
    skyU.mieDirectionalG.value = 0.82;
    skyU.sunPosition.value.set(-0.45, 0.78, -0.42).normalize();
    // Scale radiance down so the blue survives tone mapping
    sky.material.fragmentShader = sky.material.fragmentShader.replace(
      '#include <tonemapping_fragment>',
      'gl_FragColor.rgb *= vec3(0.16, 0.2, 0.25);\n#include <tonemapping_fragment>',
    );
    scene.add(sky);

    const hemi = new THREE.HemisphereLight(0xe8f3e4, 0x5c6055, 1.05);
    scene.add(hemi);

    const sunDirToScene = new THREE.Vector3(0.45, -0.78, 0.42).normalize();
    const sunDirToSky = sunDirToScene.clone().negate();

    const csmCtrl = createCascadeShadows({
      camera,
      scene,
      isSoftwareGl: studio.isSoftwareGl,
      lightDirection: sunDirToScene,
      maxFar: 68,
      cascades: 3,
      shadowMapSize: 2048,
      lightIntensity: 2.25,
      lightColor: 0xfff6e3,
    });

    const fill = new THREE.DirectionalLight(0xcce3d0, 0.52);
    fill.position.set(-8, 6, 10);
    scene.add(fill);

    // 1. PBR textures (albedo, normal, roughness, AO, displacement maps)
    const gravelPbr = createGravelPBR({
      repeatX: 3,
      repeatY: 16,
      anisotropy: maxAnisotropy,
    });
    const brickPbr = createBrickPBR({
      repeatX: 1.5,
      repeatY: 2.2,
      anisotropy: maxAnisotropy,
      tone: 'warm',
    });
    const wallBrickPbr = createBrickPBR({
      repeatX: 3.0,
      repeatY: 1.0,
      anisotropy: maxAnisotropy,
      tone: 'warm',
    });
    const blockBrickPbr = createBrickPBR({
      repeatX: 1.4,
      repeatY: 1.4,
      anisotropy: maxAnisotropy,
      tone: 'warm',
    });
    const barkPbr = loadPhotoscannedPBR(PHOTOSCAN_TEXTURES.jungleBark, {
      repeatX: 2,
      repeatY: 1,
      anisotropy: maxAnisotropy,
      normalStrength: 3.2,
      roughnessBase: 0.84,
      roughnessRange: 0.14,
    });

    // Subtle rain-damp planar reflector beneath pale gravel causeway
    const roadReflector = createPlanarReflector({
      width: LANE_WIDTH * 3 + 1.1,
      height: 70,
      isSoftwareGl: studio.isSoftwareGl,
      color: 0xaab0a8,
      textureSize: 512,
    });
    roadReflector.mesh.position.set(0, -0.11, -24);
    scene.add(roadReflector.mesh);

    const roadMat = new THREE.MeshStandardMaterial({
      map: gravelPbr.map,
      normalMap: gravelPbr.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      displacementMap: gravelPbr.displacementMap,
      displacementScale: 0.04,
      roughnessMap: gravelPbr.roughnessMap,
      aoMap: gravelPbr.aoMap,
      roughness: 0.86,
      metalness: 0.02,
      transparent: roadReflector.isRealReflector,
      opacity: roadReflector.isRealReflector ? 0.86 : 1.0,
    });
    csmCtrl.setupMaterial(roadMat);
    applyParallaxOcclusionMapping(roadMat, gravelPbr.displacementMap, {
      heightScale: 0.03,
      minLayers: 5,
      maxLayers: 12,
      shadowStrength: 0.28,
      cacheKey: 'temple_gravel_pom',
    });

    const roadGeo = new THREE.PlaneGeometry(LANE_WIDTH * 3 + 1.1, 70, 28, 84);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(0, -0.04, -24);
    road.receiveShadow = true;
    scene.add(road);

    // 2. Procedural modeling: fBM displaced mossy ground banks
    const bankMat = new THREE.MeshStandardMaterial({
      color: 0x4b6345,
      roughness: 0.96,
      metalness: 0.0,
    });
    csmCtrl.setupMaterial(bankMat);
    for (const side of [-1, 1]) {
      const bankGeo = new THREE.PlaneGeometry(20, 74, 20, 40);
      displaceTerrainGeometry(bankGeo, 1.1, 0.2, 3);
      bankGeo.rotateX(-Math.PI / 2);
      const bank = new THREE.Mesh(bankGeo, bankMat);
      bank.position.set(side * (LANE_WIDTH * 1.5 + 10.2), -0.2, -24);
      bank.receiveShadow = true;
      scene.add(bank);
    }

    // Terracotta brick PBR materials with ray-marched Parallax Occlusion Mapping
    const pillarBrickMat = new THREE.MeshStandardMaterial({
      map: brickPbr.map,
      normalMap: brickPbr.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: brickPbr.roughnessMap,
      aoMap: brickPbr.aoMap,
      roughness: 0.84,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(pillarBrickMat);
    applyParallaxOcclusionMapping(pillarBrickMat, brickPbr.displacementMap, {
      heightScale: 0.03,
      minLayers: 5,
      maxLayers: 12,
      shadowStrength: 0.3,
      cacheKey: 'temple_pillar_brick_pom',
    });

    const wallBrickMat = new THREE.MeshStandardMaterial({
      map: wallBrickPbr.map,
      normalMap: wallBrickPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: wallBrickPbr.roughnessMap,
      aoMap: wallBrickPbr.aoMap,
      roughness: 0.85,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(wallBrickMat);
    applyParallaxOcclusionMapping(wallBrickMat, wallBrickPbr.displacementMap, {
      heightScale: 0.028,
      minLayers: 5,
      maxLayers: 12,
      shadowStrength: 0.28,
      cacheKey: 'temple_wall_brick_pom',
    });

    const obsBrickMat = new THREE.MeshStandardMaterial({
      map: blockBrickPbr.map,
      normalMap: blockBrickPbr.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: blockBrickPbr.roughnessMap,
      aoMap: blockBrickPbr.aoMap,
      roughness: 0.82,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(obsBrickMat);
    applyParallaxOcclusionMapping(obsBrickMat, blockBrickPbr.displacementMap, {
      heightScale: 0.032,
      minLayers: 5,
      maxLayers: 12,
      shadowStrength: 0.3,
      cacheKey: 'temple_obs_brick_pom',
    });

    const mossCapMat = new THREE.MeshStandardMaterial({
      color: 0x626652,
      roughness: 0.94,
      metalness: 0.0,
    });
    csmCtrl.setupMaterial(mossCapMat);

    const boulderMat = new THREE.MeshStandardMaterial({
      map: gravelPbr.map,
      normalMap: gravelPbr.normalMap,
      color: 0x99958d,
      roughness: 0.92,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(boulderMat);

    // Broadleaf tree bark + translucent green canopy
    const treeBarkMat = new THREE.MeshStandardMaterial({
      map: barkPbr.map,
      normalMap: barkPbr.normalMap,
      roughnessMap: barkPbr.roughnessMap,
      roughness: 0.9,
      color: 0x5c4738,
    });
    csmCtrl.setupMaterial(treeBarkMat);

    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x3b6633,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });
    csmCtrl.setupMaterial(leafMat);
    applyLeafTranslucency(leafMat, {
      sunDirection: sunDirToSky,
      translucencyColor: 0xaad964,
      power: 2.8,
      scale: 0.95,
      distortion: 0.32,
      wrap: 0.3,
      cacheKey: 'temple_broadleaf_sss',
    });

    // 3. Subdivision surfaces (Loop subdivision): silky-smooth organic mossy capitals + stepped lathe plinths
    const pillarShaftGeo = new THREE.CylinderGeometry(0.45, 0.49, 3.65, 24);
    const pillarBasePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.64, 0.0),
      new THREE.Vector2(0.62, 0.14),
      new THREE.Vector2(0.56, 0.24),
      new THREE.Vector2(0.52, 0.34),
      new THREE.Vector2(0.0, 0.34),
    ];
    const pillarBaseGeo = new THREE.LatheGeometry(pillarBasePts, 24);

    // Build real Loop-subdivided mossy capital geometry
    const rawCapGeo = new THREE.DodecahedronGeometry(0.62, 0);
    const capPos = rawCapGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < capPos.count; i++) {
      const x = capPos.getX(i);
      const y = capPos.getY(i);
      const z = capPos.getZ(i);
      const bump = 0.9 + Math.abs(Math.sin(x * 3.1 + z * 2.7)) * 0.22;
      capPos.setXYZ(i, x * bump * 1.1, y * 0.48, z * bump * 1.1);
    }
    capPos.needsUpdate = true;
    const pillarCapGeo = subdivideGeometry(rawCapGeo, 2);
    rawCapGeo.dispose();

    const parapetGeo = new THREE.BoxGeometry(0.48, 0.96, 6.6);
    const parapetCopingGeo = new THREE.BoxGeometry(0.56, 0.14, 6.6);

    const pillars: THREE.Group[] = [];
    for (let i = 0; i < 11; i++) {
      const row = new THREE.Group();
      for (const side of [-1, 1]) {
        const p = new THREE.Group();

        const parapet = new THREE.Mesh(parapetGeo, wallBrickMat);
        parapet.position.set(0, 0.46, -3.25);
        parapet.castShadow = true;
        parapet.receiveShadow = true;
        p.add(parapet);

        const coping = new THREE.Mesh(parapetCopingGeo, wallBrickMat);
        coping.position.set(0, 0.98, -3.25);
        coping.receiveShadow = true;
        p.add(coping);

        const base = new THREE.Mesh(pillarBaseGeo, mossCapMat);
        base.receiveShadow = true;
        p.add(base);

        const shaft = new THREE.Mesh(pillarShaftGeo, pillarBrickMat);
        shaft.position.y = 2.04;
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        p.add(shaft);

        const cap = new THREE.Mesh(pillarCapGeo, mossCapMat);
        cap.position.y = 3.92;
        cap.rotation.y = i * 1.1 + side * 0.5;
        cap.castShadow = true;
        cap.receiveShadow = true;
        p.add(cap);

        p.position.x = side * (LANE_WIDTH * 1.5 + 0.65);
        row.add(p);

        const tree = buildBroadleafTree(treeBarkMat, leafMat, {
          height: 3.8 + ((i * 5 + (side > 0 ? 2 : 0)) % 4) * 0.55,
          crownScale: 0.95 + ((i * 3) % 3) * 0.16,
          seed: i * 1.9 + side * 0.8,
        });
        tree.position.set(side * (LANE_WIDTH * 1.5 + 2.4 + (i % 2) * 1.1), -0.15, -1.6 + (i % 2) * 1.4);
        row.add(tree);

        // Grounded translucent fern cluster along the parapet edge
        const fern = buildFernCluster(leafMat, {
          scale: 0.85 + ((i * 7) % 3) * 0.15,
          bladeCount: 7,
          seed: i * 1.3 + side,
        });
        fern.position.set(side * (LANE_WIDTH * 1.5 + 1.25), -0.06, -0.8 + (i % 2) * 1.6);
        row.add(fern);
      }

      row.position.z = 8 - i * 6.5;
      scene.add(row);
      pillars.push(row);
    }

    // 4. GPU Instancing (single draw call per layer):
    //    a) 380 Loop-subdivided gravel pebbles along the causeway
    const rawPebbleGeo = new THREE.IcosahedronGeometry(0.085, 0);
    const pebbleGeo = subdivideGeometry(rawPebbleGeo, 1);
    rawPebbleGeo.dispose();
    const pebbleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(pebbleMat);
    const PEBBLE_COUNT = 380;
    const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, PEBBLE_COUNT);
    pebbleInst.receiveShadow = true;
    const pebbleData: { x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    for (let i = 0; i < PEBBLE_COUNT; i++) {
      const px = (Math.random() - 0.5) * (LANE_WIDTH * 3 + 0.5);
      const pz = -58 + Math.random() * WORLD_SPAN;
      const sx = 0.7 + Math.random() * 1.3;
      const sy = 0.35 + Math.random() * 0.4;
      const sz = 0.7 + Math.random() * 1.3;
      const ry = Math.random() * Math.PI * 2;
      pebbleData.push({ x: px, y: -0.02, z: pz, sx, sy, sz, ry });
      dummy.position.set(px, -0.02, pz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(i, dummy.matrix);
      const shade = 0.52 + Math.random() * 0.32;
      tmpColor.setRGB(shade, shade * 0.98, shade * 0.93);
      pebbleInst.setColorAt(i, tmpColor);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
    scene.add(pebbleInst);

    //    b) 260 instanced grass / shrub blade tufts outside both brick parapet walls
    const tuftGeo = new THREE.ConeGeometry(0.16, 0.58, 5);
    tuftGeo.translate(0, 0.29, 0);
    const tuftMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.0,
    });
    csmCtrl.setupMaterial(tuftMat);
    const TUFT_COUNT = 260;
    const tuftInst = new THREE.InstancedMesh(tuftGeo, tuftMat, TUFT_COUNT);
    tuftInst.castShadow = true;
    tuftInst.receiveShadow = true;
    const tuftData: { x: number; y: number; z: number; sx: number; sy: number; rz: number; ry: number }[] = [];
    for (let i = 0; i < TUFT_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const tx = side * (LANE_WIDTH * 1.5 + 1.15 + Math.random() * 4.5);
      const tz = -58 + Math.random() * WORLD_SPAN;
      const sx = 0.7 + Math.random() * 0.9;
      const sy = 0.7 + Math.random() * 1.15;
      const rz = (Math.random() - 0.5) * 0.35;
      const ry = Math.random() * Math.PI * 2;
      tuftData.push({ x: tx, y: -0.1, z: tz, sx, sy, rz, ry });
      dummy.position.set(tx, -0.1, tz);
      dummy.rotation.set(0, ry, rz);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHSL(0.28 + Math.random() * 0.06, 0.36 + Math.random() * 0.14, 0.24 + Math.random() * 0.14);
      tuftInst.setColorAt(i, tmpColor);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    if (tuftInst.instanceColor) tuftInst.instanceColor.needsUpdate = true;
    scene.add(tuftInst);

    //    c) 140 instanced weathered brick coping capstones along both parapets
    const studGeo = new THREE.BoxGeometry(0.42, 0.09, 0.34);
    const studMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
    });
    csmCtrl.setupMaterial(studMat);
    const STUD_COUNT = 140;
    const studInst = new THREE.InstancedMesh(studGeo, studMat, STUD_COUNT);
    studInst.receiveShadow = true;
    const studData: { x: number; y: number; z: number; sx: number; ry: number }[] = [];
    for (let i = 0; i < STUD_COUNT; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const sx = 0.88 + Math.random() * 0.3;
      const sz = -58 + (Math.floor(i / 2) / (STUD_COUNT / 2)) * WORLD_SPAN;
      const ry = (Math.random() - 0.5) * 0.12;
      const x = side * (LANE_WIDTH * 1.5 + 0.65 + (Math.random() - 0.5) * 0.08);
      studData.push({ x, y: 1.07, z: sz, sx, ry });
      dummy.position.set(x, 1.07, sz);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(sx, 1, sx);
      dummy.updateMatrix();
      studInst.setMatrixAt(i, dummy.matrix);
      const r = 0.58 + Math.random() * 0.16;
      tmpColor.setRGB(r, r * 0.66, r * 0.52);
      studInst.setColorAt(i, tmpColor);
    }
    studInst.instanceMatrix.needsUpdate = true;
    if (studInst.instanceColor) studInst.instanceColor.needsUpdate = true;
    scene.add(studInst);

    //    d) 120 instanced sunlit pollen/mist motes drifting lazily across the corridor
    const moteGeo = new THREE.SphereGeometry(0.032, 6, 6);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xfffbe0,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    const MOTE_COUNT = 120;
    const moteInst = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
    const moteData: { x: number; y: number; z: number; phase: number; speed: number }[] = [];
    for (let i = 0; i < MOTE_COUNT; i++) {
      moteData.push({
        x: (Math.random() - 0.5) * 14,
        y: 0.5 + Math.random() * 5.2,
        z: -42 + Math.random() * 48,
        phase: Math.random() * Math.PI * 2,
        speed: 0.5 + Math.random() * 0.9,
      });
    }
    scene.add(moteInst);

    // Soft daylight volumetric haze shafts & horizon mist
    const beamMat = createVolumetricBeamMaterial({ color: 0xf4f9eb, opacity: 0.08, fadePower: 2.0 });
    const beams: THREE.Mesh[] = [];
    const beamGeo = new THREE.CylinderGeometry(1.1, 3.0, 20, 14, 1, true);
    for (let b = 0; b < 4; b++) {
      const bm = new THREE.Mesh(beamGeo, beamMat);
      bm.position.set(-2.2 + b * 1.9, 6.8, -10 - b * 11);
      bm.rotation.z = -0.35;
      scene.add(bm);
      beams.push(bm);
    }

    const mistMat = createVolumetricMistMaterial({ color: 0xcbd8c9, opacity: 0.18, speed: 0.05 });
    const mistPlaneGeo = new THREE.PlaneGeometry(26, 7);
    for (let m = 0; m < 3; m++) {
      const mist = new THREE.Mesh(mistPlaneGeo, mistMat);
      mist.position.set(0, 1.5 + m * 0.4, -15 - m * 14);
      scene.add(mist);
    }

    // Light misty rain drizzle
    const rain = createRainSystem({
      count: 260,
      width: 24,
      height: 16,
      depth: 42,
      center: new THREE.Vector3(0, 6.2, -12),
      speed: 20,
      streakLength: 0.72,
      windX: -1.4,
      windZ: 2.4,
      color: 0xe6f0ee,
      opacity: 0.22,
      groundY: -0.04,
      splashCount: 12,
    });
    scene.add(rain.group);

    // GPU particle system: falling leaves and sunlit embers
    const travelBox = new THREE.Vector3(14, 7, 44);
    const leaves = createParticleSystem({
      count: 220, box: travelBox, center: new THREE.Vector3(0, 3.4, -13),
      velocity: new THREE.Vector3(-0.35, -0.8, 0.3), color: 0x8fbf3f, size: 0.13, sway: 0.5, opacity: 0.95,
    });
    const embers = createParticleSystem({
      count: 160, box: travelBox, center: new THREE.Vector3(0, 3.4, -13),
      velocity: new THREE.Vector3(0.1, 0.35, 0), color: 0xffc45a, size: 0.06, sway: 0.3, opacity: 0.8, additive: true,
    });
    scene.add(leaves.points, embers.points);
    let travel = 0;

    // Articulated human explorer rig with CSM shadows
    const runner = buildGlbRunner(csmCtrl.setupMaterial);
    runner.root.position.set(0, 0, PLAYER_Z);
    scene.add(runner.root);

    const shadowTex = createContactShadowTexture();
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.3, 1.3),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 }),
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.03, PLAYER_Z);
    scene.add(contactShadow);

    // Bright spinning golden torus coin sculpted via smooth Torus + subdivided inner rim
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      metalness: 0.9,
      roughness: 0.18,
      emissive: 0xb45309,
      emissiveIntensity: 0.18,
    });
    csmCtrl.setupMaterial(goldMat);

    const entityGroup = new THREE.Group();
    scene.add(entityGroup);
    let entities: WorldEntity[] = [];

    const coinTorusGeo = new THREE.TorusGeometry(0.32, 0.085, 16, 32);
    const barrierGeo = new THREE.BoxGeometry(LANE_WIDTH * 0.92, 1.05, 0.62);
    const monolithGeo = new THREE.BoxGeometry(LANE_WIDTH * 0.88, 2.55, 0.72);
    const archPostGeo = new THREE.BoxGeometry(0.36, 2.75, 0.44);
    const archBeamGeo = new THREE.BoxGeometry(LANE_WIDTH * 1.0, 1.05, 0.64);

    const makeEntityMesh = (kind: EntityKind): THREE.Object3D => {
      if (kind === 'coin') {
        const g = new THREE.Group();
        const ring = new THREE.Mesh(coinTorusGeo, goldMat);
        ring.castShadow = true;
        g.add(ring);
        g.position.y = 0.95;
        return g;
      }
      if (kind === 'barrier') {
        const g = new THREE.Group();
        const wall = new THREE.Mesh(barrierGeo, obsBrickMat);
        wall.position.y = 0.525;
        wall.castShadow = true;
        wall.receiveShadow = true;
        g.add(wall);
        const rock = buildBoulder(boulderMat, { radius: 0.36, seed: Math.random() * 10, subdivisions: 1 });
        rock.position.set((Math.random() < 0.5 ? -1 : 1) * 0.52, 0.12, 0.42);
        g.add(rock);
        return g;
      }
      if (kind === 'arch') {
        const g = new THREE.Group();
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(archPostGeo, obsBrickMat);
          post.position.set(side * (LANE_WIDTH * 0.42), 1.375, 0);
          post.castShadow = true;
          post.receiveShadow = true;
          g.add(post);
        }
        const beam = new THREE.Mesh(archBeamGeo, obsBrickMat);
        beam.position.y = 2.25;
        beam.castShadow = true;
        beam.receiveShadow = true;
        g.add(beam);
        return g;
      }
      // Tall terracotta brick wall block flanked with Loop-subdivided gray boulders
      const g = new THREE.Group();
      const body = new THREE.Mesh(monolithGeo, obsBrickMat);
      body.position.y = 1.275;
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);
      for (const side of [-1, 1]) {
        const b = buildBoulder(boulderMat, {
          radius: 0.46 + Math.random() * 0.14,
          seed: side * 2.3 + Math.random() * 6,
          subdivisions: 1,
        });
        b.position.set(side * 0.44, 0.18, 0.48);
        g.add(b);
      }
      return g;
    };

    const clearEntities = () => {
      for (const e of entities) entityGroup.remove(e.mesh);
      entities = [];
    };

    // GPU-instanced footstep & landing dust puffs kicked up behind runner
    const dustGeo = new THREE.SphereGeometry(0.11, 7, 6);
    const dustMat = new THREE.MeshStandardMaterial({
      color: 0xd9d4c7,
      roughness: 0.95,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const DUST_COUNT = 36;
    const dustInst = new THREE.InstancedMesh(dustGeo, dustMat, DUST_COUNT);
    const dustPool: {
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      vz: number;
      age: number;
      life: number;
    }[] = Array.from({ length: DUST_COUNT }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 1,
      life: 0.5,
    }));
    let dustCursor = 0;
    const spawnDust = (x: number, y: number, z: number, count: number, spread = 0.35) => {
      for (let i = 0; i < count; i++) {
        const p = dustPool[dustCursor++ % DUST_COUNT];
        p.x = x + (Math.random() - 0.5) * spread;
        p.y = y + 0.04 + Math.random() * 0.08;
        p.z = z + (Math.random() - 0.5) * 0.25;
        p.vx = (Math.random() - 0.5) * 1.4;
        p.vy = 0.8 + Math.random() * 1.1;
        p.vz = 4.2 + Math.random() * 3.5;
        p.age = 0;
        p.life = 0.36 + Math.random() * 0.24;
      }
    };
    scene.add(dustInst);

    let lane = 0;
    let visualX = 0;
    let jumpY = 0;
    let jumpVy = 0;
    let prevAirborne = false;
    let landingSquash = 0;
    let stepTimer = 0;
    let stepSide = -1;
    let slideTimer = 0;
    let speed = 17.5;
    let dist = 0;
    let coins = 0;
    let score = 0;
    let spawnTimer = 0.55;
    let elapsed = 0;
    let disposed = false;
    let frameId = 0;
    let lastTime = performance.now();

    const spawnWave = () => {
      const lanes = [-1, 0, 1];
      const obsLane = lanes[Math.floor(Math.random() * 3)];
      const kinds: EntityKind[] = ['barrier', 'arch', 'pillar'];
      const kind = kinds[Math.floor(Math.random() * kinds.length)];
      const m = makeEntityMesh(kind);
      m.position.set(obsLane * LANE_WIDTH, 0, SPAWN_Z);
      entityGroup.add(m);
      entities.push({ lane: obsLane, z: SPAWN_Z, kind, mesh: m });

      if (Math.random() < 0.48 && dist > 45) {
        const others = lanes.filter((l) => l !== obsLane);
        const secondLane = others[Math.floor(Math.random() * others.length)];
        const secondKind = kinds[Math.floor(Math.random() * 3)];
        const m2 = makeEntityMesh(secondKind);
        m2.position.set(secondLane * LANE_WIDTH, 0, SPAWN_Z);
        entityGroup.add(m2);
        entities.push({ lane: secondLane, z: SPAWN_Z, kind: secondKind, mesh: m2 });
      }

      const coinLane = lanes.filter((l) => l !== obsLane)[Math.floor(Math.random() * 2)];
      for (let i = 0; i < 3; i++) {
        const cm = makeEntityMesh('coin');
        const cz = SPAWN_Z + 2.5 - i * 2.2;
        cm.position.set(coinLane * LANE_WIDTH, 0, cz);
        entityGroup.add(cm);
        entities.push({ lane: coinLane, z: cz, kind: 'coin', mesh: cm });
      }
    };

    const reset = () => {
      clearEntities();
      lane = 0;
      visualX = 0;
      jumpY = 0;
      jumpVy = 0;
      prevAirborne = false;
      landingSquash = 0;
      stepTimer = 0;
      slideTimer = 0;
      speed = 17.5;
      dist = 0;
      coins = 0;
      score = 0;
      spawnTimer = 0.45;
      for (const p of dustPool) p.age = p.life + 1;
      setCoinsUi(0);
      runner.root.position.set(0, 0, PLAYER_Z);
      runner.animate(0.016, 0, {
        running: false,
        speed: 0,
        airborne: false,
        sliding: false,
        jumpVy: 0,
        landingSquash: 0,
      });
      contactShadow.position.set(0, 0.03, PLAYER_Z);
      onScoreChangeRef.current(0);
    };

    actionsRef.current = {
      moveLane: (d: number) => {
        if (phaseRef.current === 'IDLE') onPhaseChangeRef.current('PLAYING');
        else if (phaseRef.current !== 'PLAYING') return;
        lane = Math.max(-1, Math.min(1, lane + d));
        sfx.click(soundRef.current);
      },
      jump: () => {
        if (phaseRef.current === 'IDLE') onPhaseChangeRef.current('PLAYING');
        else if (phaseRef.current !== 'PLAYING') return;
        if (jumpY <= 0.05) {
          jumpVy = 11.4;
          slideTimer = 0;
          spawnDust(visualX, 0.05, PLAYER_Z + 0.1, 6, 0.55);
          sfx.flap(soundRef.current);
        }
      },
      slide: () => {
        if (phaseRef.current === 'IDLE') onPhaseChangeRef.current('PLAYING');
        else if (phaseRef.current !== 'PLAYING') return;
        slideTimer = 0.65;
        if (jumpY > 0) jumpVy = -14;
        sfx.place(soundRef.current);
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
      elapsed += dt;

      const isPlaying = phaseRef.current === 'PLAYING';
      const targetFog = isPlaying ? 0.02 : 0.044;
      fog.density = THREE.MathUtils.damp(fog.density, targetFog, 3.0, dt);

      if (isPlaying) {
        speed = Math.min(34, 17.5 + dist * 0.025);
        dist += speed * dt;
        const dz = speed * dt;
        travel += dz;

        // Scroll pale gravel road PBR maps
        const uvShift = (dz * 16) / 70;
        gravelPbr.map.offset.y = (gravelPbr.map.offset.y + uvShift) % 1;
        gravelPbr.normalMap.offset.y = gravelPbr.map.offset.y;
        gravelPbr.displacementMap.offset.y = gravelPbr.map.offset.y;
        gravelPbr.roughnessMap.offset.y = gravelPbr.map.offset.y;

        for (const p of pillars) {
          p.position.z += dz;
          if (p.position.z > 10) p.position.z -= WORLD_SPAN;
        }

        // Scroll GPU-instanced gravel pebbles
        for (let i = 0; i < PEBBLE_COUNT; i++) {
          const pd = pebbleData[i];
          pd.z += dz;
          if (pd.z > 11) pd.z -= WORLD_SPAN;
          dummy.position.set(pd.x, pd.y, pd.z);
          dummy.rotation.set(0, pd.ry, 0);
          dummy.scale.set(pd.sx, pd.sy, pd.sz);
          dummy.updateMatrix();
          pebbleInst.setMatrixAt(i, dummy.matrix);
        }
        pebbleInst.instanceMatrix.needsUpdate = true;

        // Scroll GPU-instanced grass tufts
        for (let i = 0; i < TUFT_COUNT; i++) {
          const td = tuftData[i];
          td.z += dz;
          if (td.z > 11) td.z -= WORLD_SPAN;
          dummy.position.set(td.x, td.y, td.z);
          dummy.rotation.set(0, td.ry, td.rz + Math.sin(elapsed * 2.5 + i) * 0.05);
          dummy.scale.set(td.sx, td.sy, td.sx);
          dummy.updateMatrix();
          tuftInst.setMatrixAt(i, dummy.matrix);
        }
        tuftInst.instanceMatrix.needsUpdate = true;

        // Scroll GPU-instanced parapet capstones
        for (let i = 0; i < STUD_COUNT; i++) {
          const sd = studData[i];
          sd.z += dz;
          if (sd.z > 11) sd.z -= WORLD_SPAN;
          dummy.position.set(sd.x, sd.y, sd.z);
          dummy.rotation.set(0, sd.ry, 0);
          dummy.scale.set(sd.sx, 1, sd.sx);
          dummy.updateMatrix();
          studInst.setMatrixAt(i, dummy.matrix);
        }
        studInst.instanceMatrix.needsUpdate = true;

        visualX = THREE.MathUtils.damp(visualX, lane * LANE_WIDTH, 14, dt);
        if (jumpY > 0 || jumpVy > 0) {
          jumpVy -= 30 * dt;
          jumpY = Math.max(0, jumpY + jumpVy * dt);
          if (jumpY === 0) jumpVy = 0;
        }
        const isAirborne = jumpY > 0.14;
        if (prevAirborne && !isAirborne) {
          landingSquash = 1.0;
          spawnDust(visualX, 0.05, PLAYER_Z + 0.05, 8, 0.7);
        }
        prevAirborne = isAirborne;
        landingSquash = THREE.MathUtils.damp(landingSquash, 0, 9.5, dt);

        if (slideTimer > 0) slideTimer = Math.max(0, slideTimer - dt);

        // Alternating footstep dust puffs synced to sprint speed
        if (!isAirborne) {
          stepTimer -= dt;
          if (stepTimer <= 0) {
            if (slideTimer > 0) {
              stepTimer = 0.06;
              spawnDust(visualX, 0.04, PLAYER_Z + 0.25, 2, 0.36);
            } else {
              stepTimer = Math.max(0.14, 0.28 - (speed - 17.5) * 0.006);
              stepSide = -stepSide;
              spawnDust(visualX + stepSide * 0.18, 0.04, PLAYER_Z + 0.12, 2, 0.14);
            }
          }
        }

        runner.root.position.set(visualX, jumpY, PLAYER_Z);
        contactShadow.position.x = visualX;
        const sc = Math.max(0.35, 1 - jumpY * 0.16);
        contactShadow.scale.set(sc, sc, 1);

        const laneTilt = THREE.MathUtils.clamp((lane * LANE_WIDTH - visualX) * 0.55, -1, 1);
        runner.animate(dt, elapsed, {
          running: true,
          speed,
          airborne: isAirborne,
          sliding: slideTimer > 0,
          laneTilt,
          jumpVy,
          landingSquash,
        });

        // Subtle stride-synced camera follow & landing dip for visceral motion
        const strideCamBob = !isAirborne && slideTimer <= 0 ? Math.abs(Math.sin(elapsed * (4.4 + speed * 0.11))) * 0.055 : 0;
        const targetCamY = 4.1 + strideCamBob - landingSquash * 0.12 + jumpY * 0.14;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, visualX * 0.44, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamY, 10, dt);
        camera.lookAt(visualX * 0.25, 1.35 + jumpY * 0.1, -12);

        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          spawnWave();
          spawnTimer = Math.max(0.66, 1.24 - (speed - 17.5) * 0.024);
        }

        for (const e of entities) {
          e.z += dz;
          e.mesh.position.z = e.z;
          if (e.kind === 'coin') {
            e.mesh.rotation.y = elapsed * 4.2 + e.z * 0.2;
          }

          if (e.collected) continue;
          const nearZ = Math.abs(e.z - PLAYER_Z) < 0.78;
          const sameLane = Math.abs(visualX - e.lane * LANE_WIDTH) < 0.92;
          if (nearZ && sameLane) {
            if (e.kind === 'coin') {
              e.collected = true;
              entityGroup.remove(e.mesh);
              coins += 1;
              setCoinsUi(coins);
              sfx.coin(soundRef.current);
            } else if (e.kind === 'barrier' && jumpY < 0.95) {
              sfx.gameOver(soundRef.current);
              onGameOverRef.current(score, `Tripped on brick barrier · ${coins} coins`);
            } else if (e.kind === 'arch' && slideTimer <= 0) {
              sfx.gameOver(soundRef.current);
              onGameOverRef.current(score, `Hit brick archway · ${coins} coins`);
            } else if (e.kind === 'pillar') {
              sfx.gameOver(soundRef.current);
              onGameOverRef.current(score, `Crashed into brick wall · ${coins} coins`);
            }
          }
        }

        entities = entities.filter((e) => {
          if (e.collected) return false;
          if (e.z > 10) {
            entityGroup.remove(e.mesh);
            return false;
          }
          return true;
        });

        const nextScore = Math.floor(dist * 1.4) + coins * 10;
        if (nextScore !== score) {
          score = nextScore;
          onScoreChangeRef.current(score);
        }
      } else {
        runner.animate(dt, elapsed, {
          running: false,
          speed: 0,
          airborne: false,
          sliding: false,
        });
      }

      // Gently animate GPU-instanced drifting dust/pollen motes
      for (let i = 0; i < MOTE_COUNT; i++) {
        const md = moteData[i];
        const mx = md.x + Math.sin(elapsed * md.speed + md.phase) * 0.45;
        const my = md.y + Math.cos(elapsed * md.speed * 0.8 + md.phase) * 0.3;
        dummy.position.set(mx, my, md.z);
        dummy.rotation.set(0, 0, 0);
        const s = 0.75 + Math.sin(elapsed * 2.0 + md.phase) * 0.25;
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        moteInst.setMatrixAt(i, dummy.matrix);
      }
      moteInst.instanceMatrix.needsUpdate = true;

      // Update GPU-instanced footstep & landing dust puffs
      for (let i = 0; i < DUST_COUNT; i++) {
        const p = dustPool[i];
        if (p.age < p.life) {
          p.age += dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy = Math.max(0, p.vy - 1.6 * dt);
          const u = Math.min(1, p.age / p.life);
          const s = (0.55 + u * 1.45) * (1 - u * 0.85);
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(Math.max(0.001, s));
        } else {
          dummy.position.set(0, -10, 0);
          dummy.scale.setScalar(0.001);
        }
        dummy.updateMatrix();
        dustInst.setMatrixAt(i, dummy.matrix);
      }
      dustInst.instanceMatrix.needsUpdate = true;

      rain.update(dt, elapsed);
      leaves.update(elapsed, travel);
      embers.update(elapsed, travel);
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
      roadReflector.dispose();
      rain.dispose();
      leaves.dispose();
      embers.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      mistPlaneGeo.dispose();
      mistMat.dispose();
      pillarShaftGeo.dispose();
      pillarBaseGeo.dispose();
      pillarCapGeo.dispose();
      parapetGeo.dispose();
      parapetCopingGeo.dispose();
      pebbleGeo.dispose();
      pebbleMat.dispose();
      tuftGeo.dispose();
      tuftMat.dispose();
      studGeo.dispose();
      studMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
      coinTorusGeo.dispose();
      barrierGeo.dispose();
      monolithGeo.dispose();
      archPostGeo.dispose();
      archBeamGeo.dispose();
      csmCtrl.dispose();
      runner.dispose();
      gravelPbr.dispose();
      brickPbr.dispose();
      wallBrickPbr.dispose();
      blockBrickPbr.dispose();
      barkPbr.dispose();
      shadowTex.dispose();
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
      switch (e.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          actionsRef.current.moveLane(-1);
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          actionsRef.current.moveLane(1);
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
        case ' ':
          if (phaseRef.current === 'PLAYING' || phaseRef.current === 'IDLE') {
            e.preventDefault();
            actionsRef.current.jump();
          }
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          actionsRef.current.slide();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="relative w-full h-full min-h-[480px] bg-[#b5c4b2] select-none overflow-hidden">
      <div
        ref={mountRef}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          if (!touchRef.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touchRef.current.x;
          const dy = t.clientY - touchRef.current.y;
          touchRef.current = null;
          if (Math.abs(dx) < 18 && Math.abs(dy) < 18) return;
          if (Math.abs(dx) > Math.abs(dy)) actionsRef.current.moveLane(dx > 0 ? 1 : -1);
          else if (dy < 0) actionsRef.current.jump();
          else actionsRef.current.slide();
        }}
        className="w-full h-full touch-none"
      />
      <div className="pointer-events-none absolute top-3 left-3 px-2 py-0.5 rounded bg-black/45 text-white text-xs font-mono tabular-nums tracking-tight">
        Coins: {coinsUi}
      </div>
      <div className="pointer-events-none absolute bottom-2.5 right-3 px-2 py-0.5 rounded bg-black/35 text-white/85 text-[11px]">
        ←/→ Lane · ↑/Space Jump · ↓ Slide
      </div>
    </div>
  );
}
