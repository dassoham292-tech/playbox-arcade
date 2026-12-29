import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const PHOTOSCAN_TEXTURES = {
  templeStone: '/src/assets/images/tex_temple_stone_1798464123965.jpg',
  marblePillar: '/src/assets/images/tex_marble_pillar_1798464124321.jpg',
  mapleLane: '/src/assets/images/tex_maple_lane_1798464124290.jpg',
  sisalDart: '/src/assets/images/tex_sisal_dart_1798464123992.jpg',
  jungleBark: '/src/assets/images/tex_jungle_bark_1798464122891.jpg',
  birdFeather: '/src/assets/images/tex_bird_feather_1798464123390.jpg',
} as const;

export function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface StudioContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  isSoftwareGl: boolean;
  maxAnisotropy: number;
  scheduleNext: (cb: () => void) => number;
  dispose: () => void;
}

export function createStudioContext(container: HTMLElement): StudioContext {
  const isSoftwareGl = detectSoftwareGl();
  const width = Math.max(320, container.clientWidth || 640);
  const height = Math.max(240, container.clientHeight || 480);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmrem.dispose();

  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

  const scheduleNext = (cb: () => void): number => {
    if (!isSoftwareGl) {
      return requestAnimationFrame(cb);
    }
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    if (!sync) {
      return window.setTimeout(cb, 80);
    }
    let timer = 0;
    const poll = () => {
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        timer = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        timer = window.setTimeout(cb, 80);
      }
    };
    timer = window.setTimeout(poll, 5);
    return timer;
  };

  const dispose = () => {
    envTarget.dispose();
    scene.environment = null;
    renderer.dispose();
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement);
    }
  };

  return { renderer, scene, isSoftwareGl, maxAnisotropy, scheduleNext, dispose };
}

export interface PhotoscannedPBRSet {
  map: THREE.Texture;
  normalMap: THREE.DataTexture;
  displacementMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  aoMap: THREE.DataTexture;
  ready: Promise<void>;
  dispose: () => void;
}

/**
 * Loads a photoscanned albedo image and synthesizes matching linear tangent-space
 * normal, displacement heightfield, roughness, and ambient occlusion maps on an
 * offscreen canvas via a 3x3 Sobel operator.
 */
export function loadPhotoscannedPBR(
  url: string,
  options: {
    repeatX?: number;
    repeatY?: number;
    anisotropy?: number;
    normalStrength?: number;
    roughnessBase?: number;
    roughnessRange?: number;
    mapSize?: number;
  } = {},
): PhotoscannedPBRSet {
  const repeatX = options.repeatX ?? 1;
  const repeatY = options.repeatY ?? 1;
  const anisotropy = options.anisotropy ?? 4;
  const normalStrength = options.normalStrength ?? 2.6;
  const roughnessBase = options.roughnessBase ?? 0.52;
  const roughnessRange = options.roughnessRange ?? 0.35;
  const size = options.mapSize ?? 256;

  // Initialize neutral 2x2 placeholder maps so materials render safely on frame 1
  const makePlaceholder = (r: number, g: number, b: number, isSrgb = false) => {
    const data = new Uint8Array([r, g, b, 255, r, g, b, 255, r, g, b, 255, r, g, b, 255]);
    const tex = new THREE.DataTexture(data, 2, 2);
    tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  const map = new THREE.Texture();
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;

  const normalMap = makePlaceholder(128, 128, 255, false);
  const displacementMap = makePlaceholder(128, 128, 128, false);
  const roughnessMap = makePlaceholder(180, 180, 180, false);
  const aoMap = makePlaceholder(255, 255, 255, false);

  let disposed = false;

  const ready = new Promise<void>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) {
        resolve();
        return;
      }

      map.image = img;
      map.needsUpdate = true;

      // Sample albedo onto offscreen canvas to derive Sobel height/normal/roughness/AO maps
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve();
        return;
      }
      ctx.drawImage(img, 0, 0, size, size);
      const src = ctx.getImageData(0, 0, size, size).data;

      const heights = new Float32Array(size * size);
      let minH = 1;
      let maxH = 0;
      for (let i = 0; i < size * size; i++) {
        const idx = i * 4;
        const h = (0.299 * src[idx] + 0.587 * src[idx + 1] + 0.114 * src[idx + 2]) / 255;
        heights[i] = h;
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
      const span = Math.max(0.05, maxH - minH);
      for (let i = 0; i < heights.length; i++) {
        heights[i] = (heights[i] - minH) / span;
      }

      const normData = new Uint8Array(size * size * 4);
      const dispData = new Uint8Array(size * size * 4);
      const roughData = new Uint8Array(size * size * 4);
      const aoData = new Uint8Array(size * size * 4);

      const sampleH = (x: number, y: number) => {
        const wx = (x + size) % size;
        const wy = (y + size) % size;
        return heights[wy * size + wx];
      };

      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = y * size + x;
          const idx = i * 4;
          const h = heights[i];

          // 3x3 Sobel gradient for tangent-space normal map
          const tl = sampleH(x - 1, y - 1);
          const tc = sampleH(x, y - 1);
          const tr = sampleH(x + 1, y - 1);
          const ml = sampleH(x - 1, y);
          const mr = sampleH(x + 1, y);
          const bl = sampleH(x - 1, y + 1);
          const bc = sampleH(x, y + 1);
          const br = sampleH(x + 1, y + 1);

          const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * normalStrength;
          const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * normalStrength;
          const dz = 1.0;
          const invLen = 1 / Math.hypot(dx, dy, dz);

          normData[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
          normData[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
          normData[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
          normData[idx + 3] = 255;

          const dv = Math.round(h * 255);
          dispData[idx] = dv;
          dispData[idx + 1] = dv;
          dispData[idx + 2] = dv;
          dispData[idx + 3] = 255;

          const rough = Math.max(0.08, Math.min(0.98, roughnessBase + (1 - h) * roughnessRange));
          const rv = Math.round(rough * 255);
          roughData[idx] = rv;
          roughData[idx + 1] = rv;
          roughData[idx + 2] = rv;
          roughData[idx + 3] = 255;

          // Crevice ambient occlusion from local average height contrast
          const avg = (tl + tc + tr + ml + mr + bl + bc + br) / 8;
          const ao = Math.max(0.42, Math.min(1, 0.85 + (h - avg) * 1.4));
          const av = Math.round(ao * 255);
          aoData[idx] = av;
          aoData[idx + 1] = av;
          aoData[idx + 2] = av;
          aoData[idx + 3] = 255;
        }
      }

      const updateMap = (tex: THREE.DataTexture, data: Uint8Array) => {
        tex.image = { data, width: size, height: size };
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        tex.needsUpdate = true;
      };

      updateMap(normalMap, normData);
      updateMap(displacementMap, dispData);
      updateMap(roughnessMap, roughData);
      updateMap(aoMap, aoData);

      resolve();
    };
    img.onerror = () => resolve();
    img.src = url;
  });

  const dispose = () => {
    disposed = true;
    map.dispose();
    normalMap.dispose();
    displacementMap.dispose();
    roughnessMap.dispose();
    aoMap.dispose();
  };

  return { map, normalMap, displacementMap, roughnessMap, aoMap, ready, dispose };
}

/**
 * Deterministic 2D value-noise helper for procedural terrain & obstacle displacement.
 */
export function fbm2D(x: number, y: number, octaves = 4): number {
  const hash = (ix: number, iy: number) => {
    const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < octaves; o++) {
    const sx = x * freq;
    const sy = y * freq;
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const fx = sx - ix;
    const fy = sy - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    value += amp * ((a + (b - a) * ux) + (c - a) * uy + (a - b - c + d) * ux * uy);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

/**
 * Applies procedural fBM vertex displacement to any PlaneGeometry or BoxGeometry
 * and recomputes smooth vertex normals.
 */
export function displaceTerrainGeometry(
  geo: THREE.PlaneGeometry,
  amplitude: number,
  frequency = 0.25,
  octaves = 4,
): THREE.PlaneGeometry {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const h = (fbm2D(x * frequency, y * frequency, octaves) - 0.5) * 2 * amplitude;
    pos.setZ(i, pos.getZ(i) + h);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a crisp radial contact shadow texture for grounding 3D actors.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildLinearMapsFromCanvas(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  anisotropy: number,
  normalStrength: number,
  roughBase: number,
  roughRange: number,
): PhotoscannedPBRSet {
  const size = canvas.width;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;
  map.needsUpdate = true;

  const ctx = canvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, size, size).data;
  const heights = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const k = i * 4;
    heights[i] = (0.299 * src[k] + 0.587 * src[k + 1] + 0.114 * src[k + 2]) / 255;
  }

  const normData = new Uint8Array(size * size * 4);
  const dispData = new Uint8Array(size * size * 4);
  const roughData = new Uint8Array(size * size * 4);
  const aoData = new Uint8Array(size * size * 4);

  const sampleH = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const idx = i * 4;
      const h = heights[i];
      const tl = sampleH(x - 1, y - 1);
      const tc = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const ml = sampleH(x - 1, y);
      const mr = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const bc = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * normalStrength;
      const dy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * normalStrength;
      const invLen = 1 / Math.hypot(dx, dy, 1.0);
      normData[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normData[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normData[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      normData[idx + 3] = 255;

      const dv = Math.round(h * 255);
      dispData[idx] = dv;
      dispData[idx + 1] = dv;
      dispData[idx + 2] = dv;
      dispData[idx + 3] = 255;

      const rv = Math.round(Math.max(0.1, Math.min(0.98, roughBase + (1 - h) * roughRange)) * 255);
      roughData[idx] = rv;
      roughData[idx + 1] = rv;
      roughData[idx + 2] = rv;
      roughData[idx + 3] = 255;

      const avg = (tl + tc + tr + ml + mr + bl + bc + br) / 8;
      const av = Math.round(Math.max(0.45, Math.min(1, 0.88 + (h - avg) * 1.4)) * 255);
      aoData[idx] = av;
      aoData[idx + 1] = av;
      aoData[idx + 2] = av;
      aoData[idx + 3] = 255;
    }
  }

  const makeTex = (data: Uint8Array) => {
    const tex = new THREE.DataTexture(data, size, size);
    tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = anisotropy;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  const normalMap = makeTex(normData);
  const displacementMap = makeTex(dispData);
  const roughnessMap = makeTex(roughData);
  const aoMap = makeTex(aoData);

  return {
    map,
    normalMap,
    displacementMap,
    roughnessMap,
    aoMap,
    ready: Promise.resolve(),
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      displacementMap.dispose();
      roughnessMap.dispose();
      aoMap.dispose();
    },
  };
}

/**
 * Generates a realistic weathered terracotta brick wall PBR set matching the template.
 */
export function createBrickPBR(options: {
  repeatX?: number;
  repeatY?: number;
  anisotropy?: number;
  tone?: 'warm' | 'dark';
} = {}): PhotoscannedPBRSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Mortar bed
  ctx.fillStyle = options.tone === 'dark' ? '#635952' : '#9c8c7c';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 3;

  const baseR = options.tone === 'dark' ? 128 : 162;
  const baseG = options.tone === 'dark' ? 68 : 96;
  const baseB = options.tone === 'dark' ? 50 : 72;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 0 ? 0 : colW * 0.5;
    for (let c = -1; c <= cols; c++) {
      const seed = Math.sin(r * 19.3 + c * 47.7) * 43758.5453;
      const v = (seed - Math.floor(seed)) - 0.5;
      const cr = Math.max(40, Math.min(220, Math.round(baseR + v * 38)));
      const cg = Math.max(30, Math.min(180, Math.round(baseG + v * 28)));
      const cb = Math.max(25, Math.min(160, Math.round(baseB + v * 22)));
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      const bx = c * colW + offset + mortar * 0.5;
      const by = r * rowH + mortar * 0.5;
      ctx.fillRect(bx, by, colW - mortar, rowH - mortar);
    }
  }

  // Subtle surface speckle grain for realistic masonry texture
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < size * size; i++) {
    const n = (Math.sin(i * 12.9898) * 43758.5453);
    const g = ((n - Math.floor(n)) - 0.5) * 24;
    const k = i * 4;
    d[k] = Math.max(0, Math.min(255, d[k] + g));
    d[k + 1] = Math.max(0, Math.min(255, d[k + 1] + g));
    d[k + 2] = Math.max(0, Math.min(255, d[k + 2] + g));
  }
  ctx.putImageData(img, 0, 0);

  return buildLinearMapsFromCanvas(
    canvas,
    options.repeatX ?? 2,
    options.repeatY ?? 2,
    options.anisotropy ?? 4,
    3.6,
    0.76,
    0.2,
  );
}

/**
 * Generates a realistic pale gray crushed-gravel stone road/ground PBR set.
 */
export function createGravelPBR(options: {
  repeatX?: number;
  repeatY?: number;
  anisotropy?: number;
} = {}): PhotoscannedPBRSet {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#a8a59e';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4200; i++) {
    const s1 = Math.sin(i * 17.31) * 43758.5453;
    const s2 = Math.sin(i * 43.17) * 43758.5453;
    const s3 = Math.sin(i * 91.73) * 43758.5453;
    const x = (s1 - Math.floor(s1)) * size;
    const y = (s2 - Math.floor(s2)) * size;
    const r = 1.2 + (s3 - Math.floor(s3)) * 3.1;
    const shade = 115 + Math.floor((s3 - Math.floor(s3)) * 88);
    ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 5})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return buildLinearMapsFromCanvas(
    canvas,
    options.repeatX ?? 3,
    options.repeatY ?? 12,
    options.anisotropy ?? 4,
    3.2,
    0.84,
    0.14,
  );
}
