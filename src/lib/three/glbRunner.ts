import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildHumanExplorer, type HumanExplorerRig } from './humanExplorer';

/**
 * Skinned, motion-captured human (three.js example "Soldier", Mixamo rig).
 * The procedural explorer is shown while the model loads or if it fails.
 */
export function buildGlbRunner(setupMaterial: (mat: THREE.Material) => void): HumanExplorerRig {
  const root = new THREE.Group();
  const fallback = buildHumanExplorer(setupMaterial);
  root.add(fallback.root);
  const body = new THREE.Group();
  root.add(body);

  let mixer: THREE.AnimationMixer | null = null;
  let run: THREE.AnimationAction | null = null;
  let idle: THREE.AnimationAction | null = null;
  let disposed = false;
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('/src/assets/models/soldier.glb', (gltf) => {
    if (disposed) return;
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      geometries.push(mesh.geometry);
      for (const m of [mesh.material].flat()) {
        setupMaterial(m);
        materials.push(m);
      }
    });
    gltf.scene.scale.setScalar(1.25);
    body.add(gltf.scene);
    mixer = new THREE.AnimationMixer(gltf.scene);
    const clip = (name: string) => {
      const c = THREE.AnimationClip.findByName(gltf.animations, name);
      if (!c) return null;
      const action = mixer!.clipAction(c);
      action.play();
      action.setEffectiveWeight(0);
      return action;
    };
    run = clip('Run');
    idle = clip('Idle');
    idle?.setEffectiveWeight(1);
    root.remove(fallback.root);
  });

  return {
    root,
    materials,
    animate: (dt, elapsed, state) => {
      if (!mixer) {
        fallback.animate(dt, elapsed, state);
        return;
      }
      const w = THREE.MathUtils.damp(run?.getEffectiveWeight() ?? 0, state.running ? 1 : 0, 12, dt);
      run?.setEffectiveWeight(w);
      idle?.setEffectiveWeight(1 - w);
      // Hold a mid-stride pose while airborne or sliding.
      if (run) run.timeScale = state.airborne ? 0.25 : state.sliding ? 0.1 : Math.max(1, state.speed / 17.5);
      mixer.update(dt);

      body.rotation.x = THREE.MathUtils.damp(body.rotation.x, state.sliding ? 1.2 : state.airborne ? -0.18 : 0, 16, dt);
      body.position.y = THREE.MathUtils.damp(body.position.y, state.sliding ? 0.25 : 0, 16, dt);
      body.rotation.z = -(state.laneTilt ?? 0) * 0.22;
      const squash = state.landingSquash ?? 0;
      body.scale.set(1 + squash * 0.08, 1 - squash * 0.14, 1 + squash * 0.08);
    },
    dispose: () => {
      disposed = true;
      fallback.dispose();
      mixer?.stopAllAction();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
