import * as THREE from 'three';

export interface HumanExplorerState {
  running: boolean;
  speed: number;
  airborne: boolean;
  sliding: boolean;
  laneTilt?: number;
  jumpVy?: number;
  landingSquash?: number;
}

export interface HumanExplorerRig {
  root: THREE.Group;
  materials: THREE.Material[];
  animate: (dt: number, elapsed: number, state: HumanExplorerState) => void;
  dispose: () => void;
}

/**
 * Builds an anatomically sculpted, articulated 3D human explorer with ~28 parts:
 * contoured LatheGeometry head/torso/limbs, ears, nose, brows, eyes, hair,
 * wide-brim leather hat, expedition shirt with pockets & brass buttons,
 * utility belt, cross-body strap, leather backpack with rolled bedroll, and
 * pivoted shoulder/elbow/hip/knee/boot joints driven by athletic sprint kinematics.
 */
export function buildHumanExplorer(
  setupMaterial?: (mat: THREE.Material) => void,
): HumanExplorerRig {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    if (setupMaterial) setupMaterial(m);
    materials.push(m);
    return m;
  };

  // Realistic PBR material palette
  const skinMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xe6b896,
      roughness: 0.62,
      metalness: 0.02,
    }),
  );
  const shirtMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xd9cbb1,
      roughness: 0.88,
      metalness: 0.0,
    }),
  );
  const pantsMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b483d,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );
  const leatherMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x6b3f22,
      roughness: 0.68,
      metalness: 0.06,
    }),
  );
  const darkLeatherMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x3f2414,
      roughness: 0.62,
      metalness: 0.08,
    }),
  );
  const hatMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c3a21,
      roughness: 0.78,
      metalness: 0.02,
    }),
  );
  const bedrollMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b4530,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );
  const brassMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xd4a24a,
      roughness: 0.28,
      metalness: 0.88,
    }),
  );
  const hairMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x261a12,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );
  const scleraMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0xf4f4f5,
      roughness: 0.2,
    }),
  );
  const irisMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.14,
      metalness: 0.15,
    }),
  );
  const soleMat = regMat(
    new THREE.MeshStandardMaterial({
      color: 0x1f2023,
      roughness: 0.94,
    }),
  );

  // Root hip pivot sits precisely at anatomical hip height (feet touch y = 0)
  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  // Pelvis / Shorts waist block sculpted via rounded cylinder
  const pelvisGeo = regGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, -0.09),
        new THREE.Vector2(0.145, -0.075),
        new THREE.Vector2(0.17, 0.0),
        new THREE.Vector2(0.165, 0.085),
        new THREE.Vector2(0.152, 0.11),
        new THREE.Vector2(0.0, 0.11),
      ],
      18,
    ),
  );
  const pelvis = new THREE.Mesh(pelvisGeo, pantsMat);
  pelvis.scale.set(1.12, 1.0, 0.78);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  hips.add(pelvis);

  // Leather utility belt & brass buckle
  const belt = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.175, 0.172, 0.055, 20)), darkLeatherMat);
  belt.scale.set(1.11, 1.0, 0.78);
  belt.position.y = 0.085;
  hips.add(belt);
  const buckle = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.068, 0.05, 0.025)), brassMat);
  buckle.position.set(0, 0.085, -0.14);
  hips.add(buckle);

  // Torso group pivoted at lower spine
  const torso = new THREE.Group();
  torso.position.y = 0.09;
  hips.add(torso);

  // Anatomically contoured chest/ribcage tapering into athletic waist
  const chestGeo = regGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.15, 0.0),
        new THREE.Vector2(0.162, 0.12),
        new THREE.Vector2(0.188, 0.28),
        new THREE.Vector2(0.215, 0.42),
        new THREE.Vector2(0.202, 0.48),
        new THREE.Vector2(0.11, 0.52),
        new THREE.Vector2(0.0, 0.52),
      ],
      20,
    ),
  );
  const chest = new THREE.Mesh(chestGeo, shirtMat);
  chest.scale.set(1.16, 1.0, 0.72);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);

  // Collar + chest pockets + brass buttons (facing forward along -Z into the temple)
  const collar = new THREE.Mesh(regGeo(new THREE.TorusGeometry(0.092, 0.024, 8, 18)), shirtMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.51, 0);
  torso.add(collar);

  for (const side of [-1, 1]) {
    const pocket = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.095, 0.09, 0.022)), shirtMat);
    pocket.position.set(side * 0.1, 0.34, -0.14);
    torso.add(pocket);
    const flap = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.1, 0.028, 0.028)), leatherMat);
    flap.position.set(side * 0.1, 0.382, -0.145);
    torso.add(flap);
  }
  for (let b = 0; b < 3; b++) {
    const btn = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.012, 8, 8)), brassMat);
    btn.position.set(0, 0.2 + b * 0.11, -0.15);
    torso.add(btn);
  }

  // Cross-body leather satchel strap
  const strap = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.048, 0.52, 0.31)), leatherMat);
  strap.position.set(0.02, 0.29, 0);
  strap.rotation.z = 0.62;
  torso.add(strap);

  // Expedition leather backpack mounted on back (+Z faces camera)
  const packGroup = new THREE.Group();
  packGroup.position.set(0, 0.28, 0.195);
  torso.add(packGroup);

  const packBody = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.32, 0.38, 0.18)), leatherMat);
  packBody.castShadow = true;
  packBody.receiveShadow = true;
  packGroup.add(packBody);

  const packFlap = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.335, 0.14, 0.2)), darkLeatherMat);
  packFlap.position.set(0, 0.135, 0.01);
  packFlap.castShadow = true;
  packGroup.add(packFlap);

  const packClasp = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.045, 0.055, 0.02)), brassMat);
  packClasp.position.set(0, 0.06, 0.112);
  packGroup.add(packClasp);

  for (const side of [-1, 1]) {
    const pouch = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.065, 0.18, 0.12)), darkLeatherMat);
    pouch.position.set(side * 0.185, -0.05, 0.0);
    pouch.castShadow = true;
    packGroup.add(pouch);
  }

  // Rolled canvas bedroll strapped across top of pack
  const bedroll = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.068, 0.068, 0.38, 16)), bedrollMat);
  bedroll.rotation.z = Math.PI / 2;
  bedroll.position.set(0, 0.245, 0.0);
  bedroll.castShadow = true;
  packGroup.add(bedroll);

  // Neck + Sculpted Head Group (faces -Z)
  const neck = new THREE.Group();
  neck.position.set(0, 0.52, 0);
  torso.add(neck);

  const neckMesh = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.062, 0.072, 0.11, 14)), skinMat);
  neckMesh.position.y = 0.045;
  neckMesh.castShadow = true;
  neck.add(neckMesh);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.19, 0);
  neck.add(headGroup);

  // Anatomically tapered cranium & jaw profile
  const headGeo = regGeo(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.0, -0.13),
        new THREE.Vector2(0.072, -0.118),
        new THREE.Vector2(0.105, -0.06),
        new THREE.Vector2(0.116, 0.02),
        new THREE.Vector2(0.118, 0.08),
        new THREE.Vector2(0.095, 0.132),
        new THREE.Vector2(0.05, 0.155),
        new THREE.Vector2(0.0, 0.16),
      ],
      20,
    ),
  );
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.scale.set(0.95, 1.0, 1.08);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // Ears, nose, brows, eyes
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.028, 10, 10)), skinMat);
    ear.scale.set(0.55, 1.15, 0.8);
    ear.position.set(side * 0.11, 0.005, 0.01);
    headGroup.add(ear);

    const sclera = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.02, 10, 10)), scleraMat);
    sclera.position.set(side * 0.042, 0.022, -0.108);
    headGroup.add(sclera);

    const iris = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.011, 8, 8)), irisMat);
    iris.position.set(side * 0.042, 0.022, -0.123);
    headGroup.add(iris);

    const brow = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.042, 0.012, 0.016)), hairMat);
    brow.position.set(side * 0.042, 0.05, -0.116);
    brow.rotation.z = side * -0.12;
    headGroup.add(brow);
  }

  const nose = new THREE.Mesh(regGeo(new THREE.ConeGeometry(0.018, 0.052, 8)), skinMat);
  nose.rotation.x = -Math.PI * 0.62;
  nose.position.set(0, -0.006, -0.128);
  headGroup.add(nose);

  // Dark sculpted hair covering nape & back of head
  const hairBack = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.118, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.64)), hairMat);
  hairBack.position.set(0, 0.025, 0.022);
  hairBack.scale.set(0.98, 0.96, 1.06);
  headGroup.add(hairBack);

  // Iconic wide-brim weathered leather explorer fedora hat
  const hatBrim = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.245, 0.265, 0.018, 28)), hatMat);
  hatBrim.position.set(0, 0.095, -0.005);
  hatBrim.scale.set(0.94, 1.0, 1.12);
  hatBrim.castShadow = true;
  headGroup.add(hatBrim);

  const hatBand = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.124, 0.126, 0.032, 22)), darkLeatherMat);
  hatBand.position.set(0, 0.118, 0);
  hatBand.scale.set(0.95, 1.0, 1.08);
  headGroup.add(hatBand);

  const hatCrown = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.098, 0.124, 0.115, 22)), hatMat);
  hatCrown.position.set(0, 0.17, 0);
  hatCrown.scale.set(0.95, 1.0, 1.08);
  hatCrown.castShadow = true;
  headGroup.add(hatCrown);

  // Articulated Arms (shoulder -> upperArm -> elbow -> forearm -> hand)
  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.26, 0.445, 0);
    torso.add(shoulder);

    // Rolled shirt sleeve cap + upper arm
    const sleeve = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.068, 0.06, 0.16, 14)), shirtMat);
    sleeve.position.y = -0.06;
    sleeve.castShadow = true;
    shoulder.add(sleeve);

    const upperArm = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.046, 0.18, 6, 12)), skinMat);
    upperArm.position.y = -0.175;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.295;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.038, 0.19, 6, 12)), skinMat);
    forearm.position.y = -0.13;
    forearm.castShadow = true;
    elbow.add(forearm);

    const hand = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.056, 0.072, 0.038)), skinMat);
    hand.position.y = -0.265;
    hand.castShadow = true;
    elbow.add(hand);

    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Articulated Legs (hip -> thigh -> knee -> calf -> hiking boot with lug sole)
  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, -0.02, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.074, 0.31, 6, 14)), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.43;
    hip.add(knee);

    const calf = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.06, 0.3, 6, 14)), pantsMat);
    calf.position.y = -0.2;
    calf.castShadow = true;
    calf.receiveShadow = true;
    knee.add(calf);

    // Sculpted leather hiking boot facing -Z
    const bootUpper = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.112, 0.1, 0.195)), darkLeatherMat);
    bootUpper.position.set(0, -0.415, -0.032);
    bootUpper.castShadow = true;
    knee.add(bootUpper);

    const bootToe = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.056, 12, 10)), darkLeatherMat);
    bootToe.scale.set(1.0, 0.72, 1.15);
    bootToe.position.set(0, -0.428, -0.12);
    knee.add(bootToe);

    const bootSole = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.12, 0.032, 0.23)), soleMat);
    bootSole.position.set(0, -0.468, -0.038);
    knee.add(bootSole);

    return { hip, knee };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  let slideBlend = 0;
  let airBlend = 0;
  let runPhase = 0;
  let smoothSquash = 0;
  let smoothTilt = 0;

  const animate = (dt: number, elapsed: number, state: HumanExplorerState) => {
    const targetSlide = state.sliding ? 1 : 0;
    const targetAir = state.airborne ? 1 : 0;
    slideBlend = THREE.MathUtils.damp(slideBlend, targetSlide, 16, dt);
    airBlend = THREE.MathUtils.damp(airBlend, targetAir, 12, dt);
    smoothSquash = THREE.MathUtils.damp(smoothSquash, state.landingSquash ?? 0, 18, dt);
    smoothTilt = THREE.MathUtils.damp(smoothTilt, state.laneTilt ?? 0, 12, dt);

    const pace = state.running ? 9.5 + state.speed * 0.24 : 2.1;
    runPhase += dt * pace;

    if (!state.running) {
      // Natural athletic breathing idle stance
      const breathe = Math.sin(elapsed * 2.4);
      hips.position.y = 0.94 + breathe * 0.012;
      torso.rotation.set(0.04 + breathe * 0.015, 0, 0);
      headGroup.rotation.set(-0.02, Math.sin(elapsed * 0.9) * 0.14, 0);
      legL.hip.rotation.x = 0.03;
      legL.knee.rotation.x = -0.05;
      legR.hip.rotation.x = -0.03;
      legR.knee.rotation.x = -0.05;
      armL.shoulder.rotation.set(0.06, 0, 0.12);
      armL.elbow.rotation.x = 0.26;
      armR.shoulder.rotation.set(-0.06, 0, -0.12);
      armR.elbow.rotation.x = 0.26;
      return;
    }

    // Counter-phase sprint gait angles
    const s = Math.sin(runPhase);
    const s2 = Math.cos(runPhase);
    const bob = Math.abs(Math.sin(runPhase)) * 0.095 * (1 - airBlend) * (1 - slideBlend);

    // Leg swing (positive rotation lifts thigh forward toward -Z)
    const runHipL = s * 0.85;
    const runHipR = -s * 0.85;
    const runKneeL = -Math.max(0.08, s2 * 0.92 + 0.35);
    const runKneeR = -Math.max(0.08, -s2 * 0.92 + 0.35);

    // Arm swing opposite legs with athletic bent elbows
    const runShL = -s * 0.78;
    const runShR = s * 0.78;
    const runElbL = 1.05 + Math.max(0, -s) * 0.5;
    const runElbR = 1.05 + Math.max(0, s) * 0.5;

    // Blend smoothly with velocity-driven airborne jump tuck and low baseball slide
    const vyNorm = THREE.MathUtils.clamp((state.jumpVy ?? 0) / 11, -1, 1);
    const airHipL = THREE.MathUtils.lerp(0.72, 0.32, Math.max(0, -vyNorm));
    const airHipR = THREE.MathUtils.lerp(-0.42, 0.18, Math.max(0, -vyNorm));
    const airKneeL = -1.05 + Math.max(0, -vyNorm) * 0.35;
    const airKneeR = -0.52 - Math.max(0, vyNorm) * 0.25;

    const slideHipL = 1.38;
    const slideHipR = 0.55;
    const slideKneeL = -0.18;
    const slideKneeR = -1.15;

    let hipL = THREE.MathUtils.lerp(runHipL, airHipL, airBlend);
    let hipR = THREE.MathUtils.lerp(runHipR, airHipR, airBlend);
    let kneeL = THREE.MathUtils.lerp(runKneeL, airKneeL, airBlend);
    let kneeR = THREE.MathUtils.lerp(runKneeR, airKneeR, airBlend);

    hipL = THREE.MathUtils.lerp(hipL, slideHipL, slideBlend);
    hipR = THREE.MathUtils.lerp(hipR, slideHipR, slideBlend);
    kneeL = THREE.MathUtils.lerp(kneeL, slideKneeL, slideBlend);
    kneeR = THREE.MathUtils.lerp(kneeR, slideKneeR, slideBlend);

    const sq = smoothSquash * (1 - airBlend) * (1 - slideBlend);
    legL.hip.rotation.x = hipL + sq * 0.24;
    legR.hip.rotation.x = hipR + sq * 0.24;
    legL.knee.rotation.x = kneeL - sq * 0.42;
    legR.knee.rotation.x = kneeR - sq * 0.42;

    const shL = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runShL, 0.45 + vyNorm * 0.32, airBlend), -0.45, slideBlend);
    const shR = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runShR, -0.45 + vyNorm * 0.36, airBlend), -0.95, slideBlend);
    const flare = 0.14 + Math.abs(smoothTilt) * 0.18 + airBlend * 0.16;
    armL.shoulder.rotation.set(shL, 0, flare);
    armR.shoulder.rotation.set(shR, 0, -flare);
    armL.elbow.rotation.x = THREE.MathUtils.lerp(runElbL, 0.9, slideBlend);
    armR.elbow.rotation.x = THREE.MathUtils.lerp(runElbR, 0.7, slideBlend);

    // Forward sprint lean, counter-twist shoulders, landing squash, and low slide drop
    const leanForward = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(-0.24 - sq * 0.14, -0.16 - vyNorm * 0.1, airBlend),
      0.92,
      slideBlend,
    );
    torso.rotation.x = leanForward;
    torso.rotation.y = -s * 0.16 * (1 - slideBlend);
    torso.rotation.z = smoothTilt * -0.18;

    hips.position.y = THREE.MathUtils.lerp(0.94 + bob - sq * 0.12, 0.34, slideBlend);
    hips.rotation.z = smoothTilt * -0.12;
    headGroup.rotation.x = THREE.MathUtils.lerp(0.2 + sq * 0.08, -0.75, slideBlend);
    headGroup.rotation.y = s * 0.08 * (1 - slideBlend) - smoothTilt * 0.18;
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return { root, materials, animate, dispose };
}

/**
 * Builds the armored tan-and-charcoal human character from the template image
 * (broad armored chest/pauldron plates, black undersuit, helmet, tactical rig,
 * articulated shoulder/elbow/hip/knee limbs) with idle, sprint, jump, slide,
 * and bowling-throw poses.
 */
export function buildArmoredHuman(
  setupMaterial?: (mat: THREE.Material) => void,
): HumanExplorerRig & { setBowlingThrow: (t: number) => void } {
  const root = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    if (setupMaterial) setupMaterial(m);
    materials.push(m);
    return m;
  };

  const armorMat = regMat(
    new THREE.MeshStandardMaterial({ color: 0xb69775, roughness: 0.52, metalness: 0.28 }),
  );
  const darkArmorMat = regMat(
    new THREE.MeshStandardMaterial({ color: 0x7a6550, roughness: 0.58, metalness: 0.32 }),
  );
  const suitMat = regMat(
    new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.85, metalness: 0.1 }),
  );
  const visorMat = regMat(
    new THREE.MeshStandardMaterial({ color: 0x11151b, roughness: 0.16, metalness: 0.9 }),
  );

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  root.add(hips);

  // Pelvis + tactical belt
  const pelvis = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.36, 0.2, 0.24)), suitMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const waistBelt = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.39, 0.08, 0.27)), darkArmorMat);
  waistBelt.position.y = 0.07;
  hips.add(waistBelt);

  const torso = new THREE.Group();
  torso.position.y = 0.1;
  hips.add(torso);

  // Undersuit core + broad sculpted tan chestplate & back carapace
  const core = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.38, 0.52, 0.25)), suitMat);
  core.position.y = 0.26;
  core.castShadow = true;
  torso.add(core);

  const chestPlate = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.46, 0.34, 0.3)), armorMat);
  chestPlate.position.set(0, 0.35, -0.02);
  chestPlate.castShadow = true;
  torso.add(chestPlate);

  const backPack = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.32, 0.36, 0.16)), darkArmorMat);
  backPack.position.set(0, 0.34, 0.18);
  backPack.castShadow = true;
  torso.add(backPack);

  const neckGuard = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.11, 0.16, 0.12, 12)), armorMat);
  neckGuard.position.set(0, 0.54, 0);
  torso.add(neckGuard);

  // Helmeted head (faces -Z away from camera)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.67, -0.01);
  torso.add(headGroup);

  const helmet = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.138, 18, 16)), armorMat);
  helmet.scale.set(0.92, 1.06, 1.08);
  helmet.castShadow = true;
  headGroup.add(helmet);

  const crest = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.06, 0.05, 0.22)), darkArmorMat);
  crest.position.set(0, 0.13, 0.01);
  headGroup.add(crest);

  const visor = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.2, 0.08, 0.08)), visorMat);
  visor.position.set(0, 0.01, -0.11);
  headGroup.add(visor);

  // Broad Armored Shoulders + Arms
  const makeArm = (side: number) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.28, 0.45, 0);
    torso.add(shoulder);

    const pauldron = new THREE.Mesh(regGeo(new THREE.SphereGeometry(0.105, 14, 12)), armorMat);
    pauldron.scale.set(1.05, 0.85, 1.12);
    pauldron.castShadow = true;
    shoulder.add(pauldron);

    const upperArm = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.056, 0.19, 6, 12)), suitMat);
    upperArm.position.y = -0.16;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.y = -0.29;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.052, 0.2, 6, 12)), armorMat);
    forearm.position.y = -0.13;
    forearm.castShadow = true;
    elbow.add(forearm);

    const glove = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.068, 0.082, 0.055)), suitMat);
    glove.position.y = -0.27;
    elbow.add(glove);

    return { shoulder, elbow };
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // Armored Legs (thigh plates, knee guards, shin greaves, articulated ankle + heavy boot)
  const makeLeg = (side: number) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.12, -0.04, 0);
    hips.add(hip);

    const thigh = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.082, 0.3, 6, 12)), suitMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    hip.add(thigh);

    const thighPlate = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.12, 0.2, 0.16)), armorMat);
    thighPlate.position.set(side * 0.02, -0.18, 0.0);
    hip.add(thighPlate);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const kneeGuard = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.11, 0.1, 0.14)), darkArmorMat);
    kneeGuard.position.set(0, 0.0, -0.04);
    knee.add(kneeGuard);

    const shin = new THREE.Mesh(regGeo(new THREE.CapsuleGeometry(0.068, 0.28, 6, 12)), armorMat);
    shin.position.y = -0.19;
    shin.castShadow = true;
    knee.add(shin);

    // Articulated ankle pivot for realistic heel-strike & toe-off flexion
    const ankle = new THREE.Group();
    ankle.position.y = -0.39;
    knee.add(ankle);

    const boot = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.13, 0.11, 0.24)), darkArmorMat);
    boot.position.set(0, -0.03, -0.045);
    boot.castShadow = true;
    ankle.add(boot);

    return { hip, knee, ankle };
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  let slideBlend = 0;
  let airBlend = 0;
  let runPhase = 0;
  let smoothSquash = 0;
  let smoothTilt = 0;

  const animate = (dt: number, elapsed: number, state: HumanExplorerState) => {
    slideBlend = THREE.MathUtils.damp(slideBlend, state.sliding ? 1 : 0, 16, dt);
    airBlend = THREE.MathUtils.damp(airBlend, state.airborne ? 1 : 0, 12, dt);
    smoothSquash = THREE.MathUtils.damp(smoothSquash, state.landingSquash ?? 0, 18, dt);
    smoothTilt = THREE.MathUtils.damp(smoothTilt, state.laneTilt ?? 0, 12, dt);

    const strideFreq = state.running ? 8.8 + state.speed * 0.22 : 2.8;
    runPhase += dt * strideFreq;

    if (!state.running) {
      // Lively athletic ready stance: subtle weight shift, knee bounce, shoulder roll, head scan
      const breathe = Math.sin(elapsed * 2.5);
      const shift = Math.sin(elapsed * 1.25);
      const look = Math.sin(elapsed * 0.72);
      const pulse = Math.abs(Math.sin(elapsed * 2.5));

      hips.position.x = shift * 0.035;
      hips.position.y = 0.91 - pulse * 0.025 + breathe * 0.014;
      hips.rotation.set(0.02, shift * 0.08, -shift * 0.03);

      torso.rotation.set(-0.1 + breathe * 0.025, -shift * 0.1 + look * 0.08, shift * 0.02);
      headGroup.rotation.set(0.08 - breathe * 0.02, look * 0.26, -look * 0.04);

      legL.hip.rotation.set(0.14 + shift * 0.06, 0, 0.02);
      legL.knee.rotation.x = -0.22 - Math.max(0, shift) * 0.08;
      legL.ankle.rotation.x = 0.08 + Math.max(0, shift) * 0.05;

      legR.hip.rotation.set(-0.08 - shift * 0.06, 0, -0.02);
      legR.knee.rotation.x = -0.18 - Math.max(0, -shift) * 0.08;
      legR.ankle.rotation.x = 0.08 + Math.max(0, -shift) * 0.05;

      armL.shoulder.rotation.set(0.18 + breathe * 0.05, 0, 0.18);
      armL.elbow.rotation.x = 0.52 + breathe * 0.08;
      armR.shoulder.rotation.set(-0.06 - breathe * 0.05, 0, -0.18);
      armR.elbow.rotation.x = 0.58 - breathe * 0.08;
      return;
    }

    // Athletic double-frequency biomechanical sprint gait
    const s = Math.sin(runPhase);
    const c = Math.cos(runPhase);
    const doubleBounce = Math.abs(Math.sin(runPhase));
    const speedFactor = THREE.MathUtils.clamp(state.speed / 24, 0.85, 1.32);

    // Legs: crisp high-knee drive forward (+rx) & strong push-off extension back (-rx)
    const runHipL = (s * 0.96 + 0.08) * speedFactor;
    const runHipR = (-s * 0.96 + 0.08) * speedFactor;
    const runKneeL = -Math.max(0.08, c * 1.05 + 0.42);
    const runKneeR = -Math.max(0.08, -c * 1.05 + 0.42);
    // Ankle flexes up on swing forward, pushes toes downward on stride rear push-off
    const runAnkleL = s > 0 ? 0.24 * s : -0.34 * Math.abs(s);
    const runAnkleR = -s > 0 ? 0.24 * -s : -0.34 * Math.abs(-s);

    // Arms: powerful opposite pump with crisp 90-degree bent elbows
    const runShL = -s * 0.92 * speedFactor;
    const runShR = s * 0.92 * speedFactor;
    const runElbL = 1.28 + Math.max(0, -s) * 0.45;
    const runElbR = 1.28 + Math.max(0, s) * 0.45;

    // Jump arc dynamics driven by vertical velocity (explosive rise -> tucked apex -> bracing drop)
    const vyNorm = THREE.MathUtils.clamp((state.jumpVy ?? 0) / 11, -1, 1);
    const airHipL = THREE.MathUtils.lerp(0.88, 0.35, Math.max(0, -vyNorm));
    const airHipR = THREE.MathUtils.lerp(-0.48, 0.22, Math.max(0, -vyNorm));
    const airKneeL = -1.18 + Math.max(0, -vyNorm) * 0.42;
    const airKneeR = -0.58 - Math.max(0, vyNorm) * 0.32;
    const airAnkleL = -0.25;
    const airAnkleR = -0.35;

    // Low athletic baseball slide
    const slideHipL = 1.42;
    const slideHipR = 0.56;
    const slideKneeL = -0.14;
    const slideKneeR = -1.25;
    const slideAnkleL = -0.22;
    const slideAnkleR = -0.4;

    let hipL = THREE.MathUtils.lerp(runHipL, airHipL, airBlend);
    let hipR = THREE.MathUtils.lerp(runHipR, airHipR, airBlend);
    let kneeL = THREE.MathUtils.lerp(runKneeL, airKneeL, airBlend);
    let kneeR = THREE.MathUtils.lerp(runKneeR, airKneeR, airBlend);
    let ankleL = THREE.MathUtils.lerp(runAnkleL, airAnkleL, airBlend);
    let ankleR = THREE.MathUtils.lerp(runAnkleR, airAnkleR, airBlend);

    hipL = THREE.MathUtils.lerp(hipL, slideHipL, slideBlend);
    hipR = THREE.MathUtils.lerp(hipR, slideHipR, slideBlend);
    kneeL = THREE.MathUtils.lerp(kneeL, slideKneeL, slideBlend);
    kneeR = THREE.MathUtils.lerp(kneeR, slideKneeR, slideBlend);
    ankleL = THREE.MathUtils.lerp(ankleL, slideAnkleL, slideBlend);
    ankleR = THREE.MathUtils.lerp(ankleR, slideAnkleR, slideBlend);

    // Add landing impact knee compression squash
    const sq = smoothSquash * (1 - airBlend) * (1 - slideBlend);
    kneeL -= sq * 0.48;
    kneeR -= sq * 0.48;
    hipL += sq * 0.28;
    hipR += sq * 0.28;

    legL.hip.rotation.set(hipL, 0, smoothTilt * 0.14);
    legR.hip.rotation.set(hipR, 0, smoothTilt * 0.14);
    legL.knee.rotation.x = kneeL;
    legR.knee.rotation.x = kneeR;
    legL.ankle.rotation.x = ankleL;
    legR.ankle.rotation.x = ankleR;

    const airShL = 0.65 + vyNorm * 0.42;
    const airShR = -0.35 + vyNorm * 0.48;
    const shL = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runShL, airShL, airBlend), -0.48, slideBlend);
    const shR = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runShR, airShR, airBlend), -0.98, slideBlend);
    const flare = 0.18 + Math.abs(smoothTilt) * 0.22 + airBlend * 0.24;
    armL.shoulder.rotation.set(shL, 0, flare);
    armR.shoulder.rotation.set(shR, 0, -flare);
    armL.elbow.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runElbL, 0.88, airBlend), 0.72, slideBlend);
    armR.elbow.rotation.x = THREE.MathUtils.lerp(THREE.MathUtils.lerp(runElbR, 0.94, airBlend), 0.62, slideBlend);

    // Natural hip vertical arc + landing compression + counter-rotating pelvis/torso
    const strideBob = doubleBounce * 0.115 * (1 - airBlend) * (1 - slideBlend);
    const lateralSway = s * 0.032 * (1 - airBlend) * (1 - slideBlend);

    hips.position.x = lateralSway;
    hips.position.y = THREE.MathUtils.lerp(0.92 + strideBob - sq * 0.14, 0.34, slideBlend);
    hips.rotation.set(
      THREE.MathUtils.lerp(-0.08 * airBlend, 0.0, slideBlend),
      s * 0.15 * (1 - airBlend) * (1 - slideBlend),
      smoothTilt * -0.18 - s * 0.045 * (1 - airBlend) * (1 - slideBlend),
    );

    // Forward sprint pitch (-rx), counter-twisting shoulders (+y opposing pelvis), dynamic banking
    const leanForward = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(-0.3 - sq * 0.16, -0.18 - vyNorm * 0.12, airBlend),
      0.94,
      slideBlend,
    );
    torso.rotation.set(
      leanForward,
      -s * 0.2 * (1 - slideBlend),
      smoothTilt * -0.2 + s * 0.04 * (1 - slideBlend),
    );

    // Stabilized head looking down the corridor & anticipating lane turns
    headGroup.rotation.set(
      THREE.MathUtils.lerp(0.24 + sq * 0.1, -0.78, slideBlend),
      s * 0.08 * (1 - slideBlend) - smoothTilt * 0.22,
      smoothTilt * 0.1,
    );
  };

  // Athletic bowling follow-through pose (0 = coiled backswing, 1 = released arm raised forward)
  const setBowlingThrow = (t: number) => {
    const p = Math.max(0, Math.min(1, t));
    hips.position.y = THREE.MathUtils.lerp(0.92, 0.84, Math.sin(p * Math.PI));
    torso.rotation.set(THREE.MathUtils.lerp(-0.18, -0.34, p), THREE.MathUtils.lerp(-0.18, 0.22, p), 0);
    legL.hip.rotation.x = THREE.MathUtils.lerp(0.28, 0.56, p);
    legL.knee.rotation.x = THREE.MathUtils.lerp(-0.32, -0.58, p);
    legL.ankle.rotation.x = THREE.MathUtils.lerp(0.05, 0.18, p);
    legR.hip.rotation.x = THREE.MathUtils.lerp(-0.32, -0.58, p);
    legR.knee.rotation.x = -0.22;
    legR.ankle.rotation.x = -0.18;
    armR.shoulder.rotation.set(THREE.MathUtils.lerp(-0.85, 2.05, p), 0, -0.14);
    armR.elbow.rotation.x = THREE.MathUtils.lerp(0.18, 0.24, p);
    armL.shoulder.rotation.set(THREE.MathUtils.lerp(0.35, -0.55, p), 0, 0.28);
    armL.elbow.rotation.x = 0.45;
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
  };

  return { root, materials, animate, setBowlingThrow, dispose };
}
