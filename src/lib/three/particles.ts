import * as THREE from 'three';

/** GPU particle system: all motion is computed in the vertex shader. */
export function createParticleSystem(options: {
  count: number;
  box: THREE.Vector3;
  center: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.ColorRepresentation;
  size: number;
  sway: number;
  opacity: number;
  additive?: boolean;
}) {
  const { count, box } = options;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([Math.random() * box.x, Math.random() * box.y, Math.random() * box.z], i * 3);
    seed[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: options.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uTravel: { value: 0 },
      uBox: { value: box },
      uCenter: { value: options.center },
      uVelocity: { value: options.velocity },
      uColor: { value: new THREE.Color(options.color) },
      uSize: { value: options.size },
      uSway: { value: options.sway },
      uOpacity: { value: options.opacity },
    },
    vertexShader: `
      attribute float aSeed;
      uniform float uTime, uTravel, uSize, uSway;
      uniform vec3 uBox, uCenter, uVelocity;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec3 p = position + uVelocity * uTime * (0.6 + aSeed * 0.8);
        p.z += uTravel;
        p.x += sin(uTime * 1.7 + aSeed * 40.0) * uSway;
        p = mod(p, uBox) - uBox * 0.5 + uCenter;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * (0.6 + aSeed) * (300.0 / max(1.0, -mv.z));
      }`,
    fragmentShader: `
      uniform float uTime, uOpacity;
      uniform vec3 uColor;
      varying float vSeed;
      void main() {
        float a = uTime * (1.0 + vSeed * 2.0) + vSeed * 6.28;
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (gl_PointCoord - 0.5);
        float d = length(q * vec2(1.0, 2.0));
        if (d > 0.5) discard;
        gl_FragColor = vec4(uColor * (0.8 + vSeed * 0.4), uOpacity * smoothstep(0.5, 0.25, d));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return {
    points,
    update: (elapsed: number, travel: number) => {
      mat.uniforms.uTime.value = elapsed;
      mat.uniforms.uTravel.value = travel;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
