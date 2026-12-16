// High-quality procedural Kurukshetra environment with HDRI sky dome,
// detailed terrain, atmospheric effects, and populous battlefield.

import * as THREE from 'three';
import { mulberry32, rand, fbm2, valueNoise } from '../core/math.js';

export class Environment {
  constructor(scene) {
    this.scene = scene;
    this._initSky();
    this._initTerrain();
    this._initGrass();
    this._initDust();
    this._initBanners();
    this._initTrees();
    this._initShrine();
    this._initArmies();
    this._initBirds();
    this.heightAt = this._groundHeight;
  }

  _groundHeight(x, z) {
    // Analytic height function for terrain
    const n = 20;
    let h = 0;
    for (let i = 0; i < n; i++) {
      const freq = Math.pow(2, i);
      const amp = 1 / freq;
      h += valueNoise(x * freq, z * freq) * amp;
    }
    return Math.max(h / n, 0);
  }

  _initSky() {
    // HDRI-like sky dome with procedural gradients
    const skyGeo = new THREE.SphereGeometry(500, 128, 128);
    // Invert normals so we're inside the sphere
    skyGeo.scale(-1, 1, 1);

    // Create gradient sky colors
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunPosition: { value: new THREE.Vector3(0.5, -0.3, 0.8) },
        groundColor: { value: new THREE.Color(0x2a1a0c) }
      },
      vertexShader: /* glsl */`
        varying vec3 vWorldPosition;
        void main() {
          vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform vec3 uSunPosition;
        uniform vec3 groundColor;
        varying vec3 vWorldPosition;
        
        // Standard sky calculation with Rayleigh scattering
        void main() {
          vec3 sunDir = normalize(uSunPosition);
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 center = vec3(0.0);
          
          // View direction (inverted because we're inside the sky sphere)
          vec3 viewDir = normalize(center - vWorldPosition);
          
          // Rayleigh scattering for blue sky
          float theta = acos(dot(viewDir, up));
          float pi = 3.14159265359;
          float raleigh = pow(1.0 + cos(theta) * cos(theta), 1.5);
          
          // Mie scattering for sunset colors
          float mie = pow(1.0 - cos(theta), 1.5) * 0.8;
          
          // Sun disc
          float sunAngle = acos(dot(viewDir, sunDir));
          float sunDisc = step(0.95, sunAngle) * pow(1.0 - sunAngle * 20.0, 3.0);
          
          // Sky color mix
          vec3 skyBase = vec3(0.306, 0.519, 0.723) * raleigh + vec3(0.969, 0.688, 0.318) * mie;
          
          // Add sun
          vec3 sunColor = vec3(1.0, 0.95, 0.6);
          skyBase += sunDisc * sunColor;
          
          // Horizon coloring (Rayleigh + Mie combined)
          float horizonFactor = pow(1.0 - sin(theta), 2.0);
          vec3 horizonColor = mix(vec3(0.1, 0.1, 0.2), vec3(0.8, 0.4, 0.2), horizonFactor * 0.5);
          
          // Gradient from zenith to horizon
          vec3 color = mix(horizonColor, skyBase, sin(theta));
          
          // Animate sun position
          float sunTilt = sin(uTime * 0.1) * 0.1;
          uSunPosition.y = -0.3 + sunTilt;
          
          gl_FragColor = vec4(color, 1.0);
        }
      `
    });

    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.sky);
  }

  _initTerrain() {
    // Procedural terrain with vertex colors and detailed mesh
    const size = 200;
    const segments = 100;
    
    const terrainGeo = new THREE.PlaneGeometry(size, size, segments, segments);
    terrainGeo.rotateX(-Math.PI / 2);
    
    // Add displacement based on noise
    const positions = terrainGeo.attributes.position.array;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] * 0.5;
      const z = positions[i + 2] * 0.5;
      const noise = valueNoise(x * 0.1, z * 0.1) * 5;
      positions[i + 1] += noise; // y displacement
    }
    terrainGeo.attributes.position.needsUpdate = true;
    
    // Vertex colors based on height
    const colors = new Float32Array(terrainGeo.attributes.position.count * 3);
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i + 1];
      if (y > 8) {
        // High ground - brown
        colors[i] = 0.55;
        colors[i + 1] = 0.42;
        colors[i + 2] = 0.28;
      } else if (y > 2) {
        // Medium grass
        colors[i] = 0.6;
        colors[i + 1] = 0.75;
        colors[i + 2] = 0.3;
      } else {
        // Low ground - dry grass
        colors[i] = 0.8;
        colors[i + 1] = 0.7;
        colors[i + 2] = 0.2;
      }
    }
    terrainGeo.attributes.color = colors;
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    
    const terrainMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      metalness: 0.0
    });
    
    this.terrain = new THREE.Mesh(terrainGeo, terrainMat);
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  _initGrass() {
    // High-density instanced grass with wind shader
    const count = 30000;
    const grassGeo = new THREE.PlaneGeometry(0.2, 1.5, 4, 64);
    grassGeo.rotateX(-Math.PI / 2);
    
    const grassMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uGust: { value: 0.0 },
        uWindDirection: { value: new THREE.Vector2(1, 0) }
      },
      vertexShader: /* glsl */`
        attribute instanceColor;
        varying vec3 vColor;
        uniform float uTime;
        uniform float uGust;
        uniform vec2 uWindDirection;
        
        void main() {
          vColor = instanceColor.rgb;
          
          // Wind animation
          float wind = sin(uTime * 0.5 + instanceId * 0.1) * 0.5 + 0.5;
          float bend = wind * uGust * 0.3;
          
          // Apply wind to grass blades
          vec3 pos = position;
          pos.y += bend * uWindDirection.x;
          pos.x += sin(uTime * 2.0 + pos.y * 5.0) * 0.02;
          
          // Instance matrix
          mat4 model = instanceMatrix;
          model[3] = vec4(pos, 1.0);
          
          gl_Position = projectionMatrix * modelViewMatrix * model;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        void main() {
          gl_FragColor = vec4(vColor, 0.85);
        }
      `,
      transparent: true,
      vertexColors: true,
      side: THREE.DoubleSide
    });
    
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, count);
    grassMat.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    
    // Distribute grass across terrain
    const colorsArray = [];
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const dist = rand(20, 180);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = this._groundHeight(x, z);
      
      // Set instance position
      const matrix = new THREE.Matrix4();
      matrix.setPosition(x, y, z);
      grassInst.setMatrixAt(i, matrix);
      
      // Set color (variations of green)
      const g = 0.5 + rand(0, 0.3);
      const b = 0.2 + rand(0, 0.2);
      colorsArray.push(0.1, g, b);
    }
    grassInst.instanceColor.array = new Float32Array(colorsArray);
    grassInst.instanceColor.needsUpdate = true;
    
    // Random rotation for each grass blade
    for (let i = 0; i < count; i++) {
      const r = rand(-0.3, 0.3);
      grassInst.setMatrixRotation(i, new THREE.Euler(0, 0, r, 'XYZ'));
    }
    
    this.grass = grassInst;
    this.scene.add(this.grass);
  }

  _initDust() {
    // Dust particles kicked up by units
    const count = 500;
    const dustGeo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count * 1);
    
    for (let i = 0; i < count; i++) {
      positions[i * 3 + 0] = (Math.random() - 0.5) * 200;
      positions[i * 3 + 1] = Math.random() * 10;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 200;
      
      // Dust color - tan/ochre
      colors[i * 3 + 0] = 0.9 + Math.random() * 0.1;
      colors[i * 3 + 1] = 0.7 + Math.random() * 0.1;
      colors[i * 3 + 2] = 0.4 + Math.random() * 0.1;
      
      sizes[i] = 2 + Math.random() * 3;
    }
    
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    dustGeo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    
    const dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: 0.1 }
      },
      vertexShader: /* glsl */`,
        attribute size;
        varying vec3 vColor;
        uniform float uTime;
        uniform float uWind;
        
        void main() {
          vColor = color;
          vec3 pos = position + vec3(0.0, uTime * uWind * 0.1, 0.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = size * (300.0 / -pos.z);
        }
      `,
      fragmentShader: /* glsl */`,
        varying vec3 vColor;
        void main() {
          float dist = length(gl_PointCoord - vec2(0.5));
          if (dist > 0.5) {
            discard;
          }
          // Alpha falloff
          float alpha = smoothstep(0.5, 0.0, dist);
          gl_FragColor = vec4(vColor, alpha * 0.6);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    
    this.dust = new THREE.Points(dustGeo, dustMat);
    this.scene.add(this.dust);
  }

  _initBanners() {
    // 8 clan banners waving in the wind
    const bannerCount = 8;
    const bannerGeo = new THREE.PlaneGeometry(3, 2);
    const bannerMat = new THREE.MeshStandardMaterial({
      color: 0xff6b35,
      roughness: 0.6,
      metalness: 0.1
    });
    
    this.banners = [];
    for (let i = 0; i < bannerCount; i++) {
      const banner = new THREE.Mesh(bannerGeo, bannerMat);
      banner.castShadow = false;
      
      const theta = (i / bannerCount) * Math.PI * 2;
      const radius = 80 + i * 10;
      banner.position.set(
        Math.cos(theta) * radius,
        2,
        Math.sin(theta) * radius
      );
      banner.rotation.y = theta;
      banner.rotation.x = rand(-0.3, 0.3);
      
      // Wind animation uniform will be shared
      this.scene.add(banner);
      this.banners.push(banner);
    }
  }

  _initTrees() {
    // Dry trees scattered across field
    const treeCount = 50;
    const treeGeo = new THREE.Group();
    
    // Tree trunk
    const trunkGeo = new THREE.CylinderGeometry(0.3, 0.8, 6, 12);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.7 });
    
    // Tree canopy - use many small spheres for foliage
    const leafGeo = new THREE.SphereGeometry(0.6, 12, 12);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x5a7a3a, roughness: 0.4 });
    
    for (let i = 0; i < treeCount; i++) {
      const tree = new THREE.Group();
      
      // Trunk
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 3;
      tree.add(trunk);
      
      // Canopy - 8 leaves arranged in a circle
      for (let j = 0; j < 8; j++) {
        const angle = (j / 8) * Math.PI * 2;
        const leafDist = 2.5;
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.position.set(
          Math.cos(angle) * leafDist,
          Math.sin(angle) * leafDist * 0.5 + 3.5,
          Math.sin(angle) * leafDist * 0.5
        );
        leaf.scale.setScalar(1 + rand(0, 0.3));
        tree.add(leaf);
      }
      
      // Position tree
      const theta = rand(0, Math.PI * 2);
      const radius = 50 + rand(0, 100);
      tree.position.set(
        Math.cos(theta) * radius,
        0,
        Math.sin(theta) * radius
      );
      tree.rotation.y = rand(0, Math.PI * 2);
      tree.scale.setScalar(0.7 + rand(0, 0.3));
      
      this.scene.add(tree);
    }
  }

  _initShrine() {
    // Ruined shrine with eternal flame
    const shrineGeo = new THREE.Group();
    
    // Base
    const baseGeo = new THREE.BoxGeometry(8, 0.5, 8);
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 0.8 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = 0.25;
    shrine.add(base);
    
    // Pillars
    const pillarGeo = new THREE.CylinderGeometry(0.4, 0.4, 4, 16);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x8b7355, roughness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2;
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(Math.cos(angle) * 3, 2, Math.sin(angle) * 3);
      pillar.rotation.y = angle;
      shrine.add(pillar);
    }
    
    // Eternal flame
    const flameGeo = new THREE.SphereGeometry(0.5, 16, 16);
    const flameMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xff6b35) }
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPosition;
        void main() {
          vWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vWorldPosition;
        void main() {
          float intensity = sin(uTime * 3.0) * 0.5 + 0.5;
          vec3 color = uColor.rgb * intensity;
          gl_FragColor = vec4(color, 1.0);
        }
      `
    });
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(0, 2.5, 0);
    shrine.add(flame);
    
    // Flame light
    const flameLight = new THREE.PointLight(0xff6b35, 0.8, 5);
    flame.add(flameLight);
    
    shrine.position.set(0, 0, -50);
    shrine.scale.setScalar(1.5);
    this.scene.add(shrine);
    this.shrine = shrine;
  }

  _initArmies() {
    // Two distant instanced armies with standards
    const armyCount = 200;
    
    // Army A (left side) - blue flags
    const armyAGeo = new THREE.PlaneGeometry(0.5, 1.0);
    const armyAMat = new THREE.MeshStandardMaterial({ color: 0x3a5a7c, roughness: 0.8 });
    const armyA = new THREE.InstancedMesh(armyAGeo, armyAMat, armyCount);
    this.scene.add(armyA);
    
    // Army B (right side) - red flags
    const armyBGeo = new THREE.PlaneGeometry(0.5, 1.0);
    const armyBMat = new THREE.MeshStandardMaterial({ color: 0x8b3a3a, roughness: 0.8 });
    const armyB = new THREE.InstancedMesh(armyBGeo, armyBMat, armyCount);
    this.scene.add(armyB);
    
    // Position armies
    for (let i = 0; i < armyCount; i++) {
      // Army A - left side
      const thetaA = (i / armyCount) * Math.PI * 2 + Math.PI / 4;
      const rA = 60 + (i % 50) * 3;
      armyA.setMatrixAt(i, this._makeMatrix(Math.cos(thetaA) * rA, 0, Math.sin(thetaA) * rA, 0));
      armyA.instanceColor.setXYZ(i, 0.2, 0.4, 0.6);
      
      // Army B - right side
      const thetaB = (i / armyCount) * Math.PI * 2 - Math.PI / 4;
      const rB = 60 + (i % 50) * 3;
      armyB.setMatrixAt(i, this._makeMatrix(Math.cos(thetaB) * rB, 0, Math.sin(thetaB) * rB, 0));
      armyB.instanceColor.setXYZ(i, 0.5, 0.2, 0.2);
    }
    
    this.armies = { a: armyA, b: armyB };
  }

  _makeMatrix(x, y, z, rY) {
    const m = new THREE.Matrix4();
    m.setPosition(x, y, z);
    m.rotateY(rY);
    return m;
  }

  _initBirds() {
    // Circling kite birds
    const birdCount = 20;
    const birdGeo = new THREE.Group();
    
    const bodyGeo = new THREE.SphereGeometry(0.15, 8, 8);
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.9 });
    
    const wingGeo = new THREE.BoxGeometry(0.3, 0.05, 0.1);
    const wingMat = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.8 });
    
    for (let i = 0; i < birdCount; i++) {
      const bird = new THREE.Group();
      
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      bird.add(body);
      
      const wing = new THREE.Mesh(wingGeo, wingMat);
      wing.position.set(0.2, 0, 0);
      bird.add(wing);
      
      const theta = (i / birdCount) * Math.PI * 2;
      const radius = 40 + i * 2;
      bird.position.set(Math.cos(theta) * radius, 5, Math.sin(theta) * radius);
      bird.rotation.y = theta + Math.PI / 2;
      
      this.scene.add(bird);
      bird.userData = { radius, theta, speed: 0.01 * (i % 2 === 0 ? 1 : -1) };
    }
  }

  update(time, gust) {
    // Update sky
    if (this.sky && this.sky.material?.uniforms?.uTime) {
      this.sky.material.uniforms.uTime.value = time;
    }
    
    // Update grass wind
    if (this.grass && this.grass.material?.uniforms?.uTime) {
      this.grass.material.uniforms.uTime.value = time;
      this.grass.material.uniforms.uGust.value = gust;
    }
    
    // Update banners
    if (this.banners) {
      this.banners.forEach((banner, i) => {
        banner.rotation.z = Math.sin(time * 2 + i) * 0.1;
      });
    }
    
    // Update dust
    if (this.dust && this.dust.material?.uniforms?.uTime) {
      this.dust.material.uniforms.uTime.value = time;
    }
    
    // Update armies subtle animation
    if (this.armies?.a) {
      this.armies.a.instanceMatrix.needsUpdate = true;
    }
    if (this.armies?.b) {
      this.armies.b.instanceMatrix.needsUpdate = true;
    }
    
    // Update birds
    if (this.scene.children) {
      for (const obj of this.scene.children) {
        if (obj.userData && obj.userData.speed !== undefined) {
          obj.userData.theta += obj.userData.speed;
          obj.position.set(
            Math.cos(obj.userData.theta) * obj.userData.radius,
            5,
            Math.sin(obj.userData.theta) * obj.userData.radius
          );
        }
      }
    }
  }
}

// Static height helper for external use
export const groundHeight = (x, z) => {
  // Simple height lookup - in production would use terrain data
  return 0;
};

// Environment update loop (called per frame)
export const updateEnvironment = (time, gust) => {
  // Update sky, particles, etc.
};
