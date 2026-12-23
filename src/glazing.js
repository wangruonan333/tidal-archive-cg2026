import * as T from 'three';
import { MirrorView } from './water.js';

// Reuse one oblique reflection camera for the nearest visible row of windows.
// Other streets sample the town probe. Swapping samplers avoids reading the
// framebuffer being written when the probe or the mirror is updated.
export class FacadeMirror {
  constructor(w) {
    this.w = w;
    this.mirror = new MirrorView();

    this.rel = new T.Vector3();
    this.test = new T.Vector3();
    this.last = null;
  }
  capture() {
    const w = this.w,
      cam = w.camera,
      g = w.cityMaterials.glass.uniforms;
    g.plane.value.set(0, 0, 0, 1000);
    g.planar.value = null;
    if (w.eco || cam.position.y > 11) return;
    cam.updateMatrixWorld();
    let best = 9,
      plane = null;
    for (const item of w.panes) {
      const rel = this.rel.subVectors(cam.position, item.center);
      if (rel.lengthSq() > 64 || rel.dot(item.normal) < 0.16) continue;
      const c = this.test.copy(item.center).project(cam);
      if (c.z > 1 || c.z < 0 || Math.abs(c.x) > 1.45 || Math.abs(c.y) > 1.75) continue;
      const score = rel.length() * (1 + 0.48 * c.lengthSq() - 0.48) * (this.last === item ? 0.84 : 1);
      if (score < best) {
        best = score;
        plane = item;
      }
    }
    this.last = plane;
    if (!plane) return;
    const r = w.renderer,
      old = r.getRenderTarget(),
      shadow = r.shadowMap.autoUpdate;
    const hidden = [w.waterSystem.puddles, w.brush, w.flowArrows, w.rainPoints, w.spray, ...w.beams];
    const flags = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    r.shadowMap.autoUpdate = false;
    this.mirror.resize(
      Math.min(1024, innerWidth),
      Math.round((Math.min(1024, innerWidth) * innerHeight) / innerWidth),
    );
    const facade = w.waterSystem.ocean.material.uniforms.uFacade;
    facade.value = 1;
    try {
      this.mirror.update(r, w.scene, cam, 0, plane);
    } finally {
      facade.value = 0;
    }
    r.shadowMap.autoUpdate = shadow;
    r.setRenderTarget(old);
    hidden.forEach((o, i) => (o.visible = flags[i]));
    g.plane.value.set(...plane.normal.toArray(), -plane.center.dot(plane.normal));
    g.planar.value = this.mirror.target.texture;
    g.probe.value.copy(this.mirror.matrix);
  }
}

const vertexShader = `
varying vec2 st,extent;
varying vec3 world,center,N,U;
void main(){
  mat4 m=modelMatrix*instanceMatrix;
  center=m[3].xyz;
  extent=vec2(length(m[0].xyz),length(m[1].xyz));
  U=normalize(m[0].xyz);
  N=normalize(m[2].xyz);
  world=(m*vec4(position,1.)).xyz;
  st=uv;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`;
export function makeGlass(w) {
  return new T.ShaderMaterial({
    name: 'Arched crown glass / twin interface and parallax interior',
    vertexShader,
    uniforms: {
      city: { value: w.skyCube.texture },
      planar: { value: null },
      probe: { value: new T.Matrix4() },
      plane: { value: new T.Vector4(0, 0, 0, 1000) },
      litDistrict: { value: new T.Vector3() },
      dusk: { value: 0 },
      sun: { value: w.sunDirection },
      sunColor: { value: w.sunColor },
    },
    fragmentShader: `
varying vec2 st,extent;
varying vec3 world,center,N,U;
uniform vec3 litDistrict,sun,sunColor;
uniform float dusk;
uniform vec4 plane;
uniform mat4 probe;
uniform sampler2D planar;
uniform samplerCube city;

float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float n(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  float w=extent.x,h=extent.y;
  vec2 q=(st-.5)*extent;
  float r=w*.5;
  float rim=min(st.y*h,r-length(vec2(q.x,max(0.,q.y-h*.5+r))));
  if(rim<.001)discard;
  float d0=distance(center.xz,vec2(-9.,1.)),d1=distance(center.xz,vec2(8.,-6.)),d2=distance(center.xz,vec2(4.,10.));
  float awake=d0<=min(d1,d2)?litDistrict.x:(d1<=d2?litDistrict.y:litDistrict.z);
  float seed=hash(floor(center.xz*5.)+floor(center.y*8.));
  float power=smoothstep(.7*seed,.7*seed+.26,awake);
  vec3 V=normalize(cameraPosition-world),B=vec3(0.,1.,0.);
  float inc=max(dot(V,N),.02);
  vec2 cell=vec2(step(.5,st.x),step(.48,st.y)+step(1.-r/h,st.y));
  vec2 uv=q+seed*14.;
  float glassEdge=min(rim,min(abs(q.x)-.014,min(abs((st.y-.48)*h)-.014,abs(q.y-h*.5+r)-.009)));
  vec2 tilt=vec2(hash(cell+seed),hash(cell+seed+7.))-.5;
  vec2 wobble=vec2(n(uv*6.),n(uv*7.+2.))-.5;
  vec2 bend=.007*wobble+.014*tilt;
  bend+=.014*(1.-smoothstep(.001,.013,glassEdge))*sign(q);
  // A sparse layer of residual rain beads. Their radius is in world units.
  vec2 grid=uv*30.;
  vec2 tile=floor(grid);
  vec2 bead=fract(grid)-.21-.58*vec2(hash(tile),hash(tile+.20));
  float radius=.048+.12*pow(hash(tile+4.),3.);
  bead.y*=.85;
  float footprint=max(.012,fwidth(grid.x)+fwidth(grid.y));
  float drop=(1.-smoothstep(radius-.25*footprint,radius+.25*footprint,length(bead)))*
             smoothstep(.48,.78,hash(tile+.5))*(1.-smoothstep(.16,.38,footprint));
  bend+=.33*drop*bead/radius;
  vec3 norm=normalize(N+U*bend.x+B*bend.y);
  vec3 R=reflect(-V,norm);
  vec3 env=textureCube(city,R).rgb;
  if(abs(dot(plane,vec4(center,1.)))<.025 && dot(plane.xyz,N)>.999){
    vec4 proj=probe*vec4(world,1.);
    vec2 a=proj.xy/proj.w+vec2(-bend.x,bend.y)*.72;
    a=clamp(a,.002,.998);
    vec3 front=texture2D(planar,a).rgb;
    // Secondary surface, slightly displaced by the optical thickness.
    vec3 rear=texture2D(planar,a+vec2(dot(V,U),V.y)*.006).rgb;
    env=mix(front,rear,.23);
  }
  // Air -> glass -> air, unpolarised Fresnel with 4 mm of soda-lime glass.
  float ci=clamp(dot(V,norm),.001,1.),ct=sqrt(1.-(1.-ci*ci)/(1.52*1.52));
  vec2 f=vec2((ci-1.52*ct)/(ci+1.52*ct),(1.52*ci-ct)/(1.52*ci+ct));
  float F=.5*dot(f,f);
  F=2.*F/(1.+F);
  vec3 transmission=exp(-vec3(.067,.016,.039)/ct);
  vec2 local=vec2(dot(V,U),V.y);
  vec2 origin=q-local*.004/(1.52*ct)+drop*.037*bead/radius;
  vec2 slope=-local/inc;
  // Intersect the transmitted ray with a shallow room and a separate linen
  // curtain. Both shift relative to the frame as the camera moves.
  vec2 halfSize=vec2(.79,1.);
  vec2 wall=(halfSize-sign(slope)*origin)/max(abs(slope),vec2(.0001));
  float depth=min(1.55,min(wall.x,wall.y));
  vec2 hit=origin+depth*slope;
  float side=1.-smoothstep(1.49,1.55,depth);
  float bounce=.26+.58*smoothstep(-.96,.72,hit.y)+.16*side;
  float lamp=exp(-3.3*length(hit-vec2(.44-seed,.22)));
  vec3 warm=vec3(1.,.38+.16*seed,.098+.045*seed);
  vec3 room=vec3(.018,.029,.031)*bounce*(1.-.76*dusk);
  room+=warm*power*(.024+1.45*dusk)*(.29+.71*seed)*(.04+.39*bounce+1.4*lamp);
  vec2 lampPos=origin+.49*slope-vec2(.22*(seed-.48),.084);
  float shade=max(abs(lampPos.x)-.081+.32*lampPos.y,abs(lampPos.y)-.052);
  room+=warm*power*(.01+2.4*dusk)*((1.-smoothstep(-.003,.003,shade))+.51*exp(-10.*length(lampPos)));
  room*=1.-.72*(1.-smoothstep(.004,.009,abs(lampPos.x)))*(1.-step(-.052,lampPos.y));
  room*=mix(.11,1.,smoothstep(-.238,-.229,lampPos.y));
  vec2 linen=origin+.125*slope;
  float edge=.115+.079*seed+.048*cos(linen.y*5.+seed);
  float curtain=smoothstep(edge-.006,edge+.006,abs(linen.x+.04*(seed-.5)));
  float fold=.54+.25*cos(linen.x*94.+sin(linen.y*4.))+.15*cos(linen.x*151.+linen.y*1.9);
  vec3 cloth=vec3(.097,.116,.118)*(.95-.86*dusk)+warm*power*(.021+1.53*dusk);
  room=mix(room,cloth*fold,curtain*.83);
  room*=mix(.33,1.,smoothstep(.002,.049,rim));
  float deposits=.17*n(uv*vec2(213.,6.))+.3*n(uv*43.)+.53*n(uv*15.);
  float dust=(.016+.18*(1.-smoothstep(.0,.036,glassEdge)))*deposits;
  vec3 radiance=mix(room*transmission,env*vec3(.91,1.,1.03),F);
  radiance+=sunColor*(1.-dusk)*pow(max(0.,dot(R,sun)),2700.)*4.;
  float glint=exp(-23.*dot(bead/radius-vec2(-.33,.33),bead/radius-vec2(-.33,.33)));
  radiance=radiance*(1.-drop*.34)+drop*(glint*.68+.033)*(1.-.64*dusk);
  radiance+=dust*vec3(.46,.51,.49)*(1.-.85*dusk);
  radiance=mix(vec3(.032,.029,.019),radiance,smoothstep(.007,.013,rim));
  gl_FragColor=vec4(radiance,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
}

export function makePool(w) {
  return new T.ShaderMaterial({
    name: 'Fountain / concentric ripples',
    vertexShader,
    uniforms: {
      city: { value: w.skyCube.texture },
      dusk: { value: 0 },
      clock: w.waterSystem.ocean.material.uniforms.uTime,
    },
    fragmentShader: `
varying vec3 world,center;
uniform samplerCube city;
uniform float clock,dusk;
void main(){
 vec2 p=world.xz-center.xz;
 float r=length(p);
 vec2 g=p/max(r,.001)*(.055*sin(33.*r-clock*4.2)+.021*sin(r*18.+clock*3.1));
 vec3 normal=normalize(vec3(g.x,1.,g.y));
 vec3 v=normalize(cameraPosition-world);
 float f=.02037+.97963*pow(1.-max(0.,dot(normal,v)),5.);
 vec3 reflected=textureCube(city,reflect(-v,normal)).rgb;
 vec3 base=vec3(.018,.157,.139)*(.83+.15*sin(30.*r-clock*4.2))*(1.-.84*dusk);
 gl_FragColor=vec4(mix(base,reflected,f),1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`,
  });
}
