import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export interface ColorGradeOptions {
  exposure?: number;
  contrast?: number;
  saturation?: number;
  brightness?: number;
  shadowTint?: THREE.ColorRepresentation;
  highlightTint?: THREE.ColorRepresentation;
  splitStrength?: number;
  vignette?: number;
  grain?: number;
}

export interface PostPipeline {
  render: (time?: number) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

const ColorGradingShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uExposure: { value: 1.0 },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.12 },
    uBrightness: { value: 0.0 },
    uShadowTint: { value: new THREE.Color(0x1f3a4d) },
    uHighlightTint: { value: new THREE.Color(0xffe1b0) },
    uSplitStrength: { value: 0.14 },
    uVignette: { value: 0.28 },
    uGrain: { value: 0.014 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uExposure;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uBrightness;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSplitStrength;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float randHash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = max(vec3(0.0), texel.rgb * uExposure + uBrightness);

      // Filmic soft contrast S-curve in linear space
      col = max(vec3(0.0), (col - 0.18) * uContrast + 0.18);

      // Split-toning: cool tint in shadows, warm tint in highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.04, 0.45, lum);
      float highMask = smoothstep(0.35, 1.15, lum);
      col = mix(col, col * (uShadowTint * 1.4 + 0.35), shadowMask * uSplitStrength);
      col = mix(col, col * (uHighlightTint * 0.85 + 0.32), highMask * uSplitStrength);

      // Saturation balance
      float gradedLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = max(vec3(0.0), mix(vec3(gradedLum), col, uSaturation));

      // Subtle cinema vignette
      vec2 distUv = (vUv - 0.5) * vec2(1.15, 1.0);
      float vig = 1.0 - smoothstep(0.42, 0.96, length(distUv));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Very subtle animated film grain
      if (uGrain > 0.001) {
        float g = (randHash(vUv * 512.0 + fract(uTime * 1.7)) - 0.5) * uGrain;
        col = max(vec3(0.0), col + g);
      }

      gl_FragColor = vec4(col, texel.a);
    }
  `,
};

/**
 * Builds an EffectComposer pipeline with cinematic Split-Tone Color Grading
 * ShaderPass and ACES Filmic OutputPass.
 * On software WebGL, renders directly with zero multi-pass overhead.
 */
export function createPostPipeline(options: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  width: number;
  height: number;
  isSoftwareGl: boolean;
  colorGrade?: ColorGradeOptions;
}): PostPipeline {
  const { renderer, scene, camera, width, height, isSoftwareGl } = options;

  if (isSoftwareGl) {
    return {
      render: () => {
        renderer.render(scene, camera);
      },
      resize: () => {},
      dispose: () => {},
    };
  }

  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  composer.setSize(w, h);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const gradePass = new ShaderPass(ColorGradingShader);
  const g = options.colorGrade ?? {};
  gradePass.uniforms.uExposure.value = g.exposure ?? 1.02;
  gradePass.uniforms.uContrast.value = g.contrast ?? 1.08;
  gradePass.uniforms.uSaturation.value = g.saturation ?? 1.12;
  gradePass.uniforms.uBrightness.value = g.brightness ?? 0.0;
  gradePass.uniforms.uShadowTint.value.set(g.shadowTint ?? 0x24465a);
  gradePass.uniforms.uHighlightTint.value.set(g.highlightTint ?? 0xffe4b5);
  gradePass.uniforms.uSplitStrength.value = g.splitStrength ?? 0.16;
  gradePass.uniforms.uVignette.value = g.vignette ?? 0.26;
  gradePass.uniforms.uGrain.value = g.grain ?? 0.012;
  composer.addPass(gradePass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  return {
    render: (time = 0) => {
      gradePass.uniforms.uTime.value = time;
      composer.render();
    },
    resize: (nw: number, nh: number) => {
      const rw = Math.max(2, Math.floor(nw));
      const rh = Math.max(2, Math.floor(nh));
      composer.setSize(rw, rh);
    },
    dispose: () => {
      composer.dispose();
    },
  };
}

export interface RainSystem {
  group: THREE.Group;
  update: (dt: number, elapsed?: number) => void;
  dispose: () => void;
}

/**
 * High-speed falling 3D rain streak particle system (zero GC per frame)
 * with optional ground splash ring flashes.
 */
export function createRainSystem(options: {
  count?: number;
  width?: number;
  height?: number;
  depth?: number;
  center?: THREE.Vector3;
  speed?: number;
  streakLength?: number;
  windX?: number;
  windZ?: number;
  color?: THREE.ColorRepresentation;
  opacity?: number;
  groundY?: number;
  splashCount?: number;
}): RainSystem {
  const count = options.count ?? 420;
  const width = options.width ?? 28;
  const height = options.height ?? 18;
  const depth = options.depth ?? 40;
  const center = options.center ?? new THREE.Vector3(0, 6, -8);
  const speed = options.speed ?? 22;
  const streakLen = options.streakLength ?? 0.72;
  const windX = options.windX ?? -2.4;
  const windZ = options.windZ ?? 0.4;

  const group = new THREE.Group();

  const positions = new Float32Array(count * 2 * 3);
  const baseX = new Float32Array(count);
  const baseY = new Float32Array(count);
  const baseZ = new Float32Array(count);
  const spdMul = new Float32Array(count);

  const invLen = 1 / Math.max(0.01, Math.hypot(windX, -speed, windZ));
  const dx = windX * invLen * streakLen;
  const dy = -speed * invLen * streakLen;
  const dz = windZ * invLen * streakLen;

  for (let i = 0; i < count; i++) {
    const x = center.x + (Math.random() - 0.5) * width;
    const y = center.y + (Math.random() - 0.5) * height;
    const z = center.z + (Math.random() - 0.5) * depth;
    baseX[i] = x;
    baseY[i] = y;
    baseZ[i] = z;
    spdMul[i] = 0.8 + Math.random() * 0.45;

    const k = i * 6;
    positions[k] = x;
    positions[k + 1] = y;
    positions[k + 2] = z;
    positions[k + 3] = x + dx;
    positions[k + 4] = y + dy;
    positions[k + 5] = z + dz;
  }

  const rainGeo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  rainGeo.setAttribute('position', posAttr);

  const rainMat = new THREE.LineBasicMaterial({
    color: options.color ?? 0xcce8ff,
    transparent: true,
    opacity: options.opacity ?? 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const lines = new THREE.LineSegments(rainGeo, rainMat);
  lines.frustumCulled = false;
  group.add(lines);

  // Subtle expanding rain puddle splash ripples on the ground
  const splashCount = options.splashCount ?? 0;
  const splashMeshes: { mesh: THREE.Mesh; phase: number; speed: number; x: number; z: number }[] = [];
  let splashGeo: THREE.RingGeometry | null = null;
  let splashMat: THREE.MeshBasicMaterial | null = null;

  if (splashCount > 0 && options.groundY !== undefined) {
    splashGeo = new THREE.RingGeometry(0.06, 0.095, 14);
    splashGeo.rotateX(-Math.PI / 2);
    splashMat = new THREE.MeshBasicMaterial({
      color: options.color ?? 0xdbeafe,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    for (let i = 0; i < splashCount; i++) {
      const m = new THREE.Mesh(splashGeo, splashMat.clone());
      const x = center.x + (Math.random() - 0.5) * (width * 0.65);
      const z = center.z + (Math.random() - 0.5) * (depth * 0.65);
      m.position.set(x, options.groundY + 0.025, z);
      group.add(m);
      splashMeshes.push({ mesh: m, phase: Math.random(), speed: 1.6 + Math.random() * 1.4, x, z });
    }
  }

  const minY = center.y - height * 0.5;
  const maxY = center.y + height * 0.5;
  const minX = center.x - width * 0.5;
  const maxX = center.x + width * 0.5;
  const minZ = center.z - depth * 0.5;
  const maxZ = center.z + depth * 0.5;

  const update = (dt: number) => {
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const s = spdMul[i];
      let x = baseX[i] + windX * dt * s;
      let y = baseY[i] - speed * dt * s;
      let z = baseZ[i] + windZ * dt * s;

      if (y < minY) {
        y = maxY;
        x = center.x + (Math.random() - 0.5) * width;
        z = center.z + (Math.random() - 0.5) * depth;
      } else {
        if (x < minX) x += width;
        else if (x > maxX) x -= width;
        if (z < minZ) z += depth;
        else if (z > maxZ) z -= depth;
      }

      baseX[i] = x;
      baseY[i] = y;
      baseZ[i] = z;

      const k = i * 6;
      arr[k] = x;
      arr[k + 1] = y;
      arr[k + 2] = z;
      arr[k + 3] = x + dx * s;
      arr[k + 4] = y + dy * s;
      arr[k + 5] = z + dz * s;
    }
    posAttr.needsUpdate = true;

    for (const sp of splashMeshes) {
      sp.phase += dt * sp.speed;
      if (sp.phase >= 1) {
        sp.phase -= 1;
        sp.x = center.x + (Math.random() - 0.5) * (width * 0.55);
        sp.z = center.z + (Math.random() - 0.5) * (depth * 0.55);
        sp.mesh.position.x = sp.x;
        sp.mesh.position.z = sp.z;
      }
      const sc = 0.4 + sp.phase * 2.2;
      sp.mesh.scale.set(sc, sc, sc);
      (sp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - sp.phase) * 0.28;
    }
  };

  const dispose = () => {
    rainGeo.dispose();
    rainMat.dispose();
    if (splashGeo) splashGeo.dispose();
    if (splashMat) splashMat.dispose();
    for (const sp of splashMeshes) {
      (sp.mesh.material as THREE.Material).dispose();
    }
  };

  return { group, update, dispose };
}

/**
 * Creates a soft-edged volumetric light shaft / god-ray cone material
 * that fades smoothly along length, Fresnel grazing angle, and noise shimmer.
 */
export function createVolumetricBeamMaterial(options: {
  color?: THREE.ColorRepresentation;
  opacity?: number;
  fadePower?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(options.color ?? 0xffe4ad) },
      uOpacity: { value: options.opacity ?? 0.14 },
      uFadePower: { value: options.fadePower ?? 1.8 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uFadePower;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 V = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormalView), V)), uFadePower);
        float vertical = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.15, vUv.y);
        float shimmer = 0.85 + 0.15 * sin(vUv.y * 8.0 - uTime * 0.7 + vUv.x * 6.2831);
        float alpha = edge * vertical * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Creates a soft scrolling volumetric mist / haze layer plane using fBM shader alpha.
 */
export function createVolumetricMistMaterial(options: {
  color?: THREE.ColorRepresentation;
  opacity?: number;
  speed?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(options.color ?? 0x9ec0b5) },
      uOpacity: { value: options.opacity ?? 0.22 },
      uSpeed: { value: options.speed ?? 0.08 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uTime;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.5);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 uv = vUv * vec2(3.2, 2.2) + vec2(uTime * uSpeed, uTime * uSpeed * 0.35);
        float n = noise2(uv) * 0.6 + noise2(uv * 2.1 - vec2(uTime * 0.04, 0.0)) * 0.4;
        float edge = sin(vUv.x * 3.14159) * sin(vUv.y * 3.14159);
        edge = pow(max(0.0, edge), 0.7);
        float alpha = smoothstep(0.28, 0.82, n) * edge * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

export interface PlanarReflectorResult {
  mesh: THREE.Object3D;
  isRealReflector: boolean;
  dispose: () => void;
}

/**
 * Creates a real-time planar mirror Reflector on GPU WebGL (designed to sit
 * cleanly beneath a semi-transparent PBR floor/lane/wet surface so wood grain
 * or stone mortar blends naturally over crisp real reflections).
 * Skips the extra reflection pass on software WebGL while keeping floor layout.
 */
export function createPlanarReflector(options: {
  width: number;
  height: number;
  isSoftwareGl: boolean;
  color?: THREE.ColorRepresentation;
  textureSize?: number;
  clipBias?: number;
}): PlanarReflectorResult {
  const geo = new THREE.PlaneGeometry(options.width, options.height);
  if (options.isSoftwareGl) {
    const mat = new THREE.MeshStandardMaterial({
      color: options.color ?? 0x3b444e,
      roughness: 0.16,
      metalness: 0.65,
    });
    const fallback = new THREE.Mesh(geo, mat);
    fallback.rotation.x = -Math.PI / 2;
    return {
      mesh: fallback,
      isRealReflector: false,
      dispose: () => {
        geo.dispose();
        mat.dispose();
      },
    };
  }

  const size = options.textureSize ?? 512;
  const reflector = new Reflector(geo, {
    color: options.color ?? 0x777777,
    textureWidth: size,
    textureHeight: size,
    clipBias: options.clipBias ?? 0.004,
  });
  reflector.rotation.x = -Math.PI / 2;

  return {
    mesh: reflector,
    isRealReflector: true,
    dispose: () => {
      geo.dispose();
      reflector.dispose();
    },
  };
}
