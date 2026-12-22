import * as C from 'three';
import { GRID, EXTENT, HALF, landmarks } from './hydrology.js';

// Water is shaded in linear HDR. The opaque scene is captured before water for
// depth-tested refraction / SSR; separate mirrored cameras supply offscreen geometry.
const GLSL = /* glsl */ `
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1)),f.x),f.y);}
uniform float uTime;
uniform sampler2D uScene,uDepth,uMirror,uSim,uRipple;
uniform sampler2D uMirrorDepth,uSunShadow;
uniform samplerCube uSky;
uniform vec2 uResolution;
uniform mat4 uMirrorMatrix,uProjection,uInverseProjection,uCameraWorld,uMirrorInverseProjection,uMirrorCameraWorld,uShadowMatrix;
uniform vec3 uSunDirection,uSunColor;
uniform vec4 uRain;
uniform vec3 uBoat;uniform float uFacade,uPort,uShip,uNight,uRainIntensity,uPlane,uOcean;
varying vec3 vWorld;
varying vec3 vView;
varying vec4 vMirror;
varying float vWaterDepth;
#include <packing>

vec3 viewPosition(vec2 uv,float depth){vec4 p=uInverseProjection*vec4(uv*2.-1.,depth*2.-1.,1.);return p.xyz/p.w;}
vec2 worldUV(vec2 p){return (p+21.)/42.;}
// Deep-water dispersion. Integrate slope directly and filter each frequency
// over the pixel footprint before evaluating the specular lobe.
vec2 swell(vec2 p,vec2 k,float a,float t,float px){
  float n=length(k),phase=dot(k,p)-sqrt(9.81*n)*t;
  return k*(a/n)*(cos(phase)+.16*cos(phase*2.))*exp(-.13*n*n*px*px);
}
vec2 waterSlope(vec2 p,float px){
  float t=uTime*.73;
  if(uOcean<.5){
    vec2 e=vec2(.17,0.);
    vec2 rip=vec2(texture2D(uRipple,worldUV(p+e)).r-texture2D(uRipple,worldUV(p-e)).r,
                  texture2D(uRipple,worldUV(p+e.yx)).r-texture2D(uRipple,worldUV(p-e.yx)).r)/.34;
    return rip*1.8+swell(p,vec2(4.,9.),.008,t,px)+swell(p,vec2(14.,-6.),.006,t,px)+swell(p,vec2(-9.,24.),.004,t,px);
  }
  vec2 q=p+.82*vec2(noise2(p*.19+t*.039),noise2(p*.16-t*.067))+.31*vec2(noise2(p*.63-t*.22),noise2(p*.8+t*.12));
  vec2 g=swell(q,vec2(.59,1.13),.037,t,px)+swell(q,vec2(-1.14,1.59),.035,t,px)
        +swell(q,vec2(1.1,2.65),.036,t,px)+swell(q,vec2(3.13,-.82),.022,t,px)
        +swell(q,vec2(-.86,4.8),.039,t,px)+swell(q,vec2(3.1,5.7),.038,t,px);
  q+=.49*g;
  vec2 fine=swell(q,vec2(-3.72,7.16),.03,t,px)+swell(q,vec2(1.9,10.91),.038,t,px)
           +swell(q,vec2(8.9,12.3),.034,t,px)+swell(q,vec2(-5.7,17.6),.035,t,px)
           +swell(q,vec2(6.,23.4),.031,t,px)+swell(q,vec2(-21.,28.),.026,t,px)
           +swell(q,vec2(14.6,39.2),.026,t,px)+swell(q,vec2(-6.,61.),.02,t,px)
           +swell(q,vec2(32.,79.),.017,t,px);
  return g*(.62+.69*noise2(p*.32-t*.055))+fine*(.43+noise2(p*.49-t*.27));
}
vec3 lamp(vec3 pos, vec3 ray, float intensity){
  vec3 toLight=pos-vWorld;
  float l2=dot(toLight,toLight);
  float a=1.-max(dot(normalize(toLight),ray),0.);
  return vec3(1.,.39,.087)*intensity*(4.*exp(-a*410.)+.45*exp(-a*56.))/(1.+.057*l2);
}
vec3 skyColor(vec3 d){
  return textureCube(uSky,normalize(d)).rgb;
}
float surfaceAt(vec2 p){
  if(any(lessThan(p,vec2(-21.)))||any(greaterThan(p,vec2(21.))))return -.7;
  vec4 f=texture2D(uSim,worldUV(p));
  return f.g>.012?max(-.7,f.r+f.g):-.7;
}
bool aboveWater(vec3 hit){
  return hit.y>surfaceAt(hit.xz)+.035;
}
float sunVisibility(){
  vec4 s=uShadowMatrix*vec4(vWorld+vec3(0.,.025,0.),1.);s.xyz/=s.w;
  if(s.z>1.||any(lessThan(s.xy,vec2(0.)))||any(greaterThan(s.xy,vec2(1.))))return 1.;
  float sum=0.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    float depth=unpackRGBAToDepth(texture2D(uSunShadow,s.xy+vec2(float(i),float(j))/4096.));
    sum+=step(s.z-.0007,depth);
  }
  return sum/9.;
}
vec4 screenReflection(vec3 origin,vec3 dir){
  if(uOcean>.5)return vec4(0.);
  float distanceAlong=.12;vec3 prev=origin;
  for(int i=0;i<24;i++){
    distanceAlong+=.13+float(i)*.045;
    vec3 point=origin+dir*distanceAlong;
    vec4 clip=uProjection*vec4(point,1.);
    if(clip.w<=0.)break;
    vec2 uv=clip.xy/clip.w*.5+.5;
    if(any(lessThan(uv,vec2(.008)))||any(greaterThan(uv,vec2(.992))))break;
    float depth=texture2D(uDepth,uv).r;
    vec3 scenePoint=viewPosition(uv,depth);
    float delta=scenePoint.z-point.z;
    if(depth<.9999&&delta>0.&&delta<.45+distanceAlong*.025&&distanceAlong>.4){
      // Binary refinement reduces blocky silhouettes on reflected columns.
      vec3 low=prev,high=point;
      for(int j=0;j<4;j++){
        vec3 mid=(low+high)*.5;vec4 c=uProjection*vec4(mid,1.);vec2 st=c.xy/c.w*.5+.5;
        float zd=viewPosition(st,texture2D(uDepth,st).r).z;
        if(zd>mid.z)high=mid;else low=mid;
      }
      vec4 hit=uProjection*vec4((low+high)*.5,1.);uv=hit.xy/hit.w*.5+.5;
      float edge=smoothstep(0.,.07,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)));
      vec3 hitWorld=(uCameraWorld*vec4(viewPosition(uv,texture2D(uDepth,uv).r),1.)).xyz;
      // The refracted bottom is not a reflected object. Reject geometry under
      // either the local ray-origin surface or the water at the hit location.
      if(hitWorld.y<=vWorld.y+.035||!aboveWater(hitWorld))return vec4(0.);
      return vec4(texture2D(uScene,uv).rgb,edge*.88);
    }
    prev=point;
  }
  return vec4(0.);
}
void main(){
  vec2 uv=gl_FragCoord.xy/uResolution;
  vec4 field=texture2D(uSim,worldUV(vWorld.xz));
  if(uOcean<.5&&(field.g<.008||length(vWorld.xz)>20.4||vWorld.y<field.r+.002))discard;
  vec3 eye=normalize(cameraPosition-vWorld);
  // dFdx/dFdy describes the actual surface. Fine normal perturbations stay small.
  vec3 geometric=normalize(cross(dFdx(vWorld),dFdy(vWorld)));
  if(geometric.y<0.)geometric=-geometric;
  geometric=normalize(mix(vec3(0.,1.,0.),geometric,uOcean>.5?.49:.12));
  vec2 p=vWorld.xz;
  float pxWidth=max(length(dFdx(p)),length(dFdy(p)));
  vec2 slope=waterSlope(p,pxWidth);
  vec2 d=p-uBoat.xy;
  float yaw=atan(32./29.*clamp((uBoat.y-23.4)/29.,0.,1.));
  vec2 side=vec2(cos(yaw),-sin(yaw)),aft=vec2(-side.y,side.x);
  vec2 local=vec2(dot(side,d),dot(aft,d));
  float trail=max(local.y,0.), path=abs(local.x)-.35*trail-.37;
  float broken=noise2(p*3.+vec2(uTime*.36,-uTime*.28));
  float wash=uBoat.z*smoothstep(-1.8,.6,local.y)*(1.-smoothstep(1.,13.,trail));
  float flank=exp(-abs(path)*3.3/(1.+trail*.15));
  float churn=exp(-local.x*local.x/(.17+trail*.22))*smoothstep(.75,2.1,trail);
  float wake=wash*(flank+churn*.66);
  if(uOcean>.5)slope+=wake*(side*sign(local.x)*.18*sin(17.*path-broken*4.)+aft*(broken-.5)*.29);
  vec3 normal=normalize(geometric+vec3(-slope.x,0.,-slope.y));
  vec3 normalView=normalize((viewMatrix*vec4(normal,0.)).xyz);
  float ndv=clamp(dot(normal,eye),0.,1.);
  // Schlick with air/water IOR 1.333: F0 = 0.02037 (not a metallic mirror).
  float fresnel=.02037+.97963*pow(1.-ndv,5.);
  if(uFacade>.5){
    vec3 water=mix(vec3(.005,.118,.137)*(1.-uNight*.85),skyColor(reflect(-eye,normal)),fresnel);
    gl_FragColor=vec4(water,1.);
    return;
  }
  float sceneDepth=texture2D(uDepth,uv).r;
  vec3 behind=viewPosition(uv,sceneDepth);
  float thickness=clamp(length(behind-vView),0.,60.);
  // Trace a refracted ray to the approximate depth of the submerged object.
  vec3 T=refract(normalize(vView),normalView,1./1.333);
  vec3 pt=vView+T*min(thickness,uOcean>.5?1.6:.55);
  vec4 clip=uProjection*vec4(pt,1.);
  vec2 refractUV=mix(uv,clip.xy/clip.w*.5+.5,.62);
  vec3 rp=viewPosition(refractUV,texture2D(uDepth,refractUV).r);
  if(rp.z>vView.z+.01 || any(greaterThan(abs(refractUV-.5),vec2(.499))))refractUV=uv;
  else thickness=min(length(rp-vView),60.);
  vec3 bottom=texture2D(uScene,refractUV).rgb;
  float dist=length(p)-19.55;
  float shallows=exp(-max(dist,0.)*.155);
  float sun=sunVisibility();
  vec3 absorption=uOcean>.5?vec3(.48,.245,.195):vec3(.68,.41,.28);
  vec3 transmittance=exp(-absorption*thickness);
  vec3 scatter=mix(vec3(.004,.047,.076),vec3(.015,.222,.191),shallows*(.63+.37*noise2(p*.51)));
  scatter*=mix(.68,1.,sun)*(.84+.16*noise2(p*.28+uTime*.06));
  scatter=mix(scatter,scatter*vec3(.17,.21,.36)+vec3(.001,.003,.009),uNight);
  if(uOcean<.5)scatter=vec3(.055,.082,.058)*mix(1.,.18,uNight);
  vec3 transmitted=bottom*transmittance+scatter*(1.-transmittance);
  vec3 reflectDir=reflect(-eye,normal);
  vec3 reflected=skyColor(reflectDir);
  vec2 mirrorUV=vMirror.xy/vMirror.w;
  // Project the change in outgoing direction into the reflected camera.
  // Short rays at contact points must move less than distant reflections.
  vec3 baseRay=reflect(-eye,vec3(0.,1.,0.));
  vec4 delta=uMirrorMatrix*vec4(reflectDir-baseRay,0.);
  float reach=uOcean>.5?min(4.8,.36*length(cameraPosition-vWorld)):.48;
  float rawDepth=texture2D(uMirrorDepth,mirrorUV).r;
  if(rawDepth<.99999){
    vec4 a=uMirrorInverseProjection*vec4(mirrorUV*2.-1.,rawDepth*2.-1.,1.);
    vec3 hp=(uMirrorCameraWorld*vec4(a.xyz/a.w,1.)).xyz;
    reach=min(reach,.095+.82*length(hp-vWorld));
  }
  vec4 displaced=vMirror+delta*reach;
  mirrorUV=displaced.xy/displaced.w;
  float inMirror=step(0.,mirrorUV.x)*step(0.,mirrorUV.y)*step(mirrorUV.x,1.)*step(mirrorUV.y,1.);
  // The finite reflection frustum must not leave a black strip at the horizon.
  // Beyond nearby geometry, fade into the same analytic sky used by the backdrop.
  float planeAgreement=uOcean>.5?1.-smoothstep(45.,115.,length(vWorld.xz)):1.-smoothstep(.22,1.8,abs(vWorld.y-uPlane));
  vec2 px=1./uResolution;
  vec3 mirror=texture2D(uMirror,clamp(mirrorUV,vec2(.002),vec2(.998))).rgb;
  mirror=mirror*.6+(texture2D(uMirror,mirrorUV+px).rgb+texture2D(uMirror,mirrorUV-px).rgb)*.2;
  float reflectedDepth=texture2D(uMirrorDepth,clamp(mirrorUV,vec2(.002),vec2(.998))).r;
  if(reflectedDepth<.99999){
    vec4 hit=uMirrorInverseProjection*vec4(mirrorUV*2.-1.,reflectedDepth*2.-1.,1.);hit/=hit.w;
    vec3 hitWorld=(uMirrorCameraWorld*hit).xyz;
    if(hitWorld.y<=vWorld.y+.035||!aboveWater(hitWorld)){inMirror=0.;}
  }
  else inMirror=0.;
  float feather=smoothstep(0.,.036,min(min(mirrorUV.x,mirrorUV.y),min(1.-mirrorUV.x,1.-mirrorUV.y)));
  reflected=mix(reflected,mirror,inMirror*planeAgreement*feather);
  vec3 reflectedView=reflect(normalize(vView),normalView);
  vec4 ssr=screenReflection(vView+normalView*.06,reflectedView);
  reflected=mix(reflected,ssr.rgb,ssr.a);
  vec3 color=mix(transmitted,reflected,fresnel);
  // Restrained sun glint; no emissive foam painted over every puddle.
  vec3 lightDir=uSunDirection,halfVector=normalize(lightDir+eye);
  // Filter the microfacet lobe by the subpixel normal variance. This suppresses
  // aliasing without painting a static light stripe across the sea.
  float roughness=uOcean>.5?.155:.10;
  float variance=max(dot(dFdx(normal),dFdx(normal)),dot(dFdy(normal),dFdy(normal)));
  float a2=max(pow(roughness,4.),variance*.45);float nh=max(0.,dot(normal,halfVector));
  float denom=nh*nh*(a2-1.)+1.;
  float D=a2/(3.14159265*denom*denom);
  float k=roughness*roughness*.5;
  float nv=max(.02,ndv),nl=max(.0,dot(normal,lightDir));
  float G=(nv/(nv*(1.-k)+k))*(nl/(nl*(1.-k)+k));
  float F=.02037+.97963*pow(1.-max(0.,dot(halfVector,eye)),5.);
  color+=uSunColor*(D*G*F/max(.01,4.*nv*nl))*nl*mix(1.48,.12,uNight)*sun;
  if(uOcean>.5){
    float drift=noise2(p*1.76+normal.xz*1.5+uTime*.22);
    float grain=noise2(p*17.+3.*slope+vec2(0.,-uTime*.65));
    float fizz=grain*.39+broken*.26+drift*.35;
    float edge=abs(dist+.065*sin(uTime*1.6+p.x*.91)+.09*(drift-.5));
    float lace=(1.-smoothstep(.01,.72,edge))*(.14+.72*drift);
    float froth=smoothstep(.56,.76,fizz+.29*max(wake,lace));
    float hull=length(local/vec2(.58,1.96));
    float contact=uShip*(1.-smoothstep(.96,1.52,hull));
    color*=1.-.52*contact;
    float collar=exp(-abs(hull-1.-.10*(broken-.5))*13.)*uShip;
    float foam=clamp((lace+1.15*wake+collar*.45)*(.105+.8*froth),0.,.82);
    color=mix(color,mix(vec3(.86,1.,.985),vec3(.148,.26,.37),uNight)*(.52+.48*sun),foam);
    // Small lamps are unresolved in the mirror at low angles. Integrate their
    // finite angular extent around the specular direction, clipped at the quay.
    if(p.y>19.25 && uNight>.01){
      color+=uNight*uPort*(lamp(vec3(.18,1.32,22.88),reflectDir,1.)+
               lamp(vec3(1.81,1.32,22.88),reflectDir,1.));
      color+=uNight*lamp(vec3(uBoat.x,5.18,uBoat.y+.26),reflectDir,uShip*.68);
    }
    float haze=1.-exp(-.000028*dot(p,p));
    color=mix(color,skyColor(vec3(reflectDir.x,.032,reflectDir.z))*.75,haze*.68);
  }
  float coverage=uOcean>.5?1.:smoothstep(.008,.029,field.g);
  // Composite once against the real opaque scene. Avoids transparent sorting artifacts.
  color=mix(texture2D(uScene,uv).rgb,color,coverage);
  gl_FragColor=vec4(color,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class MirrorView {
  constructor() {
    this.target = new C.WebGLRenderTarget(768, 512, { type: C.HalfFloatType, depthBuffer: true });
    this.target.depthTexture = new C.DepthTexture(768, 512, C.UnsignedIntType);
    this.camera = new C.PerspectiveCamera();
    this.matrix = new C.Matrix4();
    this.plane = new C.Plane();
    this.clip = new C.Vector4();
    this.normal = new C.Vector3(0, 1, 0);
    this.position = new C.Vector3();
    this.look = new C.Vector3();
    this.q = new C.Vector4();
  }
  update(renderer, scene, camera, height, facade = null) {
    if (facade) {
      this.position.copy(facade.center);
      this.normal.copy(facade.normal);
    } else {
      this.position.set(0, height, 0);
      this.normal.set(0, 1, 0);
    }
    const separation = this.normal.dot(camera.position) - this.normal.dot(this.position);
    if (separation <= 0.04) return;
    const cam = this.camera;
    cam.position.copy(camera.position).addScaledVector(this.normal, -2 * separation);
    camera.getWorldDirection(this.look);
    this.look.reflect(this.normal).add(cam.position);
    cam.up.copy(camera.up).reflect(this.normal);
    cam.lookAt(this.look);
    cam.near = camera.near;
    cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    // Overscan leaves room for wave displacement along screen edges.
    const projection = cam.projectionMatrix.elements;
    for (const i of [0, 5, 8, 9]) projection[i] *= facade ? 0.97 : 0.83;
    this.matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);
    this.plane.setFromNormalAndCoplanarPoint(this.normal, this.position).applyMatrix4(cam.matrixWorldInverse);
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = cam.projectionMatrix.elements;
    this.q.set(
      (Math.sign(this.clip.x) + p[8]) / p[0],
      (Math.sign(this.clip.y) + p[9]) / p[5],
      -1,
      (1 + p[10]) / p[14],
    );
    this.clip.multiplyScalar(2 / this.clip.dot(this.q));
    p[2] = this.clip.x;
    p[6] = this.clip.y;
    p[10] = this.clip.z + 1 - 0.002;
    p[14] = this.clip.w;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    // In addition to the oblique near plane, apply an explicit world-space clip
    // to opaque meshes. Fully submerged geometry cannot enter the mirror map.
    const oldClip = renderer.clippingPlanes;
    renderer.clippingPlanes = [new C.Plane(this.normal, -this.normal.dot(this.position) - 0.012)];
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.clippingPlanes = oldClip;
  }
  resize(w, h) {
    const width = Math.min(1280, w);
    this.target.setSize(width, Math.round((width * h) / w));
  }
}

export class WaterSystem {
  constructor(world) {
    this.world = world;
    this.model = world.model;
    this.time = 0;
    this.waveTime = 0;
    this.acc = 0;
    this.lastReflection = -10;
    this.opaque = new C.WebGLRenderTarget(1, 1, { type: C.HalfFloatType, depthBuffer: true });
    this.opaque.depthTexture = new C.DepthTexture(1, 1, C.UnsignedIntType);
    this.opaque.texture.name = 'Opaque scene for refraction';
    this.oceanMirror = new MirrorView();
    this.puddleMirror = new MirrorView();
    this.R = 193;
    this.current = new Float32Array(this.R * this.R);
    this.previous = new Float32Array(this.R * this.R);
    this.next = new Float32Array(this.R * this.R);
    this.rippleTexture = new C.DataTexture(this.current, this.R, this.R, C.RedFormat, C.FloatType);
    this.rippleTexture.minFilter = this.rippleTexture.magFilter = C.LinearFilter;
    this.rippleTexture.needsUpdate = true;
    this.materials = [];
    const vertex = /* glsl */ `
      uniform sampler2D uSim;uniform float uTime,uOcean;uniform mat4 uMirrorMatrix;
      varying vec3 vWorld;varying vec3 vView;varying vec4 vMirror;varying float vWaterDepth;
      void main(){
        vec3 p=position;
        if(uOcean<.5){
          vec4 center=texture2D(uSim,uv);float sum=0.,weight=0.;
          for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
            vec4 s=texture2D(uSim,uv+vec2(float(i),float(j))/112.);
            float w=smoothstep(.006,.06,s.g)*(i==0&&j==0?4.:1.);
            sum+=(s.r+s.g)*w;weight+=w;
          }
          p.y=weight>.001?sum/weight:center.r;
          // Do not lift dry bank vertices onto the soil: that creates a reflective
          // film climbing up the banks. Let depth clipping cut the shoreline.
          p.y+=.012;vWaterDepth=center.g;
        }else{p.y=-.7+sin(p.x*.43+p.z*.19-uTime*.74)*.055+sin(p.z*.31-p.x*.14+uTime*.61)*.031+sin(p.x*.86+p.z*.61-uTime*1.92)*.022;vWaterDepth=100.;}
        vec4 wp=modelMatrix*vec4(p,1.);vWorld=wp.xyz;
        vec4 view=modelViewMatrix*vec4(p,1.);vView=view.xyz;
        vMirror=uMirrorMatrix*wp;gl_Position=projectionMatrix*view;
      }
    `;
    const material = (ocean) => {
      const mirror = ocean ? this.oceanMirror : this.puddleMirror;
      const m = new C.ShaderMaterial({
        name: ocean ? 'Ocean / Fresnel reflection' : 'Puddles / reflection refraction ripples',
        uniforms: {
          uTime: { value: 0 },
          uScene: { value: this.opaque.texture },
          uDepth: { value: this.opaque.depthTexture },
          uMirror: { value: mirror.target.texture },
          uMirrorDepth: { value: mirror.target.depthTexture },
          uSim: { value: world.simTexture },
          uRipple: { value: this.rippleTexture },
          uResolution: { value: new C.Vector2(1, 1) },
          uMirrorMatrix: { value: mirror.matrix },
          uProjection: { value: world.camera.projectionMatrix },
          uInverseProjection: { value: world.camera.projectionMatrixInverse },
          uCameraWorld: { value: world.camera.matrixWorld },
          uMirrorCameraWorld: { value: mirror.camera.matrixWorld },
          uMirrorInverseProjection: { value: mirror.camera.projectionMatrixInverse },
          uSunDirection: { value: world.sunDirection },
          uSunColor: { value: world.sunColor },
          uSky: { value: world.skyCube.texture },
          uSunShadow: { value: null },
          uShadowMatrix: { value: world.sunLight.shadow.matrix },
          uBoat: { value: new C.Vector3() },
          uFacade: { value: 0 },
          uPort: { value: 0 },
          uShip: { value: 0 },
          uRain: { value: new C.Vector4() },
          uRainIntensity: { value: 0 },
          uPlane: { value: ocean ? -0.7 : 1.2 },
          uOcean: { value: ocean ? 1 : 0 },
        },
        vertexShader: vertex,
        fragmentShader: GLSL,
        depthWrite: true,
        side: C.FrontSide,
      });
      this.materials.push(m);
      return m;
    };
    const oceanGeo = new C.PlaneGeometry(2, 2, 288, 288);
    // Allocate most vertices near the island and stretch distant rings to the horizon.
    const pos = oceanGeo.attributes.position;
    const stretch = (x) => x * 61 + Math.pow(x, 11) * 539;
    for (let i = 0; i < pos.count; i++) pos.setXY(i, stretch(pos.getX(i)), stretch(pos.getY(i)));
    oceanGeo.rotateX(-Math.PI / 2);
    this.ocean = new C.Mesh(oceanGeo, material(true));
    this.ocean.frustumCulled = false;
    this.ocean.renderOrder = 1;
    this.puddles = new C.Mesh(world.terrain.geometry.clone(), material(false));
    this.puddles.frustumCulled = false;
    this.puddles.renderOrder = 2;
    world.scene.add(this.ocean, this.puddles);
    this._drawSize = new C.Vector2();
    this.wetCount = 0;
    this.rng = 72183;
  }
  random() {
    this.rng = (this.rng * 1664525 + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
  rippleStep(weather, brush) {
    const n = this.R,
      m = this.model,
      c = this.current,
      p = this.previous,
      next = this.next;
    // Each drop injects a small impulse. The damped wave equation propagates it;
    // no looping radial texture or global sine grid.
    const hits = Math.floor(weather * 10) + (brush?.mode === 'rain' ? Math.floor(weather * 16) : 0);
    for (let k = 0; k < hits; k++) {
      let x, z;
      if (brush?.mode === 'rain' && k % 3 !== 0) {
        const a = this.random() * Math.PI * 2,
          r = Math.sqrt(this.random()) * brush.radius;
        x = brush.x + Math.cos(a) * r;
        z = brush.z + Math.sin(a) * r;
      } else {
        x = (this.random() - 0.5) * EXTENT;
        z = (this.random() - 0.5) * EXTENT;
      }
      const mi = m.cell(x, z);
      if (m.water[mi] < 0.018 || !m.mask[mi]) continue;
      const ix = Math.round(((x + HALF) / EXTENT) * (n - 1)),
        iz = Math.round(((z + HALF) / EXTENT) * (n - 1));
      if (ix < 2 || iz < 2 || ix >= n - 2 || iz >= n - 2) continue;
      const i = iz * n + ix,
        amp = 0.0022 + this.random() * 0.002;
      c[i] -= amp;
      c[i - 1] -= amp * 0.25;
      c[i + 1] -= amp * 0.25;
      c[i - n] -= amp * 0.25;
      c[i + n] -= amp * 0.25;
    }
    for (let z = 1; z < n - 1; z++)
      for (let x = 1; x < n - 1; x++) {
        const k = z * n + x,
          mk = Math.round((z / (n - 1)) * (GRID - 1)) * GRID + Math.round((x / (n - 1)) * (GRID - 1));
        if (m.water[mk] < 0.012 || !m.mask[mk]) {
          next[k] = 0;
          continue;
        }
        const lap = c[k - 1] + c[k + 1] + c[k - n] + c[k + n] - 4 * c[k];
        next[k] = (2 * c[k] - p[k] + lap * 0.23) * 0.978;
      }
    this.previous = c;
    this.current = next;
    this.next = p;
    this.rippleTexture.image.data = this.current;
    this.rippleTexture.needsUpdate = true;
  }
  update(dt, weather, brush, paused) {
    this.time += dt;
    if (!paused) {
      this.waveTime += dt;
      this.acc = Math.min(0.08, this.acc + dt);
      let k = 0;
      while (this.acc > 1 / 60 && k++ < 4) {
        this.rippleStep(weather, brush);
        this.acc -= 1 / 60;
      }
    }
    for (const m of this.materials)
      m.uniforms.uTime.value = this.world.film
        ? (this.world.film.clock ?? this.time)
        : this.world.completed
          ? this.time
          : this.waveTime;
  }
  reflectionHeight() {
    const m = this.model,
      l = landmarks[this.world.selectedSite || 0],
      c = m.cell(l.x, l.z),
      x = c % GRID,
      z = Math.floor(c / GRID),
      heights = [];
    for (let j = -5; j <= 5; j++)
      for (let i = -5; i <= 5; i++) {
        const k = (z + j) * GRID + x + i;
        if (m.water[k] > 0.025) heights.push(m.h[k] + m.water[k]);
      }
    if (!heights.length) {
      for (let k = 0; k < m.h.length; k += 11)
        if (m.mask[k] && m.water[k] > 0.06) heights.push(m.h[k] + m.water[k]);
    }
    this.wetCount = heights.length;
    if (!heights.length) return 1.3;
    heights.sort((a, b) => a - b);
    return heights[Math.floor(heights.length / 2)];
  }
  capture() {
    const { renderer, scene, camera } = this.world;
    const oldTarget = renderer.getRenderTarget(),
      oldShadow = renderer.shadowMap.autoUpdate;
    const hidden = [
      this.ocean,
      this.puddles,
      this.world.brush,
      this.world.flowArrows,
      this.world.rainPoints,
      this.world.spray,
      ...this.world.beams,
      ...this.world.beams.map((b) => b.userData.ground),
    ];
    const visibility = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    renderer.setRenderTarget(this.opaque);
    renderer.clear();
    renderer.render(scene, camera);
    for (const mat of this.materials) mat.uniforms.uSunShadow.value = this.world.sunLight.shadow.map.texture;
    renderer.shadowMap.autoUpdate = false;
    // Reflection cameras are updated every other frame; refraction uses current
    // color/depth every frame. Shadows are reused instead of re-rendered 3 times.
    if (this.world.film || this.time - this.lastReflection > 1 / 24) {
      const disk = this.world.sky.material.uniforms.uSolarDisk;
      const oldDisk = disk.value;
      disk.value = 0;
      this.oceanMirror.update(renderer, scene, camera, -0.7);
      const height = this.reflectionHeight();
      this.puddles.material.uniforms.uPlane.value = height;
      if (this.wetCount > 0) this.puddleMirror.update(renderer, scene, camera, height);
      disk.value = oldDisk;
      this.lastReflection = this.time;
    }
    renderer.shadowMap.autoUpdate = oldShadow;
    renderer.setRenderTarget(oldTarget);
    hidden.forEach((o, i) => (o.visible = visibility[i]));
  }
  resize(w, h) {
    this.world.renderer.getDrawingBufferSize(this._drawSize);
    this.opaque.setSize(this._drawSize.x, this._drawSize.y);
    this.oceanMirror.resize(w, h);
    this.puddleMirror.resize(w, h);
    for (const m of this.materials) m.uniforms.uResolution.value.copy(this._drawSize);
  }
  reset() {
    this.current.fill(0);
    this.previous.fill(0);
    this.next.fill(0);
    this.rippleTexture.needsUpdate = true;
    this.lastReflection = -10;
  }
}
