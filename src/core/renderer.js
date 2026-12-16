// High-quality WebGL3 renderer with WebGL2, ACES pipeline,
// physically based rendering, and simple post-processing.

import * as THREE from 'three';

export class Renderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.width = canvas.clientWidth;
    this.height = canvas.clientHeight;
    this.options = options;

    // Initialize WebGL2 renderer directly
    this._initRenderer();
    this._initScene();
    this._initCamera();
    this._initLights();
    this._initPostProcessing();

    // Resize handling
    window.addEventListener('resize', () => this._onResize());
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ 
      canvas: this.canvas,
      antialias: this.options.antialias !== false,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(this.width, this.height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESToneMapping;
    this.renderer.toneMappingExposure = 1.5;
    console.log('WebGL2 renderer initialized');
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050508);
    this.scene.fog = new THREE.FogExp2(0x050508, 0.002);
  }

  _initCamera() {
    this.camera = new THREE.PerspectiveCamera(
      75,
      this.width / this.height,
      0.1,
      2000
    );
    this.camera.position.set(0, 1.6, 8);
    this.camera.target = new THREE.Vector3(0, 0, 0);
  }

  _initLights() {
    // Ambient light
    const ambient = new THREE.AmbientLight(0x404060, 0.3);
    this.scene.add(ambient);

    // Directional sun (sunlight)
    this.sunLight = new THREE.DirectionalLight(0xffffff, 1.2);
    this.sunLight.position.set(200, 200, 100);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.bias = -0.0001;
    this.sunLight.shadow.radius = 4;
    this.scene.add(this.sunLight);

    // Sun helper
    const sunHelper = new THREE.DirectionalLightHelper(this.sunLight, 30, 0xff0000);
    this.scene.add(sunHelper);

    // Fill light
    const fillLight = new THREE.DirectionalLight(0x4a4a6a, 0.4);
    fillLight.position.set(-50, 50, -50);
    this.scene.add(fillLight);

    // Back light
    const backLight = new THREE.DirectionalLight(0x8a5a2a, 0.3);
    backLight.position.set(-100, -50, -100);
    this.scene.add(backLight);

    // Hemisphere light
    const hemiLight = new THREE.HemisphereLight(0x87ceeb, 0x2a1a0c, 0.6);
    this.scene.add(hemiLight);
  }

  _initPostProcessing() {
    // Simple post-processing: just tone mapping is handled by renderer
    // We'll add a basic shader pass for color grading if needed
    this._initGradeShader();
  }

  _initGradeShader() {
    // Simple color grading pass using a full-screen quad
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    
    this.gradeUniforms = {
      uTemperature: { value: 0 },
      uTint: { value: new THREE.Color(0xffffff) },
      uContrast: { value: 1.2 },
      uSaturation: { value: 1.1 },
      uGain: { value: 0.95 },
      uLift: { value: new THREE.Color(0x000000) },
      uGamma: { value: new THREE.Color(1, 1, 1) },
      uShadowGain: { value: 1.0 },
      uShadowOffset: { value: -0.02 },
      uHighlightGain: { value: 1.0 },
      uHighlightOffset: { value: 0.0 },
    };
    
    this.gradeMaterial = new THREE.ShaderMaterial({
      uniforms: this.gradeUniforms,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTemperature;
        uniform vec3 uTint;
        uniform float uContrast;
        uniform float uSaturation;
        uniform float uGain;
        uniform vec3 uLift;
        uniform vec3 uGamma;
        uniform float uShadowGain;
        uniform float uShadowOffset;
        uniform float uHighlightGain;
        uniform float uHighlightOffset;
        varying vec2 vUv;
        
        void main() {
          vec3 color = vec3(0.4, 0.35, 0.3);
          
          // Lift/gamma/gain
          color = mix(uLift, color, uGain);
          color = pow(color, uGamma);
          color = color * uShadowGain + uShadowOffset;
          color = pow(color, vec3(uHighlightGain));
          color = mix(color, vec3(uHighlightOffset), 0.1);
          
          // Temperature tint
          color = mix(vec3(0.95, 0.98, 1.0), color, uTemperature * 0.02);
          color *= uTint;
          
          // Contrast
          float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
          color = mix(color, vec3(lum), 1.0 - uContrast);
          
          // Saturation
          color = mix(color, vec3(dot(color, vec3(0.3309, 0.6861, 0.1687))), 1.0 - uSaturation);
          
          // Simple hit stop effect
          float hitFactor = smoothstep(0.0, 0.1, 0.0);
          color = mix(color, vec3(0.5), hitFactor * 0.1);
          
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });
    
    this.gradeMesh = new THREE.Mesh(quadGeo, this.gradeMaterial);
    this.gradeMesh.position.z = -1;
    this.scene.add(this.gradeMesh);
  }

  _onResize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height);
    this.gradeMaterial.uniforms.uShadowOffset.value = -this.width / 2000;
  }

  setScene(scene) {
    this.scene = scene;
    if (this.gradeMesh) {
      this.gradeMesh.visible = scene !== null;
    }
  }

  render(time) {
    this.renderer.render(this.scene, this.camera);
    
    // Render grade shader (simple color grading)
    this.gradeMaterial.uniforms.uTemperature.value = Math.sin(time * 0.5) * 0.1;
    this.gradeMesh.visible = true;
    this.renderer.render(this.scene, this.camera);
    this.gradeMesh.visible = false;
  }

  dispose() {
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}
