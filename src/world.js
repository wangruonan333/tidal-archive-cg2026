import { FacadeMirror } from './glazing.js';
import { section } from './section.js';
import { Harbor } from './harbor.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { WaterSystem } from './water.js';
import { buildTown } from './town.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { GRID, EXTENT, HALF, landmarks, noise } from './hydrology.js';

const C = THREE;
const v3 = (x, y, z) => new C.Vector3(x, y, z);
const TAU = Math.PI * 2;
const clamp = C.MathUtils.clamp;
const noiseGLSL = `
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return n2(p)*.57+n2(p*2.03)*.28+n2(p*4.07)*.15;}
`;

export class World {
  constructor(canvas, model) {
    this.model = model;
    this.canvas = canvas;
    this.scene = new C.Scene();
    this.scene.fog = new C.FogExp2('#bfccd0', 0.0025);
    this.renderer = new C.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.pixelRatioFor(window.innerWidth, window.innerHeight));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = C.PCFSoftShadowMap;
    this.renderer.toneMapping = C.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.82;
    this.renderer.outputColorSpace = C.SRGBColorSpace;
    this.camera = new C.PerspectiveCamera(42, 1, 0.1, 360);
    this.camera.position.set(36, 29, 43);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 91;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI * 0.478;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.7;
    this.controls.rotateSpeed = 0.55;
    this.controls.mouseButtons = { LEFT: C.MOUSE.ROTATE, MIDDLE: C.MOUSE.DOLLY, RIGHT: C.MOUSE.PAN };
    this.controls.touches = { ONE: C.TOUCH.ROTATE, TWO: C.TOUCH.DOLLY_PAN };
    this.controls.addEventListener('start', () => {
      this.focusTween = null;
    });
    this.time = 0;
    this.completed = false;
    this.recovered = [false, false, false];
    this.landmarkGroups = [];
    this.rotators = [];
    this.beams = [];
    this.focusTween = null;
    this.hit = null;
    this.revealTimes = [-1, -1, -1];
    this.compositionFocus = -1;
    this.simTexture = new C.DataTexture(model.data, GRID, GRID, C.RGBAFormat, C.FloatType);
    this.simTexture.minFilter = this.simTexture.magFilter = C.LinearFilter;
    this.simTexture.needsUpdate = true;
    this.baseTexture = new C.DataTexture(model.baseData, GRID, GRID, C.RGBAFormat, C.FloatType);
    this.baseTexture.minFilter = this.baseTexture.magFilter = C.LinearFilter;
    this.baseTexture.needsUpdate = true;
    this.dockLight = { value: 0 };
    this.chart = { value: 0 };
    this.uniforms = { uTime: { value: 0 }, uSim: { value: this.simTexture }, uAwake: { value: 0 } };
    this.setupSky();
    this.setupLights();
    this.setupTerrain();
    this.setupOcean();
    this.setupArchitecture();
    this.setupNature();
    this.setupParticles();
    this.setupBrush();
    this.setupFlow();
    const sceneTarget = new C.WebGLRenderTarget(1, 1, {
      type: C.HalfFloatType,
      samples: Math.min(4, this.renderer.capabilities.maxSamples),
    });
    this.composer = new EffectComposer(this.renderer, sceneTarget);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Reuse the opaque depth captured for refraction. AO operates only on
    // real masonry, never on the sky or the ocean surface.
    this.contactAO = new GTAOPass(
      this.scene,
      this.camera,
      512,
      512,
      undefined,
      { radius: 0.7, thickness: 0.75, distanceFallOff: 1.6, scale: 0.85, samples: 8 },
      { radius: 5, samples: 8, rings: 2 },
    );
    this.contactAO.setGBuffer(this.waterSystem.opaque.depthTexture);
    this.contactAO.blendIntensity = 0.68;
    this.composer.addPass(this.contactAO);
    this.composer.addPass(new OutputPass());
    this.ray = new C.Raycaster();
    this.pointer = new C.Vector2();
    this.interactive = [];
    this.harbor = new Harbor(this);
    this.facadeMirror = new FacadeMirror(this);
    this.trace = section(this);
    this.resize();
    this.captureArchitectureLight();
  }
  setupSky() {
    // One solar direction drives the visible solar disk, direct shadows and water BRDF.
    this.lightMode = 'afternoon';
    this.sunDirection = new C.Vector3(-0.68, 0.42, -0.57).normalize();
    this.sunColor = new C.Color('#ffe4ba');
    const sky = new Sky();
    sky.scale.setScalar(450000);
    sky.material.uniforms.turbidity.value = 2.2;
    sky.material.uniforms.rayleigh.value = 1.6;
    sky.material.uniforms.mieCoefficient.value = 0.003;
    sky.material.uniforms.mieDirectionalG.value = 0.8;
    sky.material.uniforms.sunPosition.value.copy(this.sunDirection).multiplyScalar(450000);
    sky.material.uniforms.uSolarDisk = { value: 1 };
    sky.material.fragmentShader = 'uniform float uSolarDisk;\n' + sky.material.fragmentShader;
    sky.material.fragmentShader = sky.material.fragmentShader.replace(
      '( vSunE * 19000.0 * Fex ) * sundisk',
      '( vSunE * 19000.0 * Fex ) * sundisk * uSolarDisk',
    );
    sky.material.fragmentShader = sky.material.fragmentShader
      .replace(
        /const float sunAngularDiameterCos = [^;]+;/,
        'const float sunAngularDiameterCos = 0.99998917;',
      )
      .replace('sunAngularDiameterCos + 0.00002', 'sunAngularDiameterCos + 0.000001');
    sky.material.uniforms.uNight = { value: 0 };
    sky.material.fragmentShader =
      'uniform float uNight;\n' +
      sky.material.fragmentShader.replace(
        'gl_FragColor = vec4( retColor, 1.0 );',
        `
      float h=max(0.,direction.y);
      vec3 dusk=mix(vec3(.37,.18,.125),vec3(.056,.125,.255),smoothstep(-.04,.15,h));
      dusk=mix(dusk,vec3(.007,.019,.085),smoothstep(.08,.58,h));
      dusk+=vec3(1.4,.52,.16)*pow(max(0.,dot(direction,normalize(vec3(-.53,.02,-.85)))),28.)*exp(-h*13.);
      gl_FragColor=vec4(mix(retColor,dusk,uNight),1.);`,
      );
    sky.renderOrder = -1000;
    sky.material.depthTest = false;
    this.sky = sky;
    this.scene.add(sky);
    // Sample the same atmospheric sky for ambient light and distant water reflections.
    // Exclude the solar disk here: the finite sun lobe is integrated separately.
    const environmentScene = new C.Scene(),
      environmentSky = sky.clone();
    environmentSky.material = sky.material.clone();
    environmentSky.material.uniforms = C.UniformsUtils.clone(sky.material.uniforms);
    environmentSky.material.uniforms.uSolarDisk.value = 0;
    environmentScene.add(environmentSky);
    this.skyCube = new C.WebGLCubeRenderTarget(256, { type: C.HalfFloatType });
    new C.CubeCamera(0.1, 500000, this.skyCube).update(this.renderer, environmentScene);
    const pmrem = new C.PMREMGenerator(this.renderer);
    this.environmentTarget = pmrem.fromCubemap(this.skyCube.texture);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.36;
    pmrem.dispose();
    environmentSky.material.dispose();
  }
  setupLights() {
    this.sunLight = new C.DirectionalLight(this.sunColor, 3.0);
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(4096, 4096);
    Object.assign(this.sunLight.shadow.camera, {
      left: -28,
      right: 28,
      top: 28,
      bottom: -28,
      near: 1,
      far: 160,
    });
    this.sunLight.shadow.normalBias = 0.012;
    this.sunLight.shadow.bias = -0.00015;
    this.sunLight.shadow.radius = 2;
    this.scene.add(this.sunLight);
    this.skyFill = new C.HemisphereLight('#b6cce0', '#a28a63', 0.38);
    this.scene.add(this.skyFill);
  }
  setLighting(mode) {
    const night = mode === 'blue';
    this.harbor.night.value = night ? 1 : 0;
    this.sky.material.uniforms.uNight.value = night ? 1 : 0;
    this.scene.environmentIntensity = night ? 0.19 : 0.36;
    this.scene.fog.color.set(night ? '#5b7897' : '#bfd7dc');
    this.scene.fog.density = night ? 0.008 : 0.0068;
    this.skyFill.groundColor.set(night ? '#714653' : '#a28a63');
    const presets = {
      blue: {
        dir: [-0.51, 0.23, -0.84],
        sun: '#ffb375',
        intensity: 1.34,
        sky: '#94bfff',
        fill: 0.64,
        exposure: 1.08,
        turbidity: 3,
      },
      afternoon: {
        dir: [-0.68, 0.42, -0.57],
        sun: '#ffe4ba',
        intensity: 3,
        sky: '#b6cce0',
        fill: 0.38,
        exposure: 0.82,
        turbidity: 2.4,
      },
      noon: {
        dir: [-0.34, 0.84, -0.42],
        sun: '#fff7e7',
        intensity: 3.25,
        sky: '#c3d8ed',
        fill: 0.45,
        exposure: 0.78,
        turbidity: 2.0,
      },
      sunset: {
        dir: [-0.8, 0.22, -0.48],
        sun: '#ffb263',
        intensity: 3.2,
        sky: '#a6bdd5',
        fill: 0.3,
        exposure: 0.89,
        turbidity: 3.2,
      },
    };
    const p = presets[mode] || presets.afternoon;
    this.lightMode = mode;
    this.sunDirection.set(...p.dir).normalize();
    this.sunColor.set(p.sun);
    this.sunLight.color.copy(this.sunColor);
    this.sunLight.intensity = p.intensity;
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(75);
    this.sunLight.updateMatrixWorld();
    this.sunLight.shadow.needsUpdate = true;
    this.skyFill.color.set(p.sky);
    this.skyFill.intensity = p.fill;
    this.renderer.toneMappingExposure = p.exposure;
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDirection).multiplyScalar(450000);
    this.sky.material.uniforms.turbidity.value = p.turbidity;
    const disk = this.sky.material.uniforms.uSolarDisk;
    disk.value = 0;
    const envScene = new C.Scene(),
      envSky = this.sky.clone();
    envScene.add(envSky);
    new C.CubeCamera(0.1, 500000, this.skyCube).update(this.renderer, envScene);
    disk.value = 1;
    this.refreshEnvironment();
    this.captureArchitectureLight();
    this.waterSystem.lastReflection = -10;
  }
  refreshEnvironment() {
    const pmrem = new C.PMREMGenerator(this.renderer),
      previous = this.environmentTarget;
    this.environmentTarget = pmrem.fromCubemap(this.skyCube.texture);
    this.scene.environment = this.environmentTarget.texture;
    previous?.dispose();
    pmrem.dispose();
  }
  captureArchitectureLight() {
    // A local filtered cubemap gives glass and metal the surrounding town,
    // while diffuse masonry continues to receive the broad sky environment.
    const hidden = [
        this.waterSystem.ocean,
        this.waterSystem.puddles,
        this.brush,
        this.spray,
        this.rainPoints,
        this.flowArrows,
        ...this.beams.map((b) => b.userData.ground),
      ].filter(Boolean),
      visibility = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    const disk = this.sky.material.uniforms.uSolarDisk,
      old = disk.value;
    disk.value = 0;
    this.architectureCube ??= new C.WebGLCubeRenderTarget(256, { type: C.HalfFloatType });
    const camera = new C.CubeCamera(0.1, 500000, this.architectureCube);
    camera.position.set(0, 5.4, 0);
    const gl = this.cityMaterials.glass.uniforms,
      pool = this.cityMaterials.pool.uniforms;
    gl.city.value = pool.city.value = this.skyCube.texture;
    gl.planar.value = null;
    camera.update(this.renderer, this.scene);
    gl.city.value = pool.city.value = this.architectureCube.texture;
    const pmrem = new C.PMREMGenerator(this.renderer),
      oldTarget = this.architectureEnvironment;
    this.architectureEnvironment = pmrem.fromCubemap(this.architectureCube.texture);
    for (const key of ['copper', 'bronze'])
      if (this.cityMaterials[key]) {
        this.cityMaterials[key].envMap = this.architectureEnvironment.texture;
        this.cityMaterials[key].needsUpdate = true;
      }
    oldTarget?.dispose();
    pmrem.dispose();
    disk.value = old;
    hidden.forEach((o, i) => (o.visible = visibility[i]));
  }
  setupTerrain() {
    const positions = new Float32Array(GRID * GRID * 3),
      uv = new Float32Array(GRID * GRID * 2),
      ids = [];
    for (let j = 0; j < GRID; j++)
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        positions[k * 3] = this.model.pos(i);
        positions[k * 3 + 1] = this.model.h[k];
        positions[k * 3 + 2] = this.model.pos(j);
        uv[k * 2] = i / (GRID - 1);
        uv[k * 2 + 1] = j / (GRID - 1);
        if (i < GRID - 1 && j < GRID - 1 && Math.hypot(this.model.pos(i), this.model.pos(j)) < 19.12) {
          const a = k,
            b = k + 1,
            c = k + GRID,
            d = c + 1;
          ids.push(a, c, b, b, c, d);
        }
      }
    const geo = new C.BufferGeometry();
    geo.setAttribute('position', new C.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new C.BufferAttribute(uv, 2));
    geo.setIndex(ids);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    // Permanent paving is an independent, horizontal mesh. Only the brown
    // sediment mesh deforms; the tile pattern never rides on the moving silt.
    const pavementGeometry = new C.CircleGeometry(19.14, 192);
    pavementGeometry.rotateX(-Math.PI / 2);
    pavementGeometry.translate(0, 1.02, 0);
    const worldPosition = (shader) => {
      shader.vertexShader = 'varying vec3 vGroundWorld;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvGroundWorld=(modelMatrix*vec4(transformed,1.)).xyz;',
      );
    };
    const pavingMaterial = new C.MeshStandardMaterial({ color: '#c4beaa', roughness: 0.88 });
    pavingMaterial.name = 'Permanent level stone paving';
    pavingMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uSim = this.uniforms.uSim;
      shader.uniforms.uDock = this.dockLight;
      worldPosition(shader);
      shader.fragmentShader =
        'uniform sampler2D uSim;uniform float uDock;varying vec3 vGroundWorld;\n' +
        noiseGLSL +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec4 field=texture2D(uSim,(vGroundWorld.xz+21.)/42.);
        float fine=n2(vGroundWorld.xz*37.);
        vec2 cell=vGroundWorld.xz*1.6;cell.x+=mod(floor(cell.y),2.)*.5;
        vec2 f=fract(cell);float seam=1.-smoothstep(.018,.045,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
        float tile=hash21(floor(cell));vec3 stone=mix(vec3(.64,.62,.54),vec3(.76,.74,.65),tile)*(.97+fine*.055);
        diffuseColor.rgb=mix(stone,vec3(.37,.39,.35),seam*.7);
        vec2 q=vGroundWorld.xz;
        float d=min(min(distance(q,vec2(-5.,1.)),distance(q,vec2(5.,-3.))),min(distance(q,vec2(-8.,7.)),distance(q,vec2(7.,7.))));
        d=min(d,min(distance(q,vec2(3.,15.)),min(distance(q,vec2(-13.,-2.)),distance(q,vec2(11.,-9.)))));
        totalEmissiveRadiance+=uDock*diffuseColor.rgb*vec3(.83,.38,.086)*exp(-.34*d*d);
      `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=mix(.88,.30,clamp(field.b*.8+field.g,0.,1.));',
      );
    };
    this.paving = new C.Mesh(pavementGeometry, pavingMaterial);
    this.paving.receiveShadow = true;
    this.paving.castShadow = true;
    this.scene.add(this.paving);
    // Use the actual triangle height for the last thin layer. Texture sampling
    // could disagree with the displaced mesh at the brush edge.
    const sedimentClip = `if(length(vGroundWorld.xz)>19.14||vGroundWorld.y<=1.022)discard;`;
    const mat = new C.MeshStandardMaterial({ color: '#756047', roughness: 0.93, metalness: 0 });
    mat.name = 'Removable brown sediment only';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uChart = this.chart;
      shader.fragmentShader = 'uniform float uChart;\n' + shader.fragmentShader;
      shader.uniforms.uSim = this.uniforms.uSim;
      shader.uniforms.uDock = this.dockLight;
      worldPosition(shader);
      shader.fragmentShader =
        'uniform sampler2D uSim;uniform float uDock;varying vec3 vGroundWorld;\n' +
        noiseGLSL +
        shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${sedimentClip}
        vec4 field=texture2D(uSim,(vGroundWorld.xz+21.)/42.);
        float rock=fbm(vGroundWorld.xz*2.1),fine=n2(vGroundWorld.xz*37.);
        vec3 mud=mix(vec3(.29,.21,.135),vec3(.48,.37,.23),rock)*(.9+fine*.13);
        diffuseColor.rgb=mix(mud,mud*vec3(.59,.64,.67),clamp(field.b*.5+field.g*.9,0.,.7));
        float thick=max(0.,vGroundWorld.y-1.02);
        float rings=thick*4.;
        float width=clamp(fwidth(rings),.016,.42);
        float contour=1.-smoothstep(.35*width,1.2*width,abs(fract(rings+.5)-.5));
        vec3 ink=mix(vec3(.028,.29,.31),vec3(.74,.23,.05),smoothstep(.1,2.4,thick));
        diffuseColor.rgb=mix(diffuseColor.rgb,ink,uChart);
        totalEmissiveRadiance+=uChart*(.24*ink+vec3(.94,.81,.46)*contour*.95);

      `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor=mix(.93,.55,clamp(field.b*.8+field.g,0.,1.));',
      );
    };
    this.terrain = new C.Mesh(geo, mat);
    this.terrain.receiveShadow = true;
    this.terrain.castShadow = true;
    const depthMaterial = new C.MeshDepthMaterial({ depthPacking: C.RGBADepthPacking });
    depthMaterial.onBeforeCompile = (shader) => {
      // Depth shaders do not always include worldpos_vertex: inject after begin.
      shader.vertexShader = 'varying vec3 vGroundWorld;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGroundWorld=(modelMatrix*vec4(transformed,1.)).xyz;',
      );
      shader.fragmentShader = 'varying vec3 vGroundWorld;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        'void main() {\n' + sedimentClip,
      );
    };
    this.terrain.customDepthMaterial = depthMaterial;
    this.scene.add(this.terrain);
    // A masonry island plinth sits beneath the immutable paving bed.
    const cliff = new C.Mesh(
      new C.CylinderGeometry(19.15, 18.85, 1.7, 144),
      new C.MeshStandardMaterial({ color: '#aaa38e', roughness: 0.95 }),
    );
    cliff.position.y = 0.08;
    cliff.receiveShadow = true;
    cliff.castShadow = true;
    this.scene.add(cliff);
  }
  setupOcean() {
    this.waterSystem = new WaterSystem(this);
    this.localWater = this.waterSystem.puddles;
  }
  setupArchitecture() {
    buildTown(this);
  }
  makeBeam(x, y, z, index) {
    // A restrained survey outline replaces the decorative vertical light shaft.
    const marker = new C.Group();
    this.scene.add(marker);
    this.beams.push(marker);
    const ground = new C.Mesh(
      new C.TorusGeometry(2.5, 0.018, 6, 96),
      new C.MeshBasicMaterial({ color: '#f1d797', transparent: true, opacity: 0.26, depthWrite: false }),
    );
    ground.rotation.x = Math.PI / 2;
    ground.position.set(x, y + 0.08, z);
    this.scene.add(ground);
    marker.userData.ground = ground;
  }
  setupNature() {}
  setupParticles() {
    // No ambient dust, floating light points or decorative birds. Only emitted rain.
    const rainP = new Float32Array(300 * 6),
      tails = new Float32Array(600);
    for (let i = 0; i < 300; i++) {
      const a = i * 2.39996,
        r = Math.sqrt(i / 300) * 2.65;
      for (let j = 0; j < 2; j++) {
        let k = i * 2 + j;
        rainP[k * 3] = Math.cos(a) * r;
        rainP[k * 3 + 1] = ((i * 0.137) % 1) * 7;
        rainP[k * 3 + 2] = Math.sin(a) * r;
        tails[k] = j;
      }
    }
    const rg = new C.BufferGeometry();
    rg.setAttribute('position', new C.BufferAttribute(rainP, 3));
    rg.setAttribute('aTail', new C.BufferAttribute(tails, 1));
    this.rainUniforms = {
      uTime: this.uniforms.uTime,
      uOrigin: { value: v3(0, 2, 0) },
      uStrength: { value: 0 },
      uRadius: { value: 1 },
      uSim: this.uniforms.uSim,
    };
    this.rainPoints = new C.LineSegments(
      rg,
      new C.ShaderMaterial({
        name: 'Rain streaks',
        transparent: true,
        depthWrite: false,
        uniforms: this.rainUniforms,
        vertexShader: `uniform float uTime;uniform vec3 uOrigin;uniform float uRadius;uniform sampler2D uSim;attribute float aTail;varying float vFade;void main(){vec3 p=position;p.xz*=uRadius;p.xz+=uOrigin.xz;vec4 f=texture2D(uSim,(p.xz+21.)/42.);float fall=mod(p.y-uTime*12.,7.);p.y=f.r+f.g+max(.01,fall-aTail*.16);p.x+=fall*.045;vFade=(1.-fall/8.)*(1.-aTail*.65);gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
        fragmentShader: `uniform float uStrength;varying float vFade;void main(){gl_FragColor=vec4(.66,.77,.80,uStrength*vFade*.48);}`,
      }),
    );
    this.rainPoints.frustumCulled = false;
    this.scene.add(this.rainPoints);
    this.setupSpray();
  }
  setupSpray() {
    const n = 160,
      positions = new Float32Array(n * 6),
      g = new C.BufferGeometry();
    g.setAttribute('position', new C.BufferAttribute(positions, 3));
    this.spray = new C.LineSegments(
      g,
      new C.LineBasicMaterial({ color: '#c1ded9', transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.spray.frustumCulled = false;
    this.spray.visible = false;
    this.scene.add(this.spray);
  }
  updateSpray(brush, paused) {
    this.spray.visible = !!brush && !paused && ['rain', 'channel', 'pump'].includes(brush.mode);
    if (!this.spray.visible) return;
    const a = this.spray.geometry.attributes.position.array,
      m = this.model,
      t = this.time;
    for (let i = 0; i < 160; i++) {
      const angle = i * 2.399963,
        r = Math.sqrt((i * 0.6180339) % 1) * brush.radius * 0.92,
        phase = (t * 1.8 + i * 0.137) % 1,
        x = brush.x + Math.cos(angle) * r,
        z = brush.z + Math.sin(angle) * r,
        k = m.cell(x, z),
        y = m.h[k] + m.water[k] + 0.04;
      const rise = brush.mode === 'pump' ? 0.07 : Math.sin(phase * Math.PI) * (0.1 + (i % 7) * 0.035),
        dx = Math.cos(angle) * phase * 0.24,
        dz = Math.sin(angle) * phase * 0.24;
      a[i * 6] = x + dx;
      a[i * 6 + 1] = y + rise;
      a[i * 6 + 2] = z + dz;
      a[i * 6 + 3] = x + dx * 0.87;
      a[i * 6 + 4] = y + rise * 0.75;
      a[i * 6 + 5] = z + dz * 0.87;
    }
    this.spray.geometry.attributes.position.needsUpdate = true;
  }
  setupBrush() {
    const mat = new C.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: C.DoubleSide,
      uniforms: { uTime: this.uniforms.uTime, uColor: { value: new C.Color('#b6ffe4') } },
      vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 vUv;uniform float uTime;uniform vec3 uColor;void main(){vec2 p=vUv-.5;float r=length(p)*2.;float a=(1.-smoothstep(.012,.035,abs(r-.84)))*.85+(1.-smoothstep(.01,.025,abs(r-.98)))*.4;float dash=step(.3,sin(atan(p.y,p.x)*20.+uTime*.3));a*=.5+.5*dash;a+=smoothstep(.78,.0,r)*.055;gl_FragColor=vec4(uColor,a);}`,
    });
    this.brush = new C.Mesh(new C.PlaneGeometry(6.4, 6.4), mat);
    this.brush.rotation.x = -Math.PI / 2;
    this.brush.visible = false;
    this.brush.renderOrder = 8;
    this.scene.add(this.brush);
  }
  setupFlow() {
    this.showFlow = false;
    this.flowPositions = new Float32Array(600 * 18);
    const g = new C.BufferGeometry();
    g.setAttribute('position', new C.BufferAttribute(this.flowPositions, 3).setUsage(C.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.flowArrows = new C.LineSegments(
      g,
      new C.LineBasicMaterial({ color: '#d4ffd3', transparent: true, opacity: 0.78, depthWrite: false }),
    );
    this.flowArrows.frustumCulled = false;
    this.flowArrows.renderOrder = 5;
    this.scene.add(this.flowArrows);
  }
  updateFlow() {
    const m = this.model,
      h = m.h,
      w = m.water,
      p = this.flowPositions;
    let offset = 0;
    const vertex = (x, y, z) => {
      p[offset++] = x;
      p[offset++] = y;
      p[offset++] = z;
    };
    for (let j = 3; j < GRID - 3; j += 5)
      for (let i = 3; i < GRID - 3; i += 5) {
        const k = j * GRID + i;
        if (!m.mask[k] || w[k] < 0.016) continue;
        const dx = h[k - 1] + w[k - 1] - h[k + 1] - w[k + 1],
          dz = h[k - GRID] + w[k - GRID] - h[k + GRID] - w[k + GRID],
          len = Math.hypot(dx, dz);
        if (len < 0.008) continue;
        const ux = dx / len,
          uz = dz / len,
          x = m.pos(i),
          z = m.pos(j),
          y = h[k] + w[k] + 0.08;
        const tipX = x + ux * 0.58,
          tipZ = z + uz * 0.58;
        vertex(x, y, z);
        vertex(tipX, y, tipZ);
        vertex(tipX, y, tipZ);
        vertex(tipX - ux * 0.2 + uz * 0.13, y, tipZ - uz * 0.2 - ux * 0.13);
        vertex(tipX, y, tipZ);
        vertex(tipX - ux * 0.2 - uz * 0.13, y, tipZ - uz * 0.2 + ux * 0.13);
      }
    this.flowArrows.geometry.attributes.position.needsUpdate = true;
    this.flowArrows.geometry.setDrawRange(0, offset / 3);
  }
  pick(clientX, clientY) {
    const b = this.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - b.left) / b.width) * 2 - 1, (-(clientY - b.top) / b.height) * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObject(this.terrain, false)[0];
    this.hit = hit?.point || null;
    return this.hit;
  }
  setTool(tool) {
    this.controls.mouseButtons.LEFT = tool === 'view' ? C.MOUSE.ROTATE : null;
    this.controls.touches.ONE = tool === 'view' ? C.TOUCH.ROTATE : null;
    this.brush.visible = tool !== 'view' && !!this.hit;
    this.brush.material.uniforms.uColor.value.set(
      tool === 'dam' ? '#ffcd8b' : tool === 'channel' ? '#e4d7b2' : tool === 'pump' ? '#89cfff' : '#9cffe4',
    );
  }
  syncTerrain() {
    this.model.pack();
    this.simTexture.needsUpdate = true;
    const p = this.terrain.geometry.attributes.position;
    for (let k = 0; k < this.model.h.length; k++) p.setY(k, this.model.h[k]);
    p.needsUpdate = true;
    this.terrain.geometry.computeVertexNormals();
    this.terrain.geometry.computeBoundingSphere();
    if (this.showFlow) this.updateFlow();
  }
  recover(i) {
    this.recovered[i] = true;
    this.revealTimes[i] = this.time;
    this.syncTerrain();
    this.reflectionRefresh = true;
    this.beams[i].userData.ground.material.opacity = 0;
  }
  focus(i) {
    this.compositionFocus = i;
    if (this.width > 1000) {
      if (i < 0)
        this.camera.setViewOffset(this.width, this.height, this.width * 0.055, 0, this.width, this.height);
      else this.camera.setViewOffset(this.width, this.height, 0, 0, this.width, this.height);
      this.camera.updateProjectionMatrix();
    }
    const t = i === -1 ? v3(0, 3, 0) : v3(landmarks[i].x, i === 0 ? 5 : 3, landmarks[i].z);
    this.focusTween = {
      elapsed: 0,
      duration: 1.55,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: t,
      toPos: t.clone().add(i === -1 ? v3(35, 28, 41) : v3(16, 13, 22)),
    };
  }
  resetView() {
    this.focus(-1);
  }
  finish() {
    this.completed = true;
    this.reflectionRefresh = true;
    this.focus(-1);
  }
  pixelRatioFor(width, height) {
    // Supersample standard desktop displays; honor HiDPI until the pixel budget.
    // This scales the actual canvas and every postprocess target together.
    const minimum = width > 760 ? 1.5 : 1.0,
      budget = this.eco ? 1_300_000 : width > 760 ? 5_200_000 : 3_000_000;
    return Math.min(
      2.5,
      Math.max(minimum, window.devicePixelRatio || 1),
      Math.sqrt(budget / (width * height)),
    );
  }
  resize() {
    const w = window.innerWidth,
      h = window.innerHeight;
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.clearViewOffset();
    if (w > 1000) this.camera.setViewOffset(w, h, this.compositionFocus < 0 ? w * 0.055 : 0, 0, w, h);
    this.camera.updateProjectionMatrix();
    const pixelRatio = this.pixelRatioFor(w, h);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h);
    this.composer?.setPixelRatio(pixelRatio);
    this.composer?.setSize(w, h);
    this.waterSystem?.resize(w, h);
  }
  render(dt, brush, weather, paused) {
    this.dockLight.value = this.harbor.night.value;
    this.trace();
    this.harbor.update(dt);
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (this.reflectionRefresh) {
      this.reflectionRefresh = false;
      this.captureArchitectureLight();
    }
    this.uniforms.uAwake.value = C.MathUtils.damp(
      this.uniforms.uAwake.value,
      this.completed ? 1 : 0,
      1.5,
      dt,
    );

    this.brush.visible = !!this.hit && this.controls.mouseButtons.LEFT === null;
    this.brush.scale.setScalar((this.brushRadius || 3.2) / 3.2);
    const activePoint = brush || this.hit;
    if (activePoint) {
      const k = this.model.cell(activePoint.x, activePoint.z);
      this.brush.position.set(activePoint.x, this.model.h[k] + this.model.water[k] + 0.08, activePoint.z);
      if (brush) {
        this.brush.visible = true;
        this.brush.scale.setScalar(brush.radius / 3.2);
      }
    }
    this.rainUniforms.uRadius.value = (brush?.radius || this.brushRadius || 3.2) / 2.65;
    if (brush?.mode === 'rain' && !paused && weather > 0) {
      this.rainUniforms.uOrigin.value.set(brush.x, this.model.sample(brush.x, brush.z) + 0.1, brush.z);
      this.rainUniforms.uStrength.value = C.MathUtils.damp(this.rainUniforms.uStrength.value, weather, 7, dt);
    } else this.rainUniforms.uStrength.value = C.MathUtils.damp(this.rainUniforms.uStrength.value, 0, 6, dt);
    if (this.focusTween) {
      const f = this.focusTween;
      f.elapsed += dt;
      const q = clamp(f.elapsed / f.duration, 0, 1),
        e = q * q * (3 - 2 * q);
      this.camera.position.lerpVectors(f.fromPos, f.toPos, e);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, e);
      if (q === 1) this.focusTween = null;
    }
    this.flowArrows.visible = !!this.showFlow;
    for (let i = 0; i < this.beams.length; i++) {
      const l = landmarks[i],
        ground = this.beams[i].userData.ground,
        k = this.model.cell(l.x, l.z);
      ground.position.y = this.model.h[k] + this.model.water[k] + 0.06;
      ground.material.opacity =
        this.film || document.body.classList.contains('previewing') || this.completed || this.recovered[i]
          ? 0
          : i === this.selectedSite
            ? 0.35
            : 0.12;
      const s = 1 + Math.sin(this.time * 1.8) * 0.025;
      ground.scale.setScalar(i === this.selectedSite ? s : 1);
    }
    this.updateSpray(brush, paused);
    this.controls.update();
    this.waterSystem.update(dt, weather, brush, paused);
    this.facadeMirror.capture();
    this.waterSystem.capture();
    const shadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.composer.render();
    this.renderer.shadowMap.autoUpdate = shadowAuto;
  }
  reset() {
    this.harbor.travel = 0;
    this.waterSystem.reset();
    this.completed = false;
    this.recovered.fill(false);
    this.revealTimes.fill(-1);
    for (let i = 0; i < 3; i++) {
      this.beams[i].userData.ground.material.opacity = 0.2;
    }
    this.syncTerrain();
    this.resetView();
  }
  projectLandmarks() {
    return landmarks.map((l) => {
      const p = v3(l.x, this.model.sample(l.x, l.z) + 0.16, l.z).project(this.camera);
      return {
        x: (p.x * 0.5 + 0.5) * this.width,
        y: (-0.5 * p.y + 0.5) * this.height,
        visible: p.z < 1 && p.z > -1,
      };
    });
  }
}
