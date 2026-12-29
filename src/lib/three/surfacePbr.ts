import * as THREE from 'three';

/** Tileable PBR maps (normal + roughness) generated from a height function. */
export function createSurfacePbr(kind: 'brushed' | 'knurl' | 'weave' | 'flakes', repeat = 1) {
  const n = 256;
  const h = new Float32Array(n * n);
  const rows = Array.from({ length: n }, () => Math.random());
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.random();
      h[y * n + x] =
        kind === 'brushed'
          ? rows[y] * 0.8 + r * 0.2
          : kind === 'knurl'
            ? Math.abs(Math.sin(((x + y) * Math.PI) / 16)) * Math.abs(Math.sin(((x - y) * Math.PI) / 16))
            : kind === 'weave'
              ? ((x >> 3) + (y >> 3)) % 2
                ? Math.sin(((x % 8) / 8) * Math.PI)
                : Math.sin(((y % 8) / 8) * Math.PI)
              : r;
    }
  }
  const strength = kind === 'flakes' ? 0.5 : kind === 'brushed' ? 0.7 : 1.6;
  const normal = new Uint8Array(n * n * 4);
  const rough = new Uint8Array(n * n * 4);
  const at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      const v = new THREE.Vector3(
        (at(x - 1, y) - at(x + 1, y)) * strength,
        (at(x, y - 1) - at(x, y + 1)) * strength,
        1,
      ).normalize();
      normal.set([(v.x * 0.5 + 0.5) * 255, (v.y * 0.5 + 0.5) * 255, (v.z * 0.5 + 0.5) * 255, 255], i);
      const g = 170 + h[y * n + x] * 85;
      rough.set([g, g, g, 255], i);
    }
  }
  const make = (data: Uint8Array) => {
    const t = new THREE.DataTexture(data, n, n);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    return t;
  };
  const normalMap = make(normal);
  const roughnessMap = make(rough);
  return {
    normalMap,
    roughnessMap,
    dispose: () => {
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}
