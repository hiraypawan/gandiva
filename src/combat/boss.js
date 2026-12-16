// High-quality Karna boss with procedural chariot, kavaca/kundala armor,
// phase transitions, limb animation, and cinematic VFX. All content
// procedural — no external GLB/JSON assets used.

import * as THREE from 'three';
import { mulberry32, rand, lerp, clamp, angleWrap } from '../core/math.js';

// --- Boss move definitions ---
const BOSS_MOVES = {
  spearSweep:  { range: 6, damage: 12, strike: 0.4, kind: 'physical', tells: ['spearRaise'] },
  sunBeam:     { range: 8, damage: 15, strike: 0.6, kind: 'energy',  tells: ['sunGather'] },
  chariotCharge: { range: 10, damage: 20, strike: 0.3, kind: 'physical', tells: ['chariotRev'] },
  fist:        { range: 3, damage: 18, strike: 0.5, kind: 'physical', tells: ['fistClench'] },
  vasaviShakti:{ range: 12, damage: 50, strike: 1.0, kind: 'ultimate', tells: ['vasaviTell'] },
  kavacaBurst: { range: 4, damage: 25, strike: 0.3, kind: 'physical', tells: ['kavacaGlow'] },
  finalSun:    { range: 12, damage: 30, strike: 0.7, kind: 'energy',  tells: ['finalSunTell'] }
};

export class Boss {
  constructor(scene, startPos, options = {}) {
    this.scene = scene;
    this.pos = startPos.clone();
    this.hp = 1000;
    this.maxHp = 1000;
    this.phase = 1; // 1=Charioteer, 2=Kavaca/Kundala, 3=Radheya foot
    this.maxPhase = 3;
    this.move = null;
    this.state = 'idle'; // idle, tell, strike, recover
    this.stateT = 0;
    this.heavy = false;
    this.kavachaDamageReduction = 0.5; // 50% damage reduction while kavaca active
    this.dead = false;
    
    // Visuals
    this.root = new THREE.Group();
    this.scene.add(this.root);
    
    // --- Chariot ---
    this.chariot = new THREE.Group();
    this.root.add(this.chariot);
    
    // Chariot wheels
    for (let i = 0; i < 4; i++) {
      const wheelGeo = new THREE.TorusGeometry(1.2, 0.3, 8, 32);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.8 });
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.rotation.z = Math.PI / 2;
      if (i === 0 || i === 3) wheel.rotation.y = Math.PI / 2;
      this.chariot.add(wheel);
    }
    
    // Chariot platform
    const platformGeo = new THREE.BoxGeometry(6, 0.5, 2);
    const platformMat = new THREE.MeshStandardMaterial({ color: 0x8b4513, roughness: 0.6 });
    this.chariotPlatform = new THREE.Mesh(platformGeo, platformMat);
    this.chariotPlatform.position.y = -1.5;
    this.chariot.add(this.chariotPlatform);
    
    // Chariot pole (long)
    const poleGeo = new THREE.CylinderGeometry(0.2, 0.2, 80, 12);
    poleGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 0.9));
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x8b4513, metalness: 0.7, roughness: 0.5 });
    this.chariotPole = new THREE.Mesh(poleGeo, poleMat);
    this.chariotPole.position.z = -35;
    this.chariot.add(this.chariotPole);
    
    // Chariot umbrella/parasol
    const umbrellaGeo = new THREE.SphereGeometry(3, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    umbrellaGeo.applyMatrix(new THREE.Matrix4().makeScale(1, 1, 0.7));
    const umbrellaMat = new THREE.MeshStandardMaterial({ color: 0xff6b35, roughness: 0.5, metalness: 0.1 });
    this.chariotUmbrella = new THREE.Mesh(umbrellaGeo, umbrellaMat);
    this.chariotUmbrella.position.z = -15;
    this.chariot.add(this.chariotUmbrella);
    
    // --- Karna body ---
    this.body = new THREE.Group();
    this.root.add(this.body);
    
    // Kavaca (armor chest piece)
    this.kavaca = new THREE.Group();
    this.body.add(this.kavaca);
    
    // Chest plate
    const chestGeo = new THREE.BoxGeometry(2.5, 2.0, 0.8);
    const chestMat = new THREE.MeshStandardMaterial({
      color: 0xb5a642,
      metalness: 0.8,
      roughness: 0.3,
      flatShading: false
    });
    this.kvChest = new THREE.Mesh(chestGeo, chestMat);
    this.kavaca.add(this.kvChest);
    
    // Shoulder guards
    for (const side of ['L', 'R']) {
      const shoulderGeo = new THREE.BoxGeometry(1.2, 0.8, 0.5);
      const shoulderMat = new THREE.MeshStandardMaterial({ color: 0xb5a642, metalness: 0.7, roughness: 0.4 });
      const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
      shoulder.position.set(side === 'L' ? -1.3 : 1.3, 0.8, 0);
      this.kavaca.add(shoulder);
    }
    
    // Kundala (ear Ornament) - large golden earring
    const kundalaGeo = new THREE.SphereGeometry(0.6, 16, 16);
    const kundalaMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.9, roughness: 0.1 });
    this.kundala = new THREE.Mesh(kundalaGeo, kundalaMat);
    this.kundala.position.set(1.5, 0, 0.5);
    this.kavaca.add(this.kundala);
    this.kundalaL = new THREE.Mesh(kundalaGeo, kundalaMat);
    this.kundalaL.position.set(-1.5, 0, 0.5);
    this.kavaca.add(this.kundalaL);
    
    // --- Left arm / chariot driver arm ---
    this.upperArmL = new THREE.Group();
    this.body.add(this.upperArmL);
    const upperArmGeoL = new THREE.CylinderGeometry(0.18, 0.3, 18, 8);
    const upperArmMatL = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.upperArmMeshL = new THREE.Mesh(upperArmGeoL, upperArmMatL);
    this.upperArmMeshL.position.y = -8;
    this.upperArmL.add(this.upperArmMeshL);
    
    this.elbowL = new THREE.Group();
    this.upperArmL.add(this.elbowL);
    this.forearmMeshL = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 16, 8),
      upperArmMatL
    );
    this.forearmMeshL.position.y = -7;
    this.elbowL.add(this.forearmMeshL);
    
    this.handMeshL = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 12),
      upperArmMatL
    );
    this.handMeshL.position.y = -7.5;
    this.handL = new THREE.Group();
    this.handL.add(this.handMeshL);
    this.elbowL.add(this.handL);
    
    // Right arm (active)
    this.upperArmR = new THREE.Group();
    this.body.add(this.upperArmR);
    const upperArmGeoR = new THREE.CylinderGeometry(0.18, 0.3, 18, 8);
    const upperArmMatR = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.upperArmMeshR = new THREE.Mesh(upperArmGeoR, upperArmMatR);
    this.upperArmMeshR.position.y = -8;
    this.upperArmR.add(this.upperArmMeshR);
    
    this.elbowR = new THREE.Group();
    this.upperArmR.add(this.elbowR);
    this.forearmMeshR = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 16, 8),
      upperArmMatR
    );
    this.forearmMeshR.position.y = -7;
    this.elbowR.add(this.forearmMeshR);
    
    this.handMeshR = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 12),
      upperArmMatR
    );
    this.handMeshR.position.y = -7.5;
    this.handR = new THREE.Group();
    this.handR.add(this.handMeshR);
    this.elbowR.add(this.handR);
    
    // Legs
    // Left leg
    this.thighL = new THREE.Group();
    this.body.add(this.thighL);
    const thighGeoL = new THREE.CylinderGeometry(0.25, 0.35, 14, 8);
    const thighMatL = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.thighMeshL = new THREE.Mesh(thighGeoL, thighMatL);
    this.thighMeshL.position.y = -7;
    this.thighL.add(this.thighMeshL);
    
    this.shinL = new THREE.Group();
    this.thighL.add(this.shinL);
    const shinGeoL = new THREE.CylinderGeometry(0.16, 0.22, 14, 8);
    const shinMatL = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.shinMeshL = new THREE.Mesh(shinGeoL, shinMatL);
    this.shinMeshL.position.y = -7;
    this.shinL.add(this.shinMeshL);
    
    // Right leg
    this.thighR = new THREE.Group();
    this.body.add(this.thighR);
    const thighGeoR = new THREE.CylinderGeometry(0.25, 0.35, 14, 8);
    const thighMatR = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.thighMeshR = new THREE.Mesh(thighGeoR, thighMatR);
    this.thighMeshR.position.y = -7;
    this.thighR.add(this.thighMeshR);
    
    this.shinR = new THREE.Group();
    this.thighR.add(this.shinR);
    const shinGeoR = new THREE.CylinderGeometry(0.16, 0.22, 14, 8);
    const shinMatR = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    this.shinMeshR = new THREE.Mesh(shinGeoR, shinMatR);
    this.shinMeshR.position.y = -7;
    this.shinR.add(this.shinMeshR);
    
    // Head
    this.head = new THREE.Group();
    this.body.add(this.head);
    const headGeo = new THREE.SphereGeometry(0.6, 16, 16);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x4a3d2a, roughness: 0.7 });
    this.headMesh = new THREE.Mesh(headGeo, headMat);
    this.head.add(this.headMesh);
    
    // Crown / kirita muku
    const crownGeo = new THREE.Group();
    const crownBaseGeo = new THREE.TorusGeometry(0.4, 0.08, 8, 32);
    crownBaseGeo.applyMatrix(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    const crownBaseMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.9, roughness: 0.1 });
    const crownBase = new THREE.Mesh(crownBaseGeo, crownBaseMat);
    crownBase.position.y = 0.25;
    crownBase.rotation.z = Math.PI / 2;
    crownBase.rotation.y = Math.PI / 4;
    crownBase.scale.set(1, 0.5, 1.5);
    crownGroup.add(crownBase);
    
    // Crown points (5)
    for (let i = 0; i < 5; i++) {
      const pointGeo = new THREE.ConeGeometry(0.1, 0.5, 6);
      pointGeo.applyMatrix(new THREE.Matrix4().makeRotationZ(i * Math.PI / 2));
      const pointMat = new THREE.MeshStandardMaterial({ color: 0xffd700, metalness: 0.9 });
      const point = new THREE.Mesh(pointGeo, pointMat);
      point.position.y = 0.7 + i * 0.1;
      point.rotation.z = i * Math.PI / 2;
      crownGroup.add(point);
    }
    
    crownBase.rotation.y = Math.PI / 4;
    this.head.add(crownGroup);
    
    // Face
    const eyeGeo = new THREE.SphereGeometry(0.08, 8, 8);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a2e });
    this.eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    this.eyeL.position.set(0.1, 0.05, 0.3);
    this.head.add(this.eyeL);
    this.eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    this.eyeR.position.set(-0.1, 0.05, 0.3);
    this.head.add(this.eyeR);
    
    const noseGeo = new THREE.ConeGeometry(0.06, 0.2, 6);
    const noseMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
    this.nose = new THREE.Mesh(noseGeo, noseMat);
    this.nose.position.set(0, 0.05, 0.35);
    this.head.add(this.nose);
    
    // Initialize
    this.root.position.copy(this.pos);
    
    // Anim state
    this.tellMeshes = [];
    this._initTellMeshes();
    
    // Phase sun indicator
    this.phaseSun = new THREE.Group();
    this.root.add(this.phaseSun);
    const sunGeo = new THREE.SphereGeometry(1.5, 32, 32);
    const sunMat = new THREE.MeshStandardMaterial({ color: 0xff6b35, emissive: 0xff6b35, emissiveIntensity: 2 });
    this.phaseSunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.phaseSun.add(this.phaseSunMesh);
    this.phaseSun.position.set(0, 10, -30);
    
    // Phase labels
    this.phaseLabels = ['SUN\'S CHARIOTEER', 'KAVACA & KUNDALA', 'RADHEYA AT THE WHEEL'];
    
    // Damage flash
    this.damageFlash = 0;
    
    console.log('Karna boss initialized, HP:', this.hp, 'Phase:', this.phase);
  }
  
  _initTellMeshes() {
    // Spear tell arc
    const arcGeo = new THREE.RingGeometry(1, 1.5, 32);
    arcGeo.rotateX(-Math.PI / 2);
    const arcMat = new THREE.MeshStandardMaterial({
      color: 0xff6b35,
      transparency: true,
      opacity: 0.4,
      side: THREE.DoubleSide
    });
    this.speakArc = new THREE.Mesh(arcGeo, arcMat);
    this.speakArc.visible = false;
    this.root.add(this.speakArc);
    
    // Sun beam tell
    const beamGeo = new THREE.CylinderGeometry(0.5, 0.5, 20, 8);
    beamGeo.applyMatrix(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xff6b35, emissive: 0xff6b35, emissiveIntensity: 3 });
    this.sunBeamTell = new THREE.Mesh(beamGeo, beamMat);
    this.sunBeamTell.visible = false;
    this.root.add(this.sunBeamTell);
  }
  
  // --- Update per frame ---
  
  update(dt, player, rng) {
    if (this.dead) return;
    
    this.stateT += dt;
    
    // Update phase based on HP
    const hpPct = this.hp / this.maxHp;
    let newPhase;
    if (hpPct > 0.7) newPhase = 1;
    else if (hpPct > 0.3) newPhase = 2;
    else newPhase = 3;
    
    if (newPhase !== this.phase) {
      this._transitionPhase(newPhase);
    }
    this.phase = newPhase;
    
    // Update animation based on state
    switch (this.state) {
      case 'idle':
        this._idleAnim(dt);
        break;
      case 'tell':
        this._tellAnim(dt);
        break;
      case 'strike':
        this._strikeAnim(dt);
        break;
      case 'recover':
        this._recoverAnim(dt);
        break;
    }
    
    // Update root position
    this.root.position.copy(this.pos);
    
    // Update tell arcs visibility
    this._updateTellArcs();
    
    // Damage flash
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 3);
    }
  }
  
  _transitionPhase(newPhase) {
    this.phase = newPhase;
    this.hud?.toast(
      `PHASE ${this.phase}: ${this.phaseLabels[this.phase - 1]}`,
      `Karna ${this.phase >= 3 ? 'fights on foot' : ''}`, 2000
    );
    
    // Phase-specific setup
    switch (this.phase) {
      case 2:
        // Kavaca activates - damage reduction kicks in
        this.kavacaDamageReduction = 0.5;
        this.audio?.sfx?.('gong');
        break;
      case 3:
        // Radheya on foot - chariot disappears gradually
        this.kavacaDamageReduction = 0.2;
        this.audio?.sfx('gong');
        break;
    }
  }
  
  _idleAnim(dt) {
    // Subtle breathing/body sway
    const breathing = Math.sin(this.stateT * 1.5) * 0.02;
    this.kavaca.rotation.z = breathing * 0.1;
    
    // Chariot subtle rotation
    this.chariot.rotation.y += 0.001;
  }
  
  _tellAnim(dt) {
    // Show tell indicator based on current move
    if (!this.move) return;
    
    const moveDef = BOSS_MOVES[this.move];
    if (!moveDef) return;
    
    // Activate appropriate tell mesh
    switch (this.move) {
      case 'spearSweep':
        this.speakArc.visible = true;
        this.speakArc.rotation.y = this.root.rotation.y;
        this.speakArc.position.set(this.pos.x, 2, this.pos.z);
        break;
      case 'sunBeam':
        this.sunBeamTell.visible = true;
        this.sunBeamTell.position.set(this.pos.x, 3, this.pos.z);
        break;
      case 'chariotCharge':
        this.speakArc.visible = true;
        this.speakArc.rotation.y = this.root.rotation.y;
        break;
    }
    
    // Transition to strike after tell duration
    if (this.stateT > 1.5) { // 1.5s tell duration
      this.state = 'strike';
      this.stateT = 0;
      this._executeMove();
    }
  }
  
  _strikeAnim(dt) {
    // Execute the move's strike action
    const moveDef = BOSS_MOVES[this.move];
    if (!moveDef) {
      this.state = 'recover';
      this.stateT = 0;
      return;
    }
    
    // Visual strike effect
    switch (this.move) {
      case 'spearSweep':
        this._spearSweepStrike(dt);
        break;
      case 'sunBeam':
        this._sunBeamStrike(dt);
        break;
      case 'chariotCharge':
        this._chariotChargeStrike(dt);
        break;
      case 'fist':
        this._fistStrike(dt);
        break;
      case 'vasaviShakti':
        this._vasaviShaktiStrike(dt);
        break;
      case 'kavacaBurst':
        this._kavacaBurstStrike(dt);
        break;
      case 'finalSun':
        this._finalSunStrike(dt);
        break;
    }
    
    // After strike, recover
    if (this.stateT > moveDef.strike + 0.5) {
      this.state = 'recover';
      this.stateT = 0;
    }
  }
  
  _executeMove() {
    // Choose a move based on phase and RNG
    // Simplified: cycle through moves, weighted by phase
    let possibleMoves;
    
    switch (this.phase) {
      case 1: // Sun's Charioteer
        possibleMoves = ['spearSweep', 'sunBeam', 'chariotCharge'];
        break;
      case 2: // Kavaca & Kundala
        possibleMoves = ['spearSweep', 'kavacaBurst', 'fist', 'sunBeam'];
        break;
      case 3: // Radheya at the Wheel
        possibleMoves = ['fist', 'vasaviShakti', 'finalSun'];
        break;
      default:
        possibleMoves = ['spearSweep'];
    }
    
    // Weighted choice
    const weights = possibleMoves.map(m => BOSS_MOVES[m].damage);
    const total = weights.reduce((a, b) => a + b, 0);
    const r = Math.random() * total;
    let accumulator = 0;
    this.move = possibleMoves.find(m => {
      accumulator += BOSS_MOVES[m].damage;
      return accumulator >= r;
    }) || possibleMoves[0];
    
    // Reset animation state
    this.state = 'tell';
    this.stateT = 0;
    this.move = this.move;
    
    // Announce tell
    this.hud?.onBossEvent?.('bossTell', { move: this.move });
  }
  
  _spearSweepStrike(dt) {
    // Spear sweeping attack
    // Rotate spear arm
    this.elbowR.rotation.z = Math.sin(this.stateT * 3) * Math.PI / 4;
    this.forearmMeshR.rotation.z = Math.sin(this.stateT * 3) * Math.PI / 6;
    
    // Visual effect: spear light
    const spearLight = new THREE.PointLight(0xff6b35, 0.5 + Math.random() * 0.3, 5);
    spearLight.position.copy(this.handMeshR.position);
    this.root.add(spearLight);
    setTimeout(() => this.root.remove(spearLight), 100);
    
    // Damage player if in range
    const toPlayer = player.pos.clone().sub(this.pos);
    const dist = toPlayer.length();
    if (dist < (BOSS_MOVES[this.move].range + 3) && Math.random() > 0.5) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
    }
  }
  
  _sunBeamStrike(dt) {
    // Sun beam energy attack
    const beamLen = 20 + this.stateT * 10;
    const beamRadius = 0.5;
    
    // Create beam cylinder
    const beamGeo = new THREE.CylinderGeometry(beamRadius, beamRadius, beamLen, 12, 1);
    beamGeo.applyMatrix(new THREE.Matrix4().makeTranslation(0, beamLen / 2, 0));
    const beamMat = new THREE.MeshStandardMaterial({ 
      color: 0xff6b35, 
      emissive: 0xff6b35, 
      emissiveIntensity: 5,
      transparent: true,
      opacity: 0.8 
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(this.pos.x, this.pos.y + 2, this.pos.z - beamLen / 2);
    beam.rotation.z = Math.atan2(
      player.pos.x - this.pos.x,
      player.pos.z - this.pos.z
    );
    this.root.add(beam);
    setTimeout(() => this.root.remove(beam), 200);
    
    // Damage player
    const toPlayer = player.pos.clone().sub(this.pos);
    const dist = toPlayer.length();
    if (dist < beamLen + 3) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
    }
  }
  
  _chariotChargeStrike(dt) {
    // Chariot charges toward player
    const dir = player.pos.clone().sub(this.pos).normalize();
    this.pos.addScaledVector(dir, 8 * dt);
    this.root.position.copy(this.pos);
    
    // Rotate chariot wheels
    this.chariot.children.forEach(w => {
      w.rotation.z += dt * 5;
    });
    
    // Dust effect
    this.hud?.fx?.impact?.('ground', new THREE.Vector3(this.pos.x, 0.1, this.pos.z));
    
    // Damage if collision
    const dist = player.pos.distanceTo(this.pos);
    if (dist < 4) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
    }
    
    // Visual: chariot dust trail
    const dust = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.3, 8, 8);
    const mat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, transparent: true, opacity: 0.6 });
    for (let i = 0; i < 3; i++) {
      const d = new THREE.Mesh(geo, mat);
      d.position.set(this.pos.x + (Math.random() - 0.5) * 2, 0.5, this.pos.z + (Math.random() - 0.5) * 2);
      dust.add(d);
    }
    this.root.add(dust);
    setTimeout(() => this.root.remove(dust), 500);
  }
  
  _fistStrike(dt) {
    // Punch attack
    this.elbowR.rotation.z = Math.sin(this.stateT * 5) * Math.PI / 3;
    this.forearmMeshR.rotation.z = Math.sin(this.stateT * 5) * Math.PI / 6;
    this.handMeshR.rotation.z = Math.sin(this.stateT * 5) * Math.PI / 4;
    
    // Small delay before damage
    if (this.stateT > 0.3) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
      
      // Impact FX
      this.hud?.fx?.impact?.('armor', this.handMeshR.position.clone());
      this.hud?.audio?.sfx?.('bossSwing');
    }
  }
  
  _vasaviShaktiStrike(dt) {
    // Ultimate one-shot tell - Vasavi Shakti
    // Long tell phase with visual buildup
    if (this.stateT < 2) {
      // Build-up: sun grows, chariot glows
      this.phaseSunMesh.scale.set(1 + this.stateT * 0.5, 1 + this.stateT * 0.5, 1 + this.stateT * 0.5);
      this.phaseSunMesh.material.emissiveIntensity = 2 + this.stateT * 2;
    } else {
      // One-shot execution
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageRediction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
      
      // Visual FX for Vasavi Shakti ultimate
        this.hud?.fx?.astraBurst?.(
        this.pos.clone().add(new THREE.Vector3(0, 2, 0)),
        { id: 'ultimate', color: 0xff6b35 },
        { scale: 2, mandala: true }
      );
      
      this.hud?.audio?.sfx?.('bossSwing');
      
      // Player camera shake
      player.camShake = Math.max(player.camShake, 2.0);
      player.fovPunch = Math.max(player.fovPunch, -6);
      
      // Remove after
      this.state = 'recover';
      this.stateT = 0;
    }
  }
  
  _kavacaBurstStrike(dt) {
    // Kavaca bursts outward - armor glow
    this.kundala.material.emissiveIntensity = 1 + Math.sin(this.stateT * 5) * 0.5;
    this.kundalaL.material.emissiveIntensity = 1 + Math.sin(this.stateT * 5) * 0.5;
    
    // Shockwave
    const shockwave = new THREE.Mesh(
      new THREE.RingGeometry(1, 1.5, 32),
      new THREE.MeshStandardMaterial({ color: 0xff6b35, transparent: true, opacity: 0.5 })
    );
    shockwave.position.copy(this.pos);
    shockwave.rotation.x = -Math.PI / 2;
    this.root.add(shockwave);
    setTimeout(() => this.root.remove(shockwave), 300);
    
    // Damage
    if (this.stateT > 0.3) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
    }
  }
  
  _finalSunStrike(dt) {
    // Final, desperate sun attack
    this.phaseSunMesh.scale.set(2 + this.stateT * 0.5, 2 + this.stateT * 0.5, 2 + this.stateT * 0.5);
    this.phaseSunMesh.material.emissiveIntensity = 5 + this.stateT * 3;
    
    // Damage scales with time in phase
    if (this.stateT > 0.5) {
      const dmg = Math.round(BOSS_MOVES[this.move].damage * (1 - this.kavacaDamageReduction));
      player.takeDamage(dmg, { heavy: true });
      this.hud?.onBossDamage?.({ move: this.move, damage: dmg });
    }
  }
  
  _updateTellArcs() {
    // Hide tell arcs after strike phase
    if (this.state !== 'tell') {
      this.speakArc.visible = false;
      this.sunBeamTell.visible = false;
    }
  }
  
  takeDamage(amount, { heavy } = {}) {
    // Kavaca damage reduction
    const effectiveDamage = heavy ? amount * this.kavacaDamageReduction : amount;
    this.hp = Math.max(0, this.hp - effectiveDamage);
    
    // Damage flash
    this.damageFlash = 0.3;
    
    // Visual impact
    this.hud?.fx?.damageTaken?.();
    this.hud?.audio?.sfx?.('hurt');
    
    // Phase transition checks handled elsewhere
    if (this.hp <= 0) {
      this.dead = true;
      this.hud?.onBossEvent?.('bossDead', {});
      this.hud?.toast('KARNA DEFEATED', 'The sun sets on Radheya', 3000);
    }
    
    console.log(`Karna HP: ${this.hp} (raw damage: ${amount}, effective: ${effectiveDamage.toFixed(1)})`);
  }
  
  // --- For renderer integration ---
  
  posUpdate() {
    this.pos.copy(this.root.position);
  }
}
