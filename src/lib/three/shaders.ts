import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';

export interface PomOptions {
  /** World/UV depth multiplier for parallax ray-marching (typically 0.015 - 0.065) */
  heightScale?: number;
  /** Minimum linear ray-march steps when viewing straight-on */
  minLayers?: number;
  /** Maximum linear ray-march steps at grazing angles */
  maxLayers?: number;
  /** Subtle self-shadowing intensity inside deep parallax crevices (0 - 0.65) */
  shadowStrength?: number;
  /** Relative UV multiplier if heightMap/normalMap repeat differs from diffuse map */
  heightUvScale?: number;
  /** Unique shader program cache suffix */
  cacheKey?: string;
}

/**
 * Injects real ray-marched Steep Parallax Occlusion Mapping (linear search +
 * 4-step binary refinement + crevice self-shadowing) using a screen-space
 * cotangent frame (dFdx/dFdy). Safely chains on top of any existing
 * `material.onBeforeCompile` hook (e.g. CSM.setupMaterial).
 */
export function applyParallaxOcclusionMapping(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  heightMap: THREE.Texture,
  options: PomOptions = {},
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const heightScale = options.heightScale ?? 0.04;
  const minLayers = options.minLayers ?? 6;
  const maxLayers = options.maxLayers ?? 16;
  const shadowStrength = options.shadowStrength ?? 0.32;
  const heightUvScale = options.heightUvScale ?? 1.0;
  const cacheKey = options.cacheKey ?? 'pom_v1';

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);

  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return `${base}|${cacheKey}_${heightUvScale.toFixed(2)}`;
  };

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }

    shader.uniforms.uPomHeightMap = { value: heightMap };
    shader.uniforms.uPomScale = { value: heightScale };
    shader.uniforms.uPomMinLayers = { value: minLayers };
    shader.uniforms.uPomMaxLayers = { value: maxLayers };
    shader.uniforms.uPomShadow = { value: shadowStrength };
    shader.uniforms.uPomHeightUvScale = { value: heightUvScale };

    shader.fragmentShader =
      `
uniform sampler2D uPomHeightMap;
uniform float uPomScale;
uniform float uPomMinLayers;
uniform float uPomMaxLayers;
uniform float uPomShadow;
uniform float uPomHeightUvScale;

vec2 playboxComputePomOffset(vec2 baseUv, vec3 viewPos, vec3 geomNormal, out float outDepth) {
  outDepth = 0.0;
  vec3 V = normalize(viewPos);
  vec3 N = normalize(geomNormal);
  vec3 dPosX = dFdx(-viewPos);
  vec3 dPosY = dFdy(-viewPos);
  vec2 dUvX = dFdx(baseUv);
  vec2 dUvY = dFdy(baseUv);

  float det = dUvX.x * dUvY.y - dUvX.y * dUvY.x;
  if (abs(det) < 1e-8) return vec2(0.0);

  vec3 r1 = cross(dPosY, N);
  vec3 r2 = cross(N, dPosX);
  vec3 T = (r1 * dUvX.x + r2 * dUvY.x) * (1.0 / det);
  vec3 B = (r1 * dUvX.y + r2 * dUvY.y) * (1.0 / det);

  float lenT = max(length(T), 1e-5);
  float lenB = max(length(B), 1e-5);
  T /= lenT;
  B /= lenB;

  vec3 viewDirTS = normalize(vec3(dot(V, T), dot(V, B), max(abs(dot(V, N)), 0.18)));
  float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
  float numLayers = mix(uPomMaxLayers, uPomMinLayers, ndotv);
  float layerDepth = 1.0 / numLayers;

  vec2 maxOffset = (viewDirTS.xy / max(viewDirTS.z, 0.35)) * uPomScale;
  maxOffset = clamp(maxOffset, vec2(-0.085), vec2(0.085));
  vec2 deltaUv = maxOffset / numLayers;

  vec2 curUv = baseUv;
  float curLayerDepth = 0.0;
  float curMapDepth = 1.0 - texture2D(uPomHeightMap, curUv * uPomHeightUvScale).r;

  for (int i = 0; i < 18; i++) {
    if (float(i) >= numLayers || curLayerDepth >= curMapDepth) break;
    curUv -= deltaUv;
    curLayerDepth += layerDepth;
    curMapDepth = 1.0 - texture2D(uPomHeightMap, curUv * uPomHeightUvScale).r;
  }

  // Binary refinement (4 steps) for crisp brick/mortar silhouettes
  vec2 refineStep = deltaUv * 0.5;
  float refineLayer = layerDepth * 0.5;
  for (int j = 0; j < 4; j++) {
    if (curMapDepth > curLayerDepth) {
      curUv -= refineStep;
      curLayerDepth += refineLayer;
    } else {
      curUv += refineStep;
      curLayerDepth -= refineLayer;
    }
    curMapDepth = 1.0 - texture2D(uPomHeightMap, curUv * uPomHeightUvScale).r;
    refineStep *= 0.5;
    refineLayer *= 0.5;
  }

  outDepth = clamp(curMapDepth, 0.0, 1.0);
  return curUv - baseUv;
}
` + shader.fragmentShader;

    // Replace map_fragment with POM-offset sample + subtle crevice self-shadowing
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
vec2 pomDelta = vec2(0.0);
float pomDepth = 0.0;
#ifdef USE_MAP
  vec3 pomGeomNormal;
  #ifdef FLAT_SHADED
    pomGeomNormal = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
  #else
    pomGeomNormal = normalize( vNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );
  #endif
  pomDelta = playboxComputePomOffset(vMapUv, vViewPosition, pomGeomNormal, pomDepth);
  vec2 pomMapUv = vMapUv + pomDelta;
  vec4 sampledDiffuseColor = texture2D( map, pomMapUv );
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
  #endif
  diffuseColor *= sampledDiffuseColor;
  diffuseColor.rgb *= mix(1.0, 1.0 - uPomShadow, pomDepth * pomDepth);
#endif
`,
    );

    // Offset roughness map lookup in lockstep with POM depth
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv + pomDelta * uPomHeightUvScale );
  roughnessFactor *= texelRoughness.g;
#endif
`,
    );

    // Offset tangent-space normal map lookup in lockstep with POM depth
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',
      `
#ifdef USE_NORMALMAP_OBJECTSPACE
  normal = texture2D( normalMap, vNormalMapUv + pomDelta * uPomHeightUvScale ).xyz * 2.0 - 1.0;
  #ifdef FLIP_SIDED
    normal = - normal;
  #endif
  #ifdef DOUBLE_SIDED
    normal = normal * faceDirection;
  #endif
  normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 mapN = texture2D( normalMap, vNormalMapUv + pomDelta * uPomHeightUvScale ).xyz * 2.0 - 1.0;
  #if defined( USE_PACKED_NORMALMAP )
    mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
  #endif
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif
`,
    );
  };

  material.needsUpdate = true;
  return material;
}

export interface LeafTranslucencyOptions {
  /** World-space vector pointing toward the sun (normalized inside shader) */
  sunDirection?: THREE.Vector3;
  /** Warm chlorophyll tint for backlit subsurface glow */
  translucencyColor?: THREE.ColorRepresentation;
  /** Tightness exponent of backlit transmission lobe */
  power?: number;
  /** Overall intensity multiplier of translucent glow */
  scale?: number;
  /** Normal perturbation warping the transmission vector */
  distortion?: number;
  /** Ambient warm leaf-through scatter lift */
  wrap?: number;
  /** Unique shader program cache suffix */
  cacheKey?: string;
}

/**
 * Adds physically-plausible backlit leaf subsurface scattering (SSS) /
 * translucency directly into `reflectedLight.directDiffuse` inside
 * `#include <lights_fragment_end>`. Safely chains on top of existing
 * `material.onBeforeCompile` hooks (e.g. CSM.setupMaterial).
 */
export function applyLeafTranslucency(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  options: LeafTranslucencyOptions = {},
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const sunDirection = (options.sunDirection ?? new THREE.Vector3(0.45, 0.75, 0.45))
    .clone()
    .normalize();
  const translucencyColor = new THREE.Color(options.translucencyColor ?? 0xb8f04a);
  const power = options.power ?? 2.8;
  const scale = options.scale ?? 1.15;
  const distortion = options.distortion ?? 0.35;
  const wrap = options.wrap ?? 0.28;
  const cacheKey = options.cacheKey ?? 'leaf_sss_v1';

  const prevCompile = material.onBeforeCompile;
  const prevCacheKey = material.customProgramCacheKey?.bind(material);

  material.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return `${base}|${cacheKey}`;
  };

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(material, shader, renderer);
    }

    shader.uniforms.uLeafSunDir = { value: sunDirection };
    shader.uniforms.uLeafTransColor = { value: translucencyColor };
    shader.uniforms.uLeafPower = { value: power };
    shader.uniforms.uLeafScale = { value: scale };
    shader.uniforms.uLeafDistortion = { value: distortion };
    shader.uniforms.uLeafWrap = { value: wrap };

    shader.fragmentShader =
      `
uniform vec3 uLeafSunDir;
uniform vec3 uLeafTransColor;
uniform float uLeafPower;
uniform float uLeafScale;
uniform float uLeafDistortion;
uniform float uLeafWrap;
` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `
#include <lights_fragment_end>
{
  vec3 leafSunView = normalize((viewMatrix * vec4(uLeafSunDir, 0.0)).xyz);
  vec3 leafViewDir = normalize(geometryViewDir);
  vec3 leafBackDir = normalize(leafSunView + geometryNormal * uLeafDistortion);
  float leafBackDot = clamp(dot(leafViewDir, -leafBackDir), 0.0, 1.0);
  float leafTransmit = pow(leafBackDot, uLeafPower) * uLeafScale;
  float leafWrapLit = clamp((dot(-geometryNormal, leafSunView) + uLeafWrap) / (1.0 + uLeafWrap), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uLeafTransColor * (leafTransmit + leafWrapLit * 0.24);
}
`,
    );
  };

  material.needsUpdate = true;
  return material;
}

export interface CascadeShadowOptions {
  camera: THREE.PerspectiveCamera;
  scene: THREE.Scene;
  isSoftwareGl: boolean;
  /** Light ray travel direction (from sun toward scene origin) */
  lightDirection?: THREE.Vector3;
  maxFar?: number;
  cascades?: number;
  shadowMapSize?: number;
  lightIntensity?: number;
  lightColor?: THREE.ColorRepresentation;
}

export interface CascadeShadowController {
  csm: CSM | null;
  fallbackLight: THREE.DirectionalLight | null;
  setupMaterial: (mat: THREE.Material) => void;
  update: () => void;
  dispose: () => void;
}

/**
 * Sets up real Cascaded Shadow Maps (`three/addons/csm/CSM.js`) on hardware
 * WebGL with practical splits and smooth fade blending. On software WebGL
 * (SwiftShader / llvmpipe), falls back cleanly to a matching unshadowed
 * directional light so scene brightness stays consistent.
 */
export function createCascadeShadows(options: CascadeShadowOptions): CascadeShadowController {
  const dir = (options.lightDirection ?? new THREE.Vector3(0.45, -0.78, 0.42)).clone().normalize();
  const lightIntensity = options.lightIntensity ?? 2.3;
  const lightColor = new THREE.Color(options.lightColor ?? 0xffe4ad);

  if (options.isSoftwareGl) {
    const fallback = new THREE.DirectionalLight(lightColor, lightIntensity);
    fallback.position.copy(dir).multiplyScalar(-24);
    options.scene.add(fallback);
    return {
      csm: null,
      fallbackLight: fallback,
      setupMaterial: () => {},
      update: () => {},
      dispose: () => {
        options.scene.remove(fallback);
        fallback.dispose();
      },
    };
  }

  const csm = new CSM({
    camera: options.camera,
    parent: options.scene,
    cascades: options.cascades ?? 3,
    maxFar: options.maxFar ?? 60,
    mode: 'practical',
    shadowMapSize: options.shadowMapSize ?? 1024,
    shadowBias: -0.0004,
    lightDirection: dir,
    lightIntensity,
    lightMargin: 18,
  });
  csm.fade = true;

  for (const light of csm.lights) {
    light.color.copy(lightColor);
    light.shadow.normalBias = 0.025;
  }

  return {
    csm,
    fallbackLight: null,
    setupMaterial: (mat: THREE.Material) => {
      csm.setupMaterial(mat);
    },
    update: () => {
      csm.update();
    },
    dispose: () => {
      csm.remove();
      csm.dispose();
    },
  };
}

/**
 * Generates an organic arched palm frond geometry pivoted at the stem base (0, 0, 0).
 */
function createPalmFrondGeometry(length = 2.4, width = 0.85, droop = 0.85): THREE.BufferGeometry {
  const segL = 10;
  const segW = 2;
  const geo = new THREE.PlaneGeometry(length, width, segL, segW);
  geo.translate(length * 0.5, 0, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = Math.max(0, Math.min(1, x / length));
    // Taper leaflets cleanly from base stem to pointed tip
    const taper = Math.sin(Math.pow(t, 0.72) * Math.PI) * (1.0 - 0.18 * t);
    const ny = y * taper;
    // Slight V-fold along center midrib + graceful parabolic droop
    const vFold = Math.abs(ny) * 0.18;
    const archY = Math.sin(t * Math.PI * 0.72) * 0.36 - t * t * droop + vFold;
    // Subtle organic frond feather wave
    const wave = Math.sin(t * 14.0) * 0.025 * Math.abs(ny);
    pos.setXYZ(i, x, archY + wave, ny);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a grounded multi-frond procedural palm tree (pivot at y = 0).
 */
export function buildPalmTree(
  barkMat: THREE.MeshStandardMaterial,
  leafMat: THREE.MeshStandardMaterial,
  options: { height?: number; lean?: number; frondCount?: number; seed?: number } = {},
): THREE.Group {
  const height = options.height ?? 4.8;
  const lean = options.lean ?? 0.45;
  const frondCount = options.frondCount ?? 8;
  const seed = options.seed ?? 1.0;

  const group = new THREE.Group();

  // Gently curving ringed trunk along CatmullRomCurve3
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(Math.sin(seed) * lean * 0.4, height * 0.35, Math.cos(seed) * lean * 0.25),
    new THREE.Vector3(Math.sin(seed) * lean * 0.9, height * 0.72, Math.cos(seed) * lean * 0.45),
    new THREE.Vector3(Math.sin(seed) * lean, height, Math.cos(seed) * lean * 0.55),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 10, 0.17, 10, false);
  const tPos = trunkGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const py = tPos.getY(i);
    const ratio = Math.max(0, Math.min(1, py / height));
    const pt = curve.getPoint(ratio);
    const taper = 1.15 - ratio * 0.46 + Math.sin(ratio * 28) * 0.06;
    tPos.setX(i, pt.x + (tPos.getX(i) - pt.x) * taper);
    tPos.setZ(i, pt.z + (tPos.getZ(i) - pt.z) * taper);
  }
  tPos.needsUpdate = true;
  trunkGeo.computeVertexNormals();

  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // Crown positioned precisely at top of trunk
  const crown = new THREE.Group();
  crown.position.copy(curve.getPoint(1));
  group.add(crown);

  const frondGeo = createPalmFrondGeometry(2.35, 0.92, 0.95);
  const upperFrondGeo = createPalmFrondGeometry(1.75, 0.72, 0.45);

  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + seed * 0.7;
    const isUpper = i % 2 === 1;
    const frond = new THREE.Mesh(isUpper ? upperFrondGeo : frondGeo, leafMat);
    frond.rotation.y = angle;
    frond.rotation.z = isUpper ? 0.34 : 0.08 + ((i * 17) % 10) * 0.015;
    frond.castShadow = true;
    frond.receiveShadow = true;
    crown.add(frond);
  }

  return group;
}

/**
 * Builds a grounded cluster of arched translucent jungle fern blades (pivot at y = 0).
 */
export function buildFernCluster(
  leafMat: THREE.MeshStandardMaterial,
  options: { scale?: number; bladeCount?: number; seed?: number } = {},
): THREE.Group {
  const scale = options.scale ?? 1.0;
  const bladeCount = options.bladeCount ?? 7;
  const seed = options.seed ?? 0.5;
  const group = new THREE.Group();
  const bladeGeo = createPalmFrondGeometry(1.15 * scale, 0.44 * scale, 0.52 * scale);

  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2 + seed;
    const blade = new THREE.Mesh(bladeGeo, leafMat);
    blade.rotation.y = angle;
    blade.rotation.z = 0.25 + ((i * 13) % 7) * 0.05;
    blade.scale.setScalar(0.82 + ((i * 19) % 5) * 0.09);
    blade.castShadow = true;
    blade.receiveShadow = true;
    group.add(blade);
  }
  return group;
}

/**
 * Builds a grounded leafy oak/broadleaf tree with branching boughs and dense
 * translucent foliage clusters matching the template aesthetic.
 */
export function buildBroadleafTree(
  barkMat: THREE.MeshStandardMaterial,
  leafMat: THREE.MeshStandardMaterial,
  options: { height?: number; crownScale?: number; seed?: number } = {},
): THREE.Group {
  const height = options.height ?? 4.2;
  const crownScale = options.crownScale ?? 1.0;
  const seed = options.seed ?? 1.0;
  const group = new THREE.Group();

  // Slightly crooked organic trunk
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(Math.sin(seed) * 0.14, height * 0.35, Math.cos(seed) * 0.1),
    new THREE.Vector3(Math.sin(seed * 1.4) * 0.22, height * 0.68, Math.cos(seed * 1.2) * 0.16),
  ]);
  const trunkGeo = new THREE.TubeGeometry(curve, 8, 0.2, 8, false);
  const tPos = trunkGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < tPos.count; i++) {
    const py = tPos.getY(i);
    const ratio = Math.max(0, Math.min(1, py / (height * 0.7)));
    const pt = curve.getPoint(ratio);
    const taper = 1.32 - ratio * 0.56;
    tPos.setX(i, pt.x + (tPos.getX(i) - pt.x) * taper);
    tPos.setZ(i, pt.z + (tPos.getZ(i) - pt.z) * taper);
  }
  tPos.needsUpdate = true;
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, barkMat);
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  const fork = curve.getPoint(1);
  // Forked boughs reaching into the leafy crown
  const branchOffsets = [
    new THREE.Vector3(-0.75 * crownScale, 1.05 * crownScale, 0.32),
    new THREE.Vector3(0.8 * crownScale, 0.95 * crownScale, -0.26),
    new THREE.Vector3(0.12, 1.35 * crownScale, 0.5 * crownScale),
    new THREE.Vector3(-0.22, 1.15 * crownScale, -0.55 * crownScale),
  ];
  const leafClusterGeo = new THREE.IcosahedronGeometry(0.92 * crownScale, 1);
  // Perturb vertices subtly for organic leafy silhouettes
  const lPos = leafClusterGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lPos.count; i++) {
    const x = lPos.getX(i);
    const y = lPos.getY(i);
    const z = lPos.getZ(i);
    const n = 0.86 + Math.abs(Math.sin(x * 3.7 + y * 2.9 + z * 4.1)) * 0.28;
    lPos.setXYZ(i, x * n, y * n * 0.84, z * n);
  }
  lPos.needsUpdate = true;
  leafClusterGeo.computeVertexNormals();

  branchOffsets.forEach((off, idx) => {
    const bCurve = new THREE.LineCurve3(fork, fork.clone().add(off.clone().multiplyScalar(0.75)));
    const bMesh = new THREE.Mesh(new THREE.TubeGeometry(bCurve, 4, 0.085, 6, false), barkMat);
    bMesh.castShadow = true;
    group.add(bMesh);

    const puff = new THREE.Mesh(leafClusterGeo, leafMat);
    puff.position.copy(fork).add(off);
    puff.scale.setScalar(0.85 + ((idx * 17) % 4) * 0.12);
    puff.rotation.set(seed + idx * 0.7, idx * 1.3, 0);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  });

  // Central crown cap
  const topPuff = new THREE.Mesh(leafClusterGeo, leafMat);
  topPuff.position.copy(fork).add(new THREE.Vector3(0, 1.55 * crownScale, 0));
  topPuff.scale.setScalar(1.08);
  topPuff.castShadow = true;
  topPuff.receiveShadow = true;
  group.add(topPuff);

  return group;
}

/**
 * Performs real Loop-style triangle subdivision on a BufferGeometry:
 * splits every triangle into 4 by inserting edge midpoints, applies smooth
 * neighborhood vertex weighting (creating a true smooth subdivision surface),
 * preserves/interpolates UVs, and recomputes smooth vertex normals.
 */
export function subdivideGeometry(
  source: THREE.BufferGeometry,
  iterations = 1,
): THREE.BufferGeometry {
  let geo = source.index ? source.toNonIndexed() : source.clone();

  for (let iter = 0; iter < iterations; iter++) {
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
    const triCount = Math.floor(posAttr.count / 3);

    // Weld vertices spatially for adjacency smoothing
    const keyOf = (x: number, y: number, z: number) =>
      `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;

    const uniquePos: THREE.Vector3[] = [];
    const keyToId = new Map<string, number>();
    const getOrAdd = (x: number, y: number, z: number): number => {
      const k = keyOf(x, y, z);
      const found = keyToId.get(k);
      if (found !== undefined) return found;
      const id = uniquePos.length;
      uniquePos.push(new THREE.Vector3(x, y, z));
      keyToId.set(k, id);
      return id;
    };

    const neighborSets: Set<number>[] = [];
    const edgeOpposites = new Map<string, number[]>();
    const edgeKey = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);

    const tris: [number, number, number][] = [];
    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3;
      const a = getOrAdd(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ(i0));
      const b = getOrAdd(posAttr.getX(i0 + 1), posAttr.getY(i0 + 1), posAttr.getZ(i0 + 1));
      const c = getOrAdd(posAttr.getX(i0 + 2), posAttr.getY(i0 + 2), posAttr.getZ(i0 + 2));
      tris.push([a, b, c]);

      while (neighborSets.length < uniquePos.length) neighborSets.push(new Set());
      neighborSets[a].add(b).add(c);
      neighborSets[b].add(a).add(c);
      neighborSets[c].add(a).add(b);

      for (const [e0, e1, opp] of [
        [a, b, c],
        [b, c, a],
        [c, a, b],
      ] as const) {
        const ek = edgeKey(e0, e1);
        let list = edgeOpposites.get(ek);
        if (!list) {
          list = [];
          edgeOpposites.set(ek, list);
        }
        list.push(opp);
      }
    }

    // Even vertex Loop smoothing: (1 - n*beta)*v + beta * sum(neighbors)
    const smoothed = uniquePos.map((v, id) => {
      const nbrs = neighborSets[id];
      const n = nbrs.size;
      if (n === 0) return v.clone();
      const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
      const out = v.clone().multiplyScalar(1 - n * beta);
      for (const nid of nbrs) {
        out.addScaledVector(uniquePos[nid], beta);
      }
      return out;
    });

    // Odd edge midpoint Loop weighting: 3/8*(v0+v1) + 1/8*(opp0+opp1)
    const getEdgeMid = (a: number, b: number): THREE.Vector3 => {
      const ek = edgeKey(a, b);
      const opps = edgeOpposites.get(ek);
      const v0 = uniquePos[a];
      const v1 = uniquePos[b];
      if (opps && opps.length === 2) {
        return new THREE.Vector3()
          .addScaledVector(v0, 0.375)
          .addScaledVector(v1, 0.375)
          .addScaledVector(uniquePos[opps[0]], 0.125)
          .addScaledVector(uniquePos[opps[1]], 0.125);
      }
      return new THREE.Vector3().addVectors(v0, v1).multiplyScalar(0.5);
    };

    const nextPos = new Float32Array(triCount * 4 * 3 * 3);
    const nextUv = uvAttr ? new Float32Array(triCount * 4 * 3 * 2) : null;
    let pOff = 0;
    let uOff = 0;

    const pushVert = (v: THREE.Vector3, u?: number, w?: number) => {
      nextPos[pOff++] = v.x;
      nextPos[pOff++] = v.y;
      nextPos[pOff++] = v.z;
      if (nextUv) {
        nextUv[uOff++] = u ?? 0;
        nextUv[uOff++] = w ?? 0;
      }
    };

    for (let t = 0; t < triCount; t++) {
      const [a, b, c] = tris[t];
      const sa = smoothed[a];
      const sb = smoothed[b];
      const sc = smoothed[c];
      const mab = getEdgeMid(a, b);
      const mbc = getEdgeMid(b, c);
      const mca = getEdgeMid(c, a);

      const u0 = uvAttr ? uvAttr.getX(t * 3) : 0;
      const v0 = uvAttr ? uvAttr.getY(t * 3) : 0;
      const u1 = uvAttr ? uvAttr.getX(t * 3 + 1) : 0;
      const v1 = uvAttr ? uvAttr.getY(t * 3 + 1) : 0;
      const u2 = uvAttr ? uvAttr.getX(t * 3 + 2) : 0;
      const v2 = uvAttr ? uvAttr.getY(t * 3 + 2) : 0;

      const u01 = (u0 + u1) * 0.5;
      const v01 = (v0 + v1) * 0.5;
      const u12 = (u1 + u2) * 0.5;
      const v12 = (v1 + v2) * 0.5;
      const u20 = (u2 + u0) * 0.5;
      const v20 = (v2 + v0) * 0.5;

      // 4 child triangles preserving winding
      pushVert(sa, u0, v0); pushVert(mab, u01, v01); pushVert(mca, u20, v20);
      pushVert(mab, u01, v01); pushVert(sb, u1, v1); pushVert(mbc, u12, v12);
      pushVert(mca, u20, v20); pushVert(mbc, u12, v12); pushVert(sc, u2, v2);
      pushVert(mab, u01, v01); pushVert(mbc, u12, v12); pushVert(mca, u20, v20);
    }

    const nextGeo = new THREE.BufferGeometry();
    nextGeo.setAttribute('position', new THREE.BufferAttribute(nextPos, 3));
    if (nextUv) {
      nextGeo.setAttribute('uv', new THREE.BufferAttribute(nextUv, 2));
    }
    if (geo !== source) geo.dispose();
    geo = nextGeo;
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a grounded displaced gray stone boulder using Loop subdivision surfaces
 * for smooth organic silhouette curvature.
 */
export function buildBoulder(
  stoneMat: THREE.MeshStandardMaterial,
  options: { radius?: number; seed?: number; subdivisions?: number } = {},
): THREE.Mesh {
  const radius = options.radius ?? 0.55;
  const seed = options.seed ?? 1.0;
  const baseGeo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = baseGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n = 0.78 + Math.abs(Math.sin(x * 4.2 + seed) * Math.cos(z * 3.8 + y * 3.1)) * 0.38;
    pos.setXYZ(i, x * n * 1.15, Math.max(-radius * 0.45, y * n * 0.72), z * n);
  }
  pos.needsUpdate = true;

  const geo = subdivideGeometry(baseGeo, options.subdivisions ?? 1);
  baseGeo.dispose();

  const mesh = new THREE.Mesh(geo, stoneMat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.y = radius * 0.35;
  return mesh;
}
