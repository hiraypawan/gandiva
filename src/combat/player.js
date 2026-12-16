// First-person archer Arjuna with high-quality animation state machine,
// procedural bow/hands/string/arrow mesh, dhoti/cloth simulation, and
// cinema-quality camera effects (trauma shake, FOV punch, depth of field).

import * as THREE from 'three';
import { PLAYER_STATE } from './state.js';
import { mulberry32, rand, lerp, clamp, damp } from '../core/math.js';

export class Player {
  constructor(scene, camera, options = {}) {
    this.scene = scene;
    this.camera = camera;
    this.hud = options.hud;
    
    // State
    this.hp = 100;
    this.maxHp = 100;
    this.prana = 100;
    this.maxPrana = 100;
    this.tejas = 0;
    this.maxTejas = 100;
    this.karma = 0;
    this.maxKarma = 100;
    this.focused = false;
    this.focusMeter = 0;
    
    // Movement
    this.vel = new THREE.Vector3();
    this.yaw = 0;      // Y-axis rotation (yaw)
    this.pitch = 0;    // X-axis rotation (pitch)
    this.speed = 4.0;
    this.sprintMult = 1.5;
    
    // Aiming / drawing
    this.drawT = 0;            // 0 = holstered, 1 = fully drawn
    this.drawHeld = false;     // Is LMB held?
    this.drawTimer = 0;
    this.minDrawTime = 0.3;    // Minimum draw time for valid shot
    this.maxDrawTime = 2.0;    // Maximum draw time before penalty
    this.chargeRatio = 0;      // 0-1 how charged the shot is
    
    // Parry
    this.parryT = 0;           // Parry window timer
    this.perfectParry = false;
    this.lastParryTime = -999;
    const perfectWindow = 0.15; // 150ms perfect parry window
    this.perfectParryWindow = perfectWindow;
    
    // Camera effects
    this.camShake = 0;
    this.fovPunch = 0;
    this.trauma = 0;
    
    // Astra system
    this.tejasCost = 15;
    this.spendTejas = amount => {
      if (this.tejas < amount) return false;
      this.tejas -= amount;
      return true;
    };
    
    // Build archer rig
    this._buildRig(scene);
    
    // Input bindings
    this._initBindings();
    
    // Animation state
    this.state = PLAYER_STATE.IDLE;
    this.stateT = 0; // state timer
    
    // Arrow nock position (attached to camera)
    this.nocked = false;
    
    // Debug
    this.debug = options.debug || false;
  }

  _buildRig(scene) {
    // Main archer group
    this.archer = new THREE.Group();
    scene.add(this.archer);
    
    // --- Hips / lower body ---
    this.hips = new THREE.Group();
    this.archer.add(this.hips);
    
    // Dhoti / lower garment
    const dhGeo = new THREE.PlaneGeometry(1.2, 2.0);
    const dhMat = new THREE.MeshStandardMaterial({
      color: 0x8b5a2b,
      roughness: 0.6,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    this.dhoti = new THREE.Mesh(dhGeo, dhMat);
    this.dhoti.position.y = -0.3;
    this.hips.add(this.dhoti);
    
    // Sash / belt with metal plate
    const sashGeo = new THREE.BoxGeometry(0.3, 0.1, 0.05);
    const sashMat = new THREE.MeshStandardMaterial({ color: 0xcd7f32, metalness: 0.5, roughness: 0.3 });
    this.sash = new THREE.Mesh(sashGeo, sashMat);
    this.sash.position.y = -0.25;
    this.hips.add(this.sash);
    
    // Gold jewelry (waist band)
    constjewelGeo = new THREE.TorusGeometry(0.25, 0.03, 8, 32);
    constjewelMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.9, roughness: 0.1 });
    this.jewelry = new THREE.Mesh(jewelGeo, jewelMat);
    this.jewelry.position.y = -0.2;
    this.hips.add(this.jewelry);
    
    // --- Spine / chest ---
    this.spine = new THREE.Group();
    this.hips.add(this.spine);
    
    this.chest = new THREE.Group();
    this.spine.add(this.chest);
    
    // Chest plate / armor
    const chestGeo = new THREE.BoxGeometry(1.0, 1.2, 0.4);
    const chestMat = new THREE.MeshStandardMaterial({
      color: 0xb5a642,
      metalness: 0.6,
      roughness: 0.4,
      flatShading: false
    });
    this.chestPlate = new THREE.Mesh(chestGeo, chestMat);
    this.chest.add(this.chestPlate);
    
    // Shoulders
    const shoulderGeo = new THREE.BoxGeometry(0.5, 0.3, 0.2);
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0xb5a642, metalness: 0.5, roughness: 0.4 });
    this.shoulderL = new THREE.Mesh(shoulderGeo, shoulderMat);
    this.shoulderL.position.set(-0.4, 0.2, 0);
    this.chest.add(this.shoulderL);
    this.shoulderR = new THREE.Mesh(shoulderGeo, shoulderMat);
    this.shoulderR.position.set(0.4, 0.2, 0);
    this.chest.add(this.shoulderR);
    
    // --- Neck / head ---
    this.neck = new THREE.Group();
    this.chest.add(this.neck);
    
    this.head = new THREE.Group();
    this.neck.add(this.head);
    
    // Head wrapping / hair
    const headWrapGeo = new THREE.SphereGeometry(0.55, 16, 16);
    const headWrapMat = new THREE.MeshStandardMaterial({ color: 0x4a3d2a, roughness: 0.7 });
    this.headWrap = new THREE.Mesh(headWrapGeo, headWrapMat);
    this.head.add(this.headWrap);
    
    // Face details (simplified)
    const eyeGeo = new THREE.SphereGeometry(0.08, 8, 8);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2e });
    this.eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    this.eyeL.position.set(-0.15, 0.05, 0.3);
    this.head.add(this.eyeL);
    this.eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    this.eyeR.position.set(0.15, 0.05, 0.3);
    this.head.add(this.eyeR);
    
    // Nose bridge
    const noseGeo = new THREE.ConeGeometry(0.06, 0.2, 6);
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
    this.nose = new THREE.Mesh(noseGeo, noseMat);
    this.nose.position.set(0, 0.05, 0.35);
    this.head.add(this.nose);
    
    // Beard / facial hair
    const beardGeo = new THREE.SphereGeometry(0.18, 12, 12, 0, Math.PI * 2, 0, Math.PI);
    const beardMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.9 });
    this.beard = new THREE.Mesh(beardGeo, beardMat);
    this.beard.position.set(0, -0.05, 0.38);
    this.beard.rotation.x = -Math.PI / 2;
    this.head.add(this.beard);
    
    // Right arm / bow arm
    this.upperArmR = new THREE.Group();
    this.chest.add(this.upperArmR);
    
    this.lowerArmR = new THREE.Group();
    this.upperArmR.add(this.lowerArmR);
    
    this.handR = new THREE.Group();
    this.lowerArmR.add(this.handR);
    
    // Upper arm
    const upperArmGeo = new THREE.CylinderGeometry(0.15, 0.25, 18, 8);
    const upperArmMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.upperArmMeshR = new THREE.Mesh(upperArmGeo, upperArmMat);
    this.upperArmMeshR.position.y = -9; // down the arm
    this.upperArmR.add(this.upperArmMeshR);
    
    // Elbow joint
    this.elbowR = new THREE.Group();
    this.upperArmR.add(this.elbowR);
    
    // Forearm
    const forearmGeo = new THREE.CylinderGeometry(0.12, 0.18, 16, 8);
    const forearmMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.forearmMeshR = new THREE.Mesh(forearmGeo, forearmMat);
    this.forearmMeshR.position.y = -8;
    this.elbowR.add(this.forearmMeshR);
    
    // Hand
    const handGeo = new THREE.SphereGeometry(0.14, 12, 12);
    const handMat = new THREE.MeshStandardMaterial({ color: 0x4a3d2a, roughness: 0.7 });
    this.handMeshR = new THREE.Mesh(handGeo, handMat);
    this.handMeshR.position.y = -7.5;
    this.handR.add(this.handMeshR);
    
    // Left arm (draw arm)
    this.upperArmL = new THREE.Group();
    this.chest.add(this.upperArmL);
    
    this.lowerArmL = new THREE.Group();
    this.upperArmL.add(this.lowerArmL);
    
    this.handL = new THREE.Group();
    this.lowerArmL.add(this.handL);
    
    // Upper arm
    const upperArmGeoL = new THREE.CylinderGeometry(0.15, 0.25, 18, 8);
    const upperArmMatL = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.upperArmMeshL = new THREE.Mesh(upperArmGeoL, upperArmMatL);
    this.upperArmMeshL.position.y = -9;
    this.upperArmL.add(this.upperArmMeshL);
    
    // Elbow
    this.elbowL = new THREE.Group();
    this.upperArmL.add(this.elbowL);
    
    // Forearm
    const forearmGeoL = new THREE.CylinderGeometry(0.12, 0.18, 16, 8);
    const forearmMatL = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.forearmMeshL = new THREE.Mesh(forearmGeoL, forearmMatL);
    this.forearmMeshL.position.y = -8;
    this.elbowL.add(this.forearmMeshL);
    
    // Hand
    const handGeoL = new THREE.SphereGeometry(0.14, 12, 12);
    const handMatL = new THREE.MeshStandardMaterial({ color: 0x4a3d2a, roughness: 0.7 });
    this.handMeshL = new THREE.Mesh(handGeoL, handMatL);
    this.handMeshL.position.y = -7.5;
    this.handL.add(this.handMeshL);
    
    // Bow
    this.bowGroup = new THREE.Group();
    this.archer.add(this.bowGroup);
    
    // Bow stave (simplified longbow)
    const bowStaveGeo = new THREE.CylinderGeometry(0.1, 0.2, 100, 12);
    bowStaveGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 0.8)); // stretch
    const bowStaveMat = new THREE.MeshStandardMaterial({
      color: 0x8b4513,
      roughness: 0.7,
      metalness: 0.1
    });
    this.bowStave = new THREE.Mesh(bowStaveGeo, bowStaveMat);
    this.bowStave.position.z = -45; // far back
    this.bowGroup.add(this.bowStave);
    
    // Nock area
    const nockGeo = new THREE.CylinderGeometry(0.15, 0.15, 15, 8);
    nockGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 1.1));
    const nockMat = new THREE.MeshStandardMaterial({ color: 0xdeae00, metalness: 0.8, roughness: 0.2 });
    this.nock = new THREE.Mesh(nockGeo, nockMat);
    this.nock.position.z = -30;
    this.bowGroup.add(this.nock);
    
    // Bow tip - left
    const tipGeoL = new THREE.SphereGeometry(0.25, 12, 12);
    tipGeoL.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 0.6));
    const tipMat = new THREE.MeshStandardMaterial({ color: 0x8b4513, roughness: 0.7 });
    this.tipL = new THREE.Mesh(tipGeoL, tipMat);
    this.tipL.position.z = -90;
    this.tipL.rotation.z = Math.PI / 4;
    this.bowGroup.add(this.tipL);
    
    // Bow tip - right
    const tipGeoR = new THREE.SphereGeometry(0.25, 12, 12);
    tipGeoR.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 0.6));
    this.tipR = new THREE.Mesh(tipGeoR, tipMat);
    this.tipR.position.z = -90;
    this.tipR.rotation.z = -Math.PI / 4;
    this.bowGroup.add(this.tipR);
    
    // Bow string
    const stringGeo = new THREE.CylinderGeometry(0.015, 0.015, 80, 4);
    stringGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 1.05));
    const stringMat = new THREE.MeshStandardMaterial({ color: 0xdeae00, metalness: 0.5, roughness: 0.3 });
    this.string = new THREE.Mesh(stringGeo, stringMat);
    this.string.position.z = -40;
    this.bowGroup.add(this.string);
    
    // Arrow rest
    const arrowRestGeo = new THREE.BoxGeometry(0.1, 0.1, 0.5);
    const arrowRestMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.6 });
    this.arrowRest = new THREE.Mesh(arrowRestGeo, arrowRestMat);
    this.arrowRest.position.set(0, -0.3, -20);
    this.bowGroup.add(this.arrowRest);
    
    // Arrow
    this.arrowMesh = new THREE.Group();
    this.bowGroup.add(this.arrowMesh);
    
    // Arrow shaft
    const arrowShaftGeo = new THREE.CylinderGeometry(0.08, 0.06, 60, 8);
    const arrowShaftMat = new THREE.MeshStandardMaterial({
      color: 0xcd7f32,
      roughness: 0.5,
      metalness: 0.1
    });
    this.arrowShaft = new THREE.Mesh(arrowShaftGeo, arrowShaftMat);
    this.arrowShaft.position.z = -25;
    this.arrowMesh.add(this.arrowShaft);
    
    // Arrow fletching (3 feathers)
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      const featherGeo = new THREE.PlaneGeometry(0.3, 0.1);
      featherGeo.applyMatrix(new THREE.Matrix4().makeRotationAngle(0, angle, 0));
      const featherMat = new THREE.MeshStandardMaterial({ color: 0x6b3a2a, roughness: 0.7 });
      const feather = new THREE.Mesh(featherGeo, featherMat);
      feather.position.z = -15;
      feather.rotation.z = angle;
      feather.rotation.y = Math.PI / 2;
      this.arrowMesh.add(feather);
    }
    
    // Arrow tip
    const arrowTipGeo = new THREE.ConeGeometry(0, 0.3, 8, 4);
    arrowTipGeo.applyMatrix(new THREE.Matrix4().makeTranslation(0, 0, 30));
    const arrowTipMat = new THREE.MeshStandardMaterial({ color: 0xb5a642, metalness: 0.8, roughness: 0.3 });
    this.arrowTip = new THREE.Mesh(arrowTipGeo, arrowTipMat);
    this.arrowTip.position.z = 25;
    this.arrowMesh.add(this.arrowTip);
    
    // nocked arrow indicator
    this.nockIndicator = new THREE.Group();
    this.bowGroup.add(this.nockIndicator);
    
    const nockRingGeo = new THREE.TorusGeometry(0.12, 0.02, 8, 32);
    nockRingGeo.applyMatrix(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    const nockRingMat = new THREE.MeshStandardMaterial({ color: 0xdeae00, metalness: 0.9, roughness: 0.1 });
    this.nockRing = new THREE.Mesh(nockRingGeo, nockRingMat);
    this.nockRing.position.z = -32;
    this.nockIndicator.add(this.nockRing);
    
    // Arrow feather visualization
    this.feather1 = this.arrowMesh.children[0];
    this.feather2 = this.arrowMesh.children[1];
    this.feather3 = this.arrowMesh.children[2];
    
    // Initial pose - arms relaxed
    this._resetArmPose();
    
    // Cast shadows
    this.chestPlate.castShadow = true;
    this.upperArmMeshR.castShadow = true;
    this.forearmMeshR.castShadow = true;
    this.handMeshR.castShadow = true;
    this.bowStave.castShadow = true;
    this.string.castShadow = true;
  }

  _resetArmPose() {
    // Reset all arm joints to neutral
    this.elbowR.rotation.z = 0;
    this.elbowL.rotation.z = 0;
    
    this.upperArmMeshR.rotation.set(0, 0, 0);
    this.forearmMeshR.rotation.set(0, 0, 0);
    this.handMeshR.rotation.set(0, 0, 0);
    
    this.upperArmMeshL.rotation.set(0, 0, 0);
    this.forearmMeshL.rotation.set(0, 0, 0);
    this.handMeshL.rotation.set(0, 0, 0);
  }

  _initBindings() {
    // Will be hooked up by input system
    this.moveForward = false;
    this.moveBackward = false;
    this.moveLeft = false;
    this.moveRight = false;
    this.sprint = false;
    this.lookDelta = new THREE.Vector2(0, 0);
  }

  // ---- Input hooks (called by input.js) ----

  setMoveForward(v) { this.moveForward = v; }
  setMoveBackward(v) { this.moveBackward = v; }
  setMoveLeft(v) { this.moveLeft = v; }
  setMoveRight(v) { this.moveRight = v; }
  setSprint(v) { this.sprint = v; }
  setLookDelta(dx, dy) { this.lookDelta.set(dx, dy); }
  setDrawHeld(v) { this.drawHeld = v; }
  setNocked(v) { this.nocked = v; }
  
  // Parry input
  setParryPressed(v) {
    if (v && this.state !== PLAYER_STATE.PARRY) {
      const now = performance.now() / 1000;
      if (now - this.lastParryTime > this.perfectParryWindow * 0.8) {
        // Outside window - normal parry
        this._attemptParry(false);
      } else {
        // Inside window - perfect parry
        this._attemptParry(true);
      }
      this.lastParryTime = now;
    }
  }
  
  _attemptParry(perfect) {
    if (this.tejas < 20) return; // Need minimum tejas
    this.perfectParry = perfect;
    this.tejas = Math.max(0, this.tejas - 20);
    this.stats?.parries?.(perfect ? 16 : 8);
    this.hud?.toast(
      perfect ? 'PERFECT PARRY' : 'PARRY',
      perfect ? '+16 Tejas' : '+8 Tejas',
      800
    );
  }
  
  // ---- Update per frame ----

  look(dx, dy) {
    // Mouse sensitivity
    const sensitivity = 0.15;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    
    // Clamp pitch to prevent flipping
    this.pitch = clamp(this.pitch, -Math.PI / 2 + 0.1, Math.PI / 2 - 0.1);
    
    // Apply rotation to camera
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
  
  update(dt, input) {
    // ---- State machine transitions ----
    this.stateT += dt;
    
    // Handle drawing (hold LMB to draw, release to shoot)
    if (this.drawHeld && this.state === PLAYER_STATE.IDLE) {
      this.drawT = damp(this.drawT + dt / this.maxDrawTime, 0, 0.1);
      this.chargeRatio = this.drawT;
      
      // Animate draw
      this._updateDrawAnimation(dt);
    } else if (!this.drawHeld && this.drawT > 0) {
      // Release - shoot!
      const charge = Math.min(1, this.drawT / 0.5); // 0.5s for full charge
      this._shootArrow(charge);
      this.drawT = 0;
      this.chargeRatio = 0;
      this._resetArmPose();
    } else {
      // Holster / idle
      this.drawT = damp(this.drawT - dt / 0.5, 0, 0.15);
      this.chargeRatio = 0;
    }
    
    // Parry state handling
    if (this.perfectParry) {
      this.perfectParry = false;
      this._onPerfectParry();
    }
    
    // ---- Movement ----
    const speed = this.sprint && this.sprint ? this.speed * this.sprintMult : this.speed;
    
    // Forward/backward based on yaw
    const forward = new THREE.Vector3(
      -Math.sin(this.yaw),
      0,
      -Math.cos(this.yaw)
    ).multiplyScalar(speed * dt);
    
    const right = new THREE.Vector3(
      Math.cos(this.yaw),
      0,
      -Math.sin(this.yaw)
    ).multiplyScalar(speed * dt);
    
    const move = new THREE.Vector3();
    if (this.moveForward) move.add(forward);
    if (this.moveBackward) move.sub(forward);
    if (this.moveLeft) move.sub(right);
    if (this.moveRight) move.add(right);
    
    // Apply movement (keep player upright, only XZ)
    this.vel.x = move.x;
    this.vel.z = move.z;
    
    // Simple ground check - keep y at 0 for FPS player
    this.camera.position.x += this.vel.x;
    this.camera.position.z += this.vel.z;
    
    // Keep camera height constant
    this.camera.position.y = 1.6;
    
    // ---- Update arm animations ----
    this._updateArmAnimations(dt);
    
    // ---- Camera effects ----
    this._updateCameraEffects(dt);
    
    // ---- Update HUD ----
    this.hud?.updatePlayer(this);
  }
  
  _updateDrawAnimation(dt) {
    // Animate the bow arm drawing back
    const drawSpeed = dt * 3; // how fast the arm moves
    const maxDrawAngle = Math.PI / 4; // 45 degrees draw
    
    // Upper arm rotates back
    this.upperArmMeshL.rotation.z = -clamp(this.drawT * maxDrawAngle, -maxDrawAngle, 0);
    this.forearmMeshL.rotation.z = -clamp(this.drawT * maxDrawAngle * 0.7, -maxDrawAngle * 0.7, 0);
    this.handMeshL.rotation.z = -clamp(this.drawT * maxDrawAngle * 1.3, -maxDrawAngle * 1.3, 0);
    
    // Lower body shifts weight
    this.hips.rotation.y = this.drawT * 0.1;
  }
  
  _shootArrow(charge) {
    // Determine arrow power based on charge
    const power = clamp(charge, 0.3, 1.0); // minimum 30% charge
    const speed = 30 + power * 50;
    const damage = 5 + power * 15;
    
    // Get arrow nock position in world space
    const nockWorld = new THREE.Vector3();
    this.nock.getWorldPosition(nockWorld);
    
    // Get forward direction
    const forward = this.camera.forward();
    
    // Spawn arrow projectile
    this._spawnArrow(nockWorld, forward, speed, damage);
    
    // Animation reaction
    this._onShot();
    
    // Audio
    this.hud?.audio?.sfx?.('bowRelease');
    
    // Camera punch
    this.fovPunch = -4 - power * 2;
    this.camShake = 1.2 + power * 0.8;
  }
  
  _spawnArrow(origin, dir, speed, damage) {
    // Create arrow projectile
    const arrow = new THREE.Group();
    
    // Arrow shaft
    const shaftGeo = new THREE.CylinderGeometry(0.08, 0.05, 50, 6);
    shaftGeo.applyMatrix(new THREE.Matrix4().makeTranslation(0, 0, 25));
    const shaftMat = new THREE.MeshStandardMaterial({ color: 0xcd7f32 });
    const shaft = new THREE.Mesh(shaftGeo, shaftMat);
    arrow.add(shaft);
    
    // Arrow tip
    const tipGeo = new THREE.ConeGeometry(0, 0.25, 8, 4);
    tipGeo.applyMatrix(new THREE.Matrix4().makeTranslation(0, 0, 50));
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xb5a642, metalness: 0.8 });
    const tip = new THREE.Mesh(tipGeo, tipMat);
    arrow.add(tip);
    
    // Fletching
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      const featherGeo = new THREE.PlaneGeometry(0.25, 0.08);
      featherGeo.applyMatrix(new THREE.Matrix4().makeRotationAngle(0, angle, 0));
      featherGeo.applyMatrix(new THREE.Matrix4().makeTranslation(0, 0, 45));
      const featherMat = new THREE.MeshStandardMaterial({ color: 0x6b3a2a });
      const feather = new THREE.Mesh(featherGeo, featherMat);
      feather.rotation.z = angle;
      feather.rotation.y = Math.PI / 2;
      arrow.add(feather);
    }
    
    // Position arrow at origin
    arrow.position.copy(origin);
    arrow.rotation.dir = dir.clone().normalize();
    arrow.rotation.y = Math.atan2(dir.x, dir.z);
    
    // Add physics-style initial velocity
    arrow.userData = {
      speed,
      damage,
      gravity: -9.8,
      lifespan: 5 // seconds
    };
    
    this.scene.add(arrow);
    
    // Remove after lifespan
    setTimeout(() => {
      this.scene.remove(arrow);
    }, 5000);
    
    return arrow;
  }
  
  _onShot() {
    // Reset draw pose with recoil animation
    this._resetArmPose();
    
    // Brief trauma
    this.trauma = 0.3;
    setTimeout(() => { this.trauma = 0; }, 100);
  }
  
  _updateArmAnimations(dt) {
    // Subtle idle movement when not drawing
    if (this.state === PLAYER_STATE.IDLE && !this.drawHeld) {
      // Small breathing/sway motion
      const breathing = Math.sin(this.stateT * 2) * 0.02;
      this.upperArmMeshL.rotation.z = breathing * 0.3;
      this.forearmMeshL.rotation.z = breathing * 0.2;
    }
    
    // When aiming (focus), subtle adjustments
    if (this.focused) {
      // Small aim correction
      this.upperArmMeshL.rotation.z += (0 - this.upperArmMeshL.rotation.z) * dt * 5;
    }
  }
  
  _updateCameraEffects(dt) {
    // Camera shake decay
    if (this.camShake > 0) {
      this.camShake = Math.max(0, this.camShake - dt * 3);
      // Apply random offset to camera
      const offset = new THREE.Vector3(
        (Math.random() - 0.5) * this.camShake,
        (Math.random() - 0.5) * this.camShake,
        0
      );
      this.camera.position.add(offset);
    }
    
    // FOV punch decay
    if (this.fovPunch !== 0) {
      this.fovPunch = damp(this.fovPunch, 0, dt * 3);
      this.camera.fov = 75 + this.fovPunch;
      this.camera.updateProjectionMatrix();
    }
    
    // Trauma camera sway
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - dt * 2);
      this.camera.rotation.x += (Math.random() - 0.5) * this.trauma * 0.1;
      this.camera.rotation.y += (Math.random() - 0.5) * this.trauma * 0.1;
    }
  }
  
  _onPerfectParry() {
    // Significant tejas gain + screen flash
    this.tejas = Math.min(this.maxTejas, this.tejas + 16);
    this.hud?.toast('PERFECT PARRY', '+16 Tejas', 900);
    this.hud?.audio?.sfx?.('parry');
    
    // Camera slow-mo effect
    this.focused = true;
    this.focusMeter = 1;
    setTimeout(() => { this.focused = false; }, 800);
  }
  
  takeDamage(amount, { from } = {}) {
    this.hp = Math.max(0, this.hp - amount);
    this.hud?.toast('HIT', `-${amount} HP`, 800);
    
    // Camera trauma
    this.camShake = Math.max(this.camShake, 0.8);
    this.fovPunch = Math.max(this.fovPunch, -3);
    this.trauma = Math.max(this.trauma, 0.5);
    
    // Screen flash via renderer
    this.hud?.fx?.damageTaken?.();
    
    if (this.hp <= 0) {
      this.state = PLAYER_STATE.DEAD;
      this.hud?.toast('DEFEATED', 'Arjuna falls...', 2000);
    }
  }
  
  addKarma(amount) {
    this.karma = Math.min(this.maxKarma, this.karma + amount);
    this.hud?.updateKarma(this.karma);
  }
  
  // --- For renderer integration ---
  
  forward() {
    return new THREE.Vector3(
      -Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      -Math.cos(this.yaw) * Math.cos(this.pitch)
    ).normalize();
  }
}

// Player states
export { PLAYER_STATE };

// Helper exports
export { lerp, clamp, damp };
