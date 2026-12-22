import * as T from 'three';
import { districtAt } from './hydrology.js';
const v = (...a) => new T.Vector3(...a);

const lights = [
  [-5, 1],
  [5, -3],
  [-8, 7],
  [7, 7],
  [3, 15],
  [-13, -2],
  [11, -9],
];
const gold = () => new T.MeshBasicMaterial({ color: new T.Color(6, 2.6, 0.7) });
function mesh(p, g, m, x, y, z) {
  const o = new T.Mesh(g, m);
  o.position.set(x, y, z);
  p.add(o);
  return o;
}
// Camera-facing optical halos. Depth testing keeps the light behind opaque walls.
function halo(parent, x, y, z, size) {
  const mat = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { radius: { value: size }, gain: { value: 1 } },
    vertexShader: `varying vec2 st; uniform float radius;
 void main(){st=uv-.5;vec4 c=modelViewMatrix*vec4(0.,0.,0.,1.);c.xy+=position.xy*radius;gl_Position=projectionMatrix*c;}`,
    fragmentShader: `varying vec2 st; uniform float gain;void main(){
 float r=length(st)*2.;float a=pow(max(0.,1.-r),3.)*.45+1.15*exp(-r*12.);
 gl_FragColor=vec4(vec3(1.,.44,.075)*gain,a);}`,
  });
  return mesh(parent, new T.PlaneGeometry(1, 1), mat, x, y, z);
}
function cutter(scene) {
  const group = new T.Group();
  scene.add(group);
  const cotton = new T.MeshStandardMaterial({
    color: 0xffedc2,
    emissive: 0x88664b,
    emissiveIntensity: 0.42,
    side: T.DoubleSide,
    roughness: 0.92,
  });
  const ochre = new T.MeshStandardMaterial({
    color: 0xd54927,
    emissive: 0x9a2a10,
    emissiveIntensity: 0.73,
    side: T.DoubleSide,
  });
  const oak = new T.MeshStandardMaterial({ color: 0x583128 });
  const hull = new T.LatheGeometry(
    [
      new T.Vector2(0.08, 0),
      new T.Vector2(0.58, 0.28),
      new T.Vector2(0.73, 0.68),
      new T.Vector2(0.64, 0.68),
      new T.Vector2(0.55, 0.56),
      new T.Vector2(0, 0.55),
    ],
    36,
  );
  for (let i = 0; i < hull.attributes.position.count; i++) {
    const p = hull.attributes.position;
    p.setX(i, p.getX(i) * (1 - 0.48 * Math.abs(p.getZ(i))));
    p.setZ(i, p.getZ(i) * 3.4);
  }
  hull.computeVertexNormals();
  mesh(group, hull, oak, 0, -0.28, 0);
  mesh(group, new T.CylinderGeometry(0.032, 0.055, 5.6, 10), oak, 0, 3, 0.26);
  for (const side of [1, -1]) {
    const g = new T.PlaneGeometry(1, 1, 14, 14);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const a = p.getX(j) + 0.5,
        b = p.getY(j) + 0.5;
      p.setXYZ(
        j,
        0.47 * Math.sin(a * Math.PI) * (1 - b),
        0.67 + b * (side > 0 ? 4 : 4.9) + a * (1 - b) * 0.45,
        0.26 + side * (0.06 + a * (1 - b) * (side > 0 ? 1.73 : 2.38)),
      );
    }
    g.computeVertexNormals();
    mesh(group, g, side > 0 ? cotton : ochre, 0, 0, 0);
  }
  mesh(group, new T.SphereGeometry(0.12, 12, 8), gold(), 0, 5.87, 0.26);
  halo(group, 0, 5.87, 0.26, 2.5);
  const pennant = mesh(group, new T.ConeGeometry(0.2, 1, 3), ochre, 0, 5.42, -0.23);
  pennant.rotation.x = Math.PI / 2;
  return group;
}
function seabirds(scene) {
  const flock = new T.Group();
  scene.add(flock);
  const mat = new T.MeshStandardMaterial({ color: 0xfff8dc, side: T.DoubleSide });
  const wings = [];
  for (let i = 0; i < 7; i++) {
    const bird = new T.Group();
    flock.add(bird);
    bird.position.set((i % 2 ? 1 : -1) * i * 0.91, Math.sin(i * 7) * 0.7, -i * 1.23);
    for (const side of [-1, 1]) {
      const geo = new T.BufferGeometry();
      geo.setAttribute(
        'position',
        new T.Float32BufferAttribute(
          [
            0,
            0,
            0.1,
            0,
            0,
            -0.12,
            0.39 * side,
            0.12,
            -0.03,
            0.39 * side,
            0.12,
            -0.03,
            0,
            0,
            -0.12,
            0.8 * side,
            0.01,
            -0.32,
          ],
          3,
        ),
      );
      geo.computeVertexNormals();
      wings.push([mesh(bird, geo, mat, 0, 0, 0), side, i]);
    }
  }
  return (t) => {
    const a = t * 0.117;
    flock.position.set(23 * Math.sin(a), 11 + 1.3 * Math.sin(a * 2), 20 * Math.cos(a));
    flock.rotation.y = a + Math.PI / 2;
    for (const [wing, side, i] of wings)
      wing.rotation.z = side * (0.08 + 0.35 * Math.sin(t * 5 + i) * Math.pow(Math.cos(t * 0.62 + i), 4));
  };
}
export class Harbor {
  constructor(w) {
    this.w = w;
    const s = w.scene;
    this.night = { value: 0 };
    this.lit = { value: v(0, 0, 0) };
    this.travel = 0;
    for (const mat of w.waterSystem.materials) mat.uniforms.uNight = this.night;
    this.ship = cutter(s);
    this.flock = seabirds(s);
    this.lamps = lights.map(([x, z]) => {
      const p = new T.Group();
      s.add(p);
      p.position.set(x, 3.61, z);
      mesh(p, new T.BoxGeometry(0.31, 0.34, 0.31), gold(), 0, 0, 0);
      const sprite = halo(p, 0, 0, 0, 3.6);
      return { p, sprite, d: districtAt(x, z) };
    });
    this.bells = [
      [-9, 8.9, 1, 0],
      [4, 7.3, 10, 2],
      [1.81, 1.32, 22.88, 2],
      [0.18, 1.32, 22.88, 2],
      [3.2, 4.92, -5.8, 1],
      [12.6, 4.92, -5.2, 1],
    ].map(([x, y, z, d]) => {
      const p = new T.Group();
      s.add(p);
      p.position.set(x, y, z);
      mesh(p, new T.SphereGeometry(0.105, 10, 8), gold(), 0, 0, 0);
      if (z > 20) mesh(p, new T.CylinderGeometry(0.045, 0.05, 1.08, 8), w.cityMaterials.iron, 0, -0.54, 0);
      return { p, d, sprite: halo(p, 0, 0, 0, 4) };
    });
    const gl = w.cityMaterials.glass.uniforms;
    gl.litDistrict = this.lit;
    gl.dusk = this.night;
    w.cityMaterials.pool.uniforms.dusk = this.night;
    this.haze = new T.Color();
    this.rock = new T.MeshStandardMaterial({ color: 0x507580, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4,
        r = 150 + 17 * Math.sin(i * 44);
      if (i % 4 === 0) continue;
      for (let l = -2; l <= 2; l++) {
        const angle = a + l * 0.065;
        const island = mesh(
          s,
          new T.IcosahedronGeometry(1, 1),
          this.rock,
          r * Math.sin(angle),
          -3.9,
          r * Math.cos(angle),
        );
        island.scale.set(10, 7 + 3.2 * Math.sin(i * 2 + l * 5) - Math.abs(l), 11);
        island.rotation.y = angle;
      }
    }
  }
  update(dt) {
    const w = this.w,
      t = w.film?.clock ?? w.time,
      n = this.night.value;
    const lit = this.lit.value;
    for (let d = 0; d < 3; d++) {
      const value = w.model.finished[d] ? 1 : 0;
      lit.setComponent(d, w.film ? value : T.MathUtils.damp(lit.getComponent(d), value, 2.1, dt));
    }
    for (const { p, d, sprite } of [...this.lamps, ...this.bells]) {
      const b = lit.getComponent(d);
      p.visible = b > 0.02;
      p.scale.setScalar(Math.min(1, b * 2));
      sprite.material.uniforms.gain.value =
        b * (0.53 + n * 1.1) * (0.96 + 0.04 * Math.cos(t * 2.4 + p.position.x));
    }
    this.flock(t);
    this.travel = w.film ? w.film.travel : w.completed ? Math.min(1, this.travel + dt / 12) : 0;
    const u = 1 - (1 - this.travel) ** 2;
    this.ship.visible = w.film ? w.film.ship : w.completed;
    const x = 2.96 + 16 * (1 - u) ** 2,
      z = 23.4 + 29 * (1 - u);
    const clock = w.film?.clock ?? w.waterSystem.time + dt;
    // Same displacement field as the ocean vertex stage, sampled along the keel.
    const swell = (x, z) =>
      0.055 * Math.sin(x * 0.43 + z * 0.19 - clock * 0.74) +
      0.031 * Math.sin(z * 0.31 - x * 0.14 + clock * 0.61) +
      0.022 * Math.sin(x * 0.86 + z * 0.61 - clock * 1.92);
    this.ship.position.set(x, -0.729 + swell(x, z), z);
    const sea = w.waterSystem.ocean.material.uniforms;
    sea.uPort.value = lit.z;
    sea.uShip.value = Number(this.ship.visible);
    sea.uBoat.value.set(
      this.ship.position.x,
      this.ship.position.z,
      this.ship.visible ? Math.min(1, (1 - this.travel) * 4) : 0,
    );
    const yaw = Math.atan2(32 * (1 - u), 29),
      sx = Math.sin(yaw),
      sz = Math.cos(yaw);
    const pitch = (swell(x - sx, z - sz) - swell(x + sx, z + sz)) * 0.5;
    const roll = swell(x + sz * 0.5, z - sx * 0.5) - swell(x - sz * 0.5, z + sx * 0.5);
    this.ship.rotation.set(pitch, yaw, roll, 'YXZ');
  }
}
