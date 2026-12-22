import { makeGlass, makePool } from './glazing.js';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { landmarks } from './hydrology.js';
const TAU = Math.PI * 2;
// Entire town is authored here from reusable architectural parts. Repeated
// masonry, shutters, tiles and railings are batched into instanced draw calls.
export function buildTown(w) {
  let buildingCount = 3;
  const scene = w.scene,
    batches = new Map(),
    geos = new Map(),
    tmp = new T.Object3D();
  const I = new T.Matrix4(),
    root = (x, y, z, a = 0) =>
      new T.Matrix4().compose(
        new T.Vector3(x, y, z),
        new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), a),
        new T.Vector3(1, 1, 1),
      );

  const material = (name, color, roughness = 0.85, metalness = 0) => {
    const m = new T.MeshStandardMaterial({ name, color, roughness, metalness });
    const type = /copper/i.test(name)
      ? 2
      : /plaster/i.test(name)
        ? 1
        : /limestone|ashlar/i.test(name)
          ? 3
          : /wood|Oak/i.test(name)
            ? 4
            : 0;
    m.userData.surfaceType = type;
    m.onBeforeCompile = (s) => {
      s.uniforms.uCitySim = w.uniforms.uSim;
      s.uniforms.uCityBase = { value: w.baseTexture };
      s.vertexShader = 'varying vec3 vCity;\n' + s.vertexShader;
      s.vertexShader = s.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
 vec4 cp=vec4(transformed,1.);
 #ifdef USE_INSTANCING
 cp=instanceMatrix*cp;
 #endif
 vCity=(modelMatrix*cp).xyz;`,
      );
      s.fragmentShader =
        `varying vec3 vCity; uniform sampler2D uCitySim,uCityBase;
 float cityHash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
 float cityNoise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(cityHash(i),cityHash(i+vec3(1,0,0)),f.x),mix(cityHash(i+vec3(0,1,0)),cityHash(i+vec3(1,1,0)),f.x),f.y),mix(mix(cityHash(i+vec3(0,0,1)),cityHash(i+vec3(1,0,1)),f.x),mix(cityHash(i+vec3(0,1,1)),cityHash(i+vec3(1,1,1)),f.x),f.y),f.z);}
 ` + s.fragmentShader;
      s.fragmentShader = s.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
 vec2 cuv=(vCity.xz+21.)/42.; vec4 sf=texture2D(uCitySim,cuv),bf=texture2D(uCityBase,cuv);
 float dirt=clamp((sf.r-bf.r)/max(.05,bf.g-bf.r),0.,1.);
 float stain=(1.-smoothstep(sf.r-.1,sf.r+1.1,vCity.y))*dirt;
 float grain=cityNoise(vCity*22.),weather=cityNoise(vCity*2.1)*.65+cityNoise(vCity*6.8)*.35;
 diffuseColor.rgb*=.85+.18*weather+.10*grain;
 ${
   type == 3
     ? `float wash=1.-smoothstep(-.54,-.24,vCity.y+.145*weather+.09*grain);
 diffuseColor.rgb*=mix(vec3(1.),vec3(.23,.35,.31),wash);
 float salt=exp(-42.*abs(vCity.y+.31+.078*weather+.033*grain));
 diffuseColor.rgb+=vec3(.15,.155,.135)*salt*grain;`
     : ''
 }
 ${type == 4 ? `diffuseColor.rgb*=.72+.38*cityNoise(vCity*vec3(90.,4.,90.))+.17*grain;` : ''}
 ${type == 2 ? `diffuseColor.rgb=vec3(.055,.30,.257)*(.985+weather*.025);` : ''}
 ${type == 1 ? `float wear=(1.-smoothstep(1.05,2.1,vCity.y))*(.45+.55*weather);diffuseColor.rgb*=1.-wear*.10;` : ''}
 diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.43,.32,.21),stain*.78);
 `,
      );
      s.fragmentShader = s.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
 roughnessFactor=clamp(roughnessFactor+(weather-.5)*.16, .12,1.);
 ${type == 3 ? 'roughnessFactor=mix(roughnessFactor,.27,wash);' : ''}
 ${type == 2 ? 'roughnessFactor=.43;' : ''}
 roughnessFactor=mix(roughnessFactor,max(.18,roughnessFactor*.56),clamp(sf.b*.8,0.,.8));`,
      );
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
 float relief=cityNoise(vCity*19.)*${type == 1 ? '.0015' : type == 3 ? '.003' : type == 2 ? '.0001' : '.0007'};
 vec3 qx=dFdx(-vViewPosition),qy=dFdy(-vViewPosition);vec3 r1=cross(qy,normal),r2=cross(normal,qx);float det=dot(qx,r1);
 normal=normalize(abs(det)*normal-sign(det)*(dFdx(relief)*r1+dFdy(relief)*r2));`,
      );
    };
    m.customProgramCacheKey = () => name;
    return m;
  };
  const M = {
    ivory: material('Limewashed limestone', '#e5dbbf'),
    sand: material('Honey limestone', '#cbbb99'),
    white: material('Chalk plaster', '#f0e9d5'),
    rose: material('Warm ochre plaster', '#cfb297'),
    peach: material('Apricot plaster', '#e3a375'),
    stone: material('Dressed ashlar', '#b8b09b'),
    dark: material('Window recess', '#263d40'),
    slate: material('Blue slate', '#345864'),
    copper: material('Clean standing seam copper', '#4f847a', 0.63, 0.36),
    terra: material('Terracotta', '#a36b51'),
    wood: material('Oak doors', '#6c5943'),
    teal: material('Painted wood shutters', '#28645f'),
    bronze: material('Aged brass', '#aa8954', 0.42, 0.72),
    iron: material('Ironwork', '#435252', 0.63, 0.55),
    soil: material('Garden soil', '#555747'),
    green: material('Olive leaves', '#819650'),
    green2: material('Laurel leaves', '#386751'),
    fabric: material('Canvas ivory', '#eee0be'),
    red: material('Awning stripe', '#b54d31'),
  };
  M.glass = makeGlass(w);
  M.pool = makePool(w);
  w.panes = [];
  M.copper.envMapIntensity = 1.4;
  M.bronze.envMapIntensity = 1.25;
  w.cityMaterials = M;
  function geo(key, make) {
    if (!geos.has(key)) geos.set(key, make());
    return geos.get(key);
  }
  function add(g, m, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, p = I) {
    tmp.position.set(x, y, z);
    tmp.scale.set(sx, sy, sz);
    tmp.rotation.set(rx, ry, rz);
    tmp.updateMatrix();
    const mat = new T.Matrix4().multiplyMatrices(p, tmp.matrix),
      key = g.uuid + '_' + m.uuid;
    let b = batches.get(key);
    if (!b) {
      b = { g, m, a: [] };
      batches.set(key, b);
    }
    b.a.push(mat);
  }
  const box = (m, x, y, z, sx, sy, sz, p = I, ry = 0, rz = 0) =>
    add(
      geo('box', () => new RoundedBoxGeometry(1, 1, 1, 1, 0.018)),
      m,
      x,
      y,
      z,
      sx,
      sy,
      sz,
      0,
      ry,
      rz,
      p,
    );
  function beam(m, a, b, r = 0.035, p = I) {
    const d = new T.Vector3().subVectors(b, a);
    tmp.position.copy(a).add(b).multiplyScalar(0.5);
    tmp.scale.set(r, d.length(), r);
    tmp.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize());
    tmp.updateMatrix();
    const mat = new T.Matrix4().multiplyMatrices(p, tmp.matrix),
      g = geo('cyl8', () => new T.CylinderGeometry(1, 1, 1, 8)),
      key = g.uuid + '_' + m.uuid;
    let batch = batches.get(key);
    if (!batch) {
      batch = { g, m, a: [] };
      batches.set(key, batch);
    }
    batch.a.push(mat);
  }
  function curveTube(points, r, mat, p = I) {
    const g = new T.TubeGeometry(new T.CatmullRomCurve3(points), 48, r, 6, false);
    add(g, mat, 0, 0, 0, 1, 1, 1, 0, 0, 0, p);
  }
  function facade(p, width, height, z, openings, wall) {
    const shape = new T.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(width / 2, height);
    shape.lineTo(-width / 2, height);
    shape.closePath();
    for (const o of openings) {
      const path = new T.Path(),
        r = o.w / 2;
      path.moveTo(o.x - r, o.y);
      path.lineTo(o.x - r, o.y + o.h - r);
      path.absarc(o.x, o.y + o.h - r, r, Math.PI, 0, true);
      path.lineTo(o.x + r, o.y);
      path.closePath();
      shape.holes.push(path);
    }
    const g = new T.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false, curveSegments: 16 });
    add(g, wall, 0, 0, z - 0.2, 1, 1, 1, 0, 0, 0, p);
  }
  const cyl = (m, x, y, z, r, h, p = I, n = 20) =>
    add(
      geo('cyl' + n, () => new T.CylinderGeometry(1, 1, 1, n)),
      m,
      x,
      y,
      z,
      r,
      h,
      r,
      0,
      0,
      0,
      p,
    );
  const cone = (m, x, y, z, r, h, p = I, n = 4, rotation = Math.PI / 4) =>
    add(
      geo('cone' + n, () => new T.ConeGeometry(1, 1, n)),
      m,
      x,
      y,
      z,
      r,
      h,
      r,
      0,
      rotation,
      0,
      p,
    );
  const ball = (m, x, y, z, r, p = I, sY = 1) =>
    add(
      geo('sphere', () => new T.SphereGeometry(1, 10, 8)),
      m,
      x,
      y,
      z,
      r,
      r * sY,
      r,
      0,
      0,
      0,
      p,
    );
  function torus(m, x, y, z, r, t, p = I, rx = Math.PI / 2) {
    add(
      geo('torus' + r + '_' + t, () => new T.TorusGeometry(r, t, 6, 64)),
      m,
      x,
      y,
      z,
      1,
      1,
      1,
      rx,
      0,
      0,
      p,
    );
  }
  function arch(m, x, y, z, r = 0.6, h = 1.5, depth = 0.16, p = I) {
    const key = 'arch' + r + '_' + h;
    const g = geo(key, () => {
      const s = new T.Shape();
      s.moveTo(-r, 0);
      s.lineTo(-r, h - r);
      s.absarc(0, h - r, r, Math.PI, 0, true);
      s.lineTo(r, 0);
      s.lineTo(r - 0.13, 0);
      s.lineTo(r - 0.13, h - r);
      s.absarc(0, h - r, r - 0.13, 0, Math.PI, false);
      s.lineTo(-r + 0.13, 0);
      s.closePath();
      return new T.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 14 });
    });
    add(g, m, x, y, z, 1, 1, depth, 0, 0, 0, p);
  }
  function archDark(x, y, z, r, h, p) {
    const key = 'archDark' + r + '_' + h;
    const g = geo(key, () => {
      const s = new T.Shape();
      s.moveTo(-r, 0);
      s.lineTo(-r, h - r);
      s.absarc(0, h - r, r, Math.PI, 0, true);
      s.lineTo(r, 0);
      s.closePath();
      return new T.ShapeGeometry(s, 14);
    });
    add(g, M.dark, x, y, z, 1, 1, 1, 0, 0, 0, p);
  }
  function window(x, y, z, p, width = 0.64, height = 1.1, shutters = true) {
    archDark(x, y, z - 0.13, width / 2, height, p);
    const face = geo('windowPlane', () => new T.PlaneGeometry(1, 1));
    const center = new T.Vector3(x, y + height * 0.5, z - 0.066).applyMatrix4(p);
    const normal = new T.Vector3(0, 0, 1).transformDirection(p);
    w.panes.push({ center, normal });
    add(face, M.glass, x, y + height * 0.5, z - 0.066, width, height, 1, 0, 0, 0, p);
    arch(M.ivory, x, y, z + 0.005, width / 2 + 0.1, height + 0.07, 0.105, p);
    box(M.ivory, x, y - 0.04, z + 0.09, width + 0.3, 0.13, 0.32, p);
    box(M.wood, x, y + height * 0.49, z - 0.04, 0.029, height * 0.98, 0.035, p);
    box(M.wood, x, y + height * 0.48, z - 0.04, width, 0.029, 0.035, p);
    box(M.wood, x, y + height - width / 2, z - 0.038, width, 0.019, 0.03, p);
    for (const side of [-1, 1]) {
      box(
        M.wood,
        x + side * width * 0.48,
        y + (height - width * 0.5) * 0.5,
        z - 0.035,
        0.031,
        height - width * 0.5,
        0.038,
        p,
      );
      box(
        M.bronze,
        x + side * width * 0.45,
        y + (height - width * 0.5) * 0.5,
        z - 0.041,
        0.007,
        height - width * 0.5,
        0.014,
        p,
      );
    }
    if (shutters)
      for (const side of [-1, 1]) {
        box(
          M.teal,
          x + side * (width / 2 + 0.24),
          y + height * 0.46,
          z + 0.065,
          0.29,
          height * 0.85,
          0.065,
          p,
          side * 0.09,
        );
        for (let j = 0; j < 7; j++)
          box(
            M.dark,
            x + side * (width / 2 + 0.24),
            y + 0.13 + j * height * 0.1,
            z + 0.105,
            0.23,
            0.016,
            0.013,
            p,
          );
      }
  }
  function railing(p, x, y, z, len, angle = 0) {
    const q = new T.Matrix4().multiplyMatrices(p, root(x, y, z, angle));
    box(M.ivory, 0, 0.1, 0, len, 0.2, 0.25, q);
    box(M.ivory, 0, 0.9, 0, len, 0.13, 0.22, q);
    for (let a = -len / 2; a <= len / 2 + 0.01; a += 0.38) {
      box(M.ivory, a, 0.5, 0, 0.09, 0.73, 0.1, q);
    }
  }
  function column(p, x, y, z, h = 2.8, r = 0.15) {
    cyl(M.ivory, x, y + h / 2, z, r, h, p, 12);
    box(M.ivory, x, y + 0.08, z, r * 3, 0.16, r * 3, p);
    box(M.ivory, x, y + h - 0.08, z, r * 3, 0.16, r * 3, p);
  }
  function pot(p, x, y, z, r = 0.22) {
    cyl(M.terra, x, y + 0.22, z, r, 0.44, p, 12);
    cyl(M.soil, x, y + 0.45, z, r * 0.88, 0.025, p, 12);
    ball(M.green2, x, y + 0.68, z, r * 1.5, p, 0.9);
  }
  function steps(p, x, y, z, width, count = 4, rise = 0.13, run = 0.3) {
    for (let i = 0; i < count; i++)
      box(M.ivory, x, y + (rise * (i + 1)) / 2, z - i * run, width, rise * (i + 1), run + 0.012, p);
  }
  function roof(p, width, depth, y, color = M.slate) {
    const pitch = 1.05,
      slope = Math.atan2(pitch, width / 2),
      length = Math.hypot(width / 2, pitch);
    // White gable ends belong to the wall; roof slopes are separate thin slabs.
    const g = geo('gableEnd', () => {
      const sh = new T.Shape();
      sh.moveTo(-0.5, 0);
      sh.lineTo(0.5, 0);
      sh.lineTo(0, 1);
      sh.closePath();
      return new T.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: false });
    });
    for (const side of [-1, 1])
      add(g, M.white, 0, y, side * (depth / 2 - 0.2) - 0.05, width - 0.32, pitch, 0.1, 0, 0, 0, p);
    for (const side of [-1, 1]) {
      box(color, (side * width) / 4, y + pitch / 2, 0, length + 0.08, 0.1, depth, p, 0, -side * slope);
      // Slate courses follow the actual pitched planes. No ribs cross the ridge.
      for (let row = 1; row < 6; row++) {
        const u = row / 6,
          x = ((side * width) / 2) * u,
          yy = y + pitch * (1 - u) + 0.065;
        box(color, x, yy, 0, 0.035, 0.025, depth, p, 0, -side * slope);
      }
      if (color === M.copper) {
        for (let zz = -depth / 2 + 0.2; zz < depth / 2; zz += 0.42)
          box(
            M.copper,
            (side * width) / 4,
            y + pitch / 2 + 0.065,
            zz,
            length + 0.025,
            0.035,
            0.025,
            p,
            0,
            -side * slope,
          );
      }
      for (const end of [-1, 1])
        box(
          M.wood,
          (side * width) / 4,
          y + pitch / 2 - 0.035,
          end * (depth / 2 - 0.025),
          length + 0.05,
          0.12,
          0.095,
          p,
          0,
          -side * slope,
        );
      box(M.iron, side * (width / 2 - 0.025), y - 0.02, 0, 0.075, 0.075, depth + 0.07, p);
    }
    box(color, 0, y + pitch + 0.035, 0, 0.14, 0.12, depth + 0.1, p);
  }
  function house(x, z, width = 3, depth = 3.1, height = 3.9, angle = 0, tone = 0, flat = false) {
    buildingCount++;
    const p = root(x, 1.06, z, angle),
      wall = [M.white, M.peach, M.rose, M.ivory][tone % 4],
      n = width > 3.8 ? 3 : 2,
      wy = 2.34,
      ww = 0.57,
      wh = Math.min(1.03, height - wy - 0.35);
    const windows = Array.from({ length: n }, (_, i) => ({
      x: ((i - (n - 1) / 2) * width) / (n + 0.2),
      y: wy,
      w: ww,
      h: wh,
    }));
    facade(p, width, height, depth / 2, [{ x: 0, y: 0.26, w: 0.84, h: 1.58 }, ...windows], wall);
    const back = new T.Matrix4().multiplyMatrices(p, root(0, 0, 0, Math.PI));
    const lower = [
      { x: -width * 0.27, y: 0.57, w: 0.48, h: 0.94 },
      { x: width * 0.27, y: 0.57, w: 0.48, h: 0.94 },
    ];
    facade(back, width, height, depth / 2, [...windows, ...lower], wall);
    for (const o of lower) window(o.x, o.y, depth / 2, back, o.w, o.h, false);
    for (const q of [p, back]) for (const o of windows) window(o.x, o.y, depth / 2, q, o.w, o.h, true);
    for (let side of [-1, 1]) {
      const q = new T.Matrix4().multiplyMatrices(p, root((side * width) / 2, 0, 0, (side * Math.PI) / 2));
      facade(
        q,
        depth,
        height,
        0,
        [
          { x: 0, y: wy, w: 0.55, h: wh },
          { x: 0, y: 0.58, w: 0.48, h: 0.94 },
        ],
        wall,
      );
      window(0, wy, 0.005, q, 0.55, wh, true);
      window(0, 0.58, 0.005, q, 0.48, 0.94, false);
    }
    // Interior slabs and dark rooms give every real opening thickness and depth.
    box(M.wood, 0, 0.15, 0, width - 0.25, 0.1, depth - 0.25, p);
    box(M.wood, 0, 2.13, 0, width - 0.25, 0.11, depth - 0.25, p);
    box(M.dark, 0, height / 2, 0, width - 0.4, height - 0.15, 0.08, p);
    arch(M.ivory, 0, 0.26, depth / 2 + 0.01, 0.53, 1.68, 0.11, p);
    box(M.wood, 0, 1.0, depth / 2 - 0.085, 0.78, 1.47, 0.06, p);
    for (let a of [-0.21, 0.21])
      for (let yy of [0.62, 1.19]) box(M.wood, a, yy, depth / 2 - 0.043, 0.28, 0.41, 0.025, p);
    ball(M.bronze, 0.24, 1.04, depth / 2 - 0.013, 0.025, p);
    box(M.stone, 0, 0.13, 0, width + 0.1, 0.26, depth + 0.1, p);
    box(M.ivory, 0, 2.12, 0, width + 0.1, 0.1, depth + 0.1, p);
    box(M.ivory, 0, height - 0.08, 0, width + 0.17, 0.16, depth + 0.17, p);
    box(M.ivory, 0, height + 0.025, 0, width + 0.28, 0.08, depth + 0.28, p);
    if (flat) {
      box(M.stone, 0, height + 0.1, 0, width + 0.12, 0.12, depth + 0.12, p);
      for (const z of [-depth / 2, depth / 2]) railing(p, 0, height + 0.16, z, width);
      for (const x of [-width / 2, width / 2]) railing(p, x, height + 0.16, 0, depth, Math.PI / 2);
      pot(p, -width * 0.3, height + 0.16, depth * 0.3, 0.25);
    } else roof(p, width + 0.42, depth + 0.42, height + 0.08, [M.slate, M.copper, M.terra][tone % 3]);
    // Chimney penetrates the roof and terminates above its local slope.
    const chimneyY = height + (flat ? 0.38 : 1.0);
    box(M.stone, -width * 0.28, chimneyY, -depth * 0.24, 0.38, flat ? 0.6 : 1.2, 0.43, p);
    box(M.ivory, -width * 0.28, chimneyY + (flat ? 0.35 : 0.65), -depth * 0.24, 0.52, 0.12, 0.55, p);
    steps(p, 0, 0, depth / 2 + 0.58, 1.13, 2, 0.13, 0.28);
    pot(p, width * 0.37, 0, depth / 2 + 0.3, 0.17);
    for (const side of [-1, 1])
      for (const zside of [-1, 1])
        for (let row = 0; row < Math.floor(height / 0.34); row++) {
          const yy = 0.28 + row * 0.34;
          box(
            M.sand,
            side * (width / 2 + 0.01),
            yy,
            zside * (depth / 2 - 0.14),
            0.1,
            0.29,
            row % 2 ? 0.42 : 0.24,
            p,
          );
          box(
            M.sand,
            side * (width / 2 - 0.14),
            yy,
            zside * (depth / 2 + 0.01),
            row % 2 ? 0.24 : 0.42,
            0.29,
            0.08,
            p,
          );
        }
    // Downpipe is fixed to the rear corner and reaches the pavement.
    cyl(M.iron, width / 2 + 0.08, height / 2, -depth / 2 + 0.08, 0.027, height, p, 8);
    return p;
  }
  function awning(p, z, width, y = 1.9) {
    for (let i = 0; i < Math.round(width / 0.26); i++)
      box(i % 2 ? M.fabric : M.red, -width / 2 + i * 0.26 + 0.13, y, z, 0.26, 0.06, 1.05, p, 0, 0.04);
    for (let side of [-1, 1]) box(M.wood, side * (width / 2 - 0.1), y / 2, z + 0.42, 0.045, y, 0.045, p);
  }
  function bench(x, z, a = 0) {
    const p = root(x, 1.07, z, a);
    for (let i = 0; i < 4; i++) box(M.wood, 0, 0.45, -0.2 + i * 0.14, 1.35, 0.065, 0.11, p);
    for (let s of [-1, 1]) {
      box(M.iron, s * 0.5, 0.25, 0, 0.06, 0.5, 0.42, p);
      box(M.iron, s * 0.5, 0.68, -0.24, 0.05, 0.63, 0.05, p);
    }
    for (let i = 0; i < 3; i++) box(M.wood, 0, 0.65 + i * 0.13, -0.25, 1.35, 0.1, 0.05, p);
  }
  function tree(x, z, r = 0.78) {
    const p = root(x, 1.07, z);
    cyl(M.terra, 0, 0.26, 0, r * 0.48, 0.52, p, 12);
    cyl(M.wood, 0, 1.15, 0, 0.09, 1.9, p, 10);
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4;
      ball(
        i % 2 ? M.green : M.green2,
        Math.cos(a) * r * 0.5,
        2 + Math.sin(i * 2) * 0.19,
        Math.sin(a) * r * 0.48,
        r * 0.68,
        p,
        0.88,
      );
    }
  }
  function road(x1, z1, x2, z2, width = 1.85) {
    const len = Math.hypot(x2 - x1, z2 - z1),
      a = Math.atan2(x2 - x1, z2 - z1),
      p = root((x1 + x2) / 2, 1.035, (z1 + z2) / 2, a);
    box(M.stone, 0, 0.015, 0, width, 0.03, len, p);
    for (let side of [-1, 1]) box(M.ivory, side * (width / 2 + 0.1), 0.09, 0, 0.17, 0.18, len, p);
    for (let d = -len / 2; d < len / 2; d += 0.48)
      for (let i = -1; i <= 1; i++)
        box(i % 2 ? M.ivory : M.sand, (i * width) / 3, 0.045, d, width / 3 - 0.035, 0.055, 0.43, p);
  }
  // Seawall and continuous waterfront promenade, with individually dressed coping.
  const seaRoot = root(0, 0, 0);
  for (let i = 0; i < 144; i++) {
    const a = (i / 144) * TAU,
      r = 19.2,
      x = Math.cos(a) * r,
      z = Math.sin(a) * r,
      p = root(x, 0, z, Math.PI / 2 - a);
    const harborGap = z > 18.5 && Math.abs(x - 1) < 1.1;
    if (harborGap) {
      box(M.stone, 0, -0.35, 0, 0.85, 0.9, 0.7, p);
      continue;
    }
    box(M.stone, 0, 0.1, 0, 0.85, 1.85, 0.7, p);
    box(M.ivory, 0, 1.08, 0, 0.86, 0.22, 0.86, p);
    if (i % 3 === 0) {
      box(M.ivory, 0, 1.48, 0, 0.17, 0.72, 0.17, p);
      ball(M.ivory, 0, 1.87, 0, 0.14, p);
    }
    box(M.iron, 0, 1.76, 0, 0.81, 0.035, 0.045, p);
  }
  // Piazza has a carved compass rose and a shallow, architectural fountain.
  cyl(M.ivory, 0, 1.07, 0, 4.6, 0.12, I, 64);
  torus(M.sand, 0, 1.15, 0, 4.22, 0.045);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU;
    box(M.bronze, Math.sin(a) * 3.9, 1.141, Math.cos(a) * 3.9, 0.025, 0.012, i % 4 === 0 ? 0.4 : 0.15, I, a);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const g = geo('compass', () => {
      const s = new T.Shape();
      s.moveTo(-0.13, 0);
      s.lineTo(0.13, 0);
      s.lineTo(0, 1.8);
      s.closePath();
      return new T.ShapeGeometry(s);
    });
    add(g, i % 2 ? M.sand : M.bronze, 0, 1.145, 0, 1, 1, 1, -Math.PI / 2, a, 0, I);
  }
  cyl(M.stone, 0, 1.25, 0, 1.45, 0.3, I, 12);
  cyl(M.ivory, 0, 1.43, 0, 1.56, 0.14, I, 12);
  cyl(M.dark, 0, 1.52, 0, 1.31, 0.05, I, 48);
  cyl(M.pool, 0, 1.54, 0, 1.29, 0.035, I, 48);
  cyl(M.ivory, 0, 1.85, 0, 0.27, 0.7, I, 16);
  cyl(M.ivory, 0, 2.21, 0, 0.68, 0.13, I, 24);
  cyl(M.bronze, 0, 2.33, 0, 0.11, 0.2, I, 12);
  for (const [x, z] of [
    [-4, 0],
    [4, 0],
    [0, 4],
    [0, -4],
  ]) {
    tree(x, z, 0.63);
    bench(x * 0.83, z * 0.83, Math.atan2(x, z));
  }
  road(-4.3, -1.6, -14.5, -1.6, 1.5);
  road(-7, 1.2, -7, 3.2, 1.4);
  road(4.0, -3.0, 12.0, -3.0, 1.6);
  road(-1, 4.2, 1, 7.2, 1.6);
  road(-12, 7.4, 12, 7.4, 1.5);
  road(-10, -8.2, 9, -8.2, 1.5);
  road(1, 14.1, 3, 17.7, 1.5);
  // Quarter 01: stone campanile, four readable clock faces, open bell chamber.
  const tower = root(-9, 1.08, 1);
  box(M.stone, 0, 0.22, 0, 3.65, 0.44, 3.65, tower);
  for (let k = 0; k < 4; k++) {
    const q = new T.Matrix4().multiplyMatrices(tower, root(0, 0, 0, (k * Math.PI) / 2));
    facade(
      q,
      2.8,
      6.9,
      1.4,
      [
        { x: 0, y: 0.4, w: 1.48, h: 2.2 },
        { x: 0, y: 3.65, w: 0.7, h: 1.3 },
      ],
      M.ivory,
    );
  }
  for (const y of [2.95, 5.22, 6.92]) box(M.wood, 0, y, 0, 2.38, 0.14, 2.38, tower);
  for (let y of [0.27, 3.1, 5.3, 6.8, 8.85]) box(M.sand, 0, y, 0, 3.1, 0.22, 3.1, tower);
  for (let side of [-1, 1])
    for (let z of [-1.32, 1.32]) box(M.sand, side * 1.32, 3.5, z, 0.24, 6.3, 0.24, tower);
  for (let k = 0; k < 4; k++) {
    const q = new T.Matrix4().multiplyMatrices(tower, root(0, 0, 0, (k * Math.PI) / 2));
    for (let row = 0; row < 20; row++)
      for (let side of [-1, 1]) box(M.sand, side * 1.23, 0.35 + row * 0.32, 1.43, 0.3, 0.27, 0.08, q);
    archDark(0, 0.4, 0.12, 0.74, 2.2, q);
    arch(M.sand, 0, 0.4, 1.43, 0.88, 2.3, 0.13, q);
    window(0, 3.65, 1.415, q, 0.7, 1.3, false);
    const face = geo('clock', () => new T.CylinderGeometry(0.7, 0.7, 0.045, 48));
    add(face, M.white, 0, 6.02, 1.437, 1, 1, 1, Math.PI / 2, 0, 0, q);
    torus(M.bronze, 0, 6.02, 1.48, 0.72, 0.045, q, 0);
    for (let j = 0; j < 12; j++) {
      const a = (j / 12) * TAU;
      box(M.dark, Math.sin(a) * 0.55, 6.02 + Math.cos(a) * 0.55, 1.487, 0.043, 0.13, 0.022, q, 0, -a);
    }
    box(M.dark, 0.12, 6.2, 1.51, 0.065, 0.48, 0.03, q, 0, -0.52);
    box(M.dark, -0.19, 6.08, 1.515, 0.47, 0.06, 0.03, q, 0, -0.28);
    ball(M.bronze, 0, 6.02, 1.54, 0.065, q);
    arch(M.ivory, 0, 7.0, 1.25, 0.92, 1.7, 0.25, q);
  }
  for (let x of [-1.19, 1.19]) for (let z of [-1.19, 1.19]) column(tower, x, 6.98, z, 1.8, 0.15);
  const bellGeo = geo('bell', () => {
    const a = [];
    for (let i = 0; i <= 16; i++) {
      let t = i / 16;
      a.push(new T.Vector2(0.18 + 0.4 * t * t * t, 0.8 - t));
    }
    return new T.LatheGeometry(a, 28);
  });
  add(bellGeo, M.bronze, 0, 7.72, 0, 1, 1, 1, 0, 0, 0, tower);
  cyl(M.iron, 0, 8.35, 0, 0.035, 1, tower, 8);
  ball(M.iron, 0, 7.35, 0, 0.1, tower);
  box(M.ivory, 0, 8.95, 0, 3.3, 0.24, 3.3, tower);
  cone(M.slate, 0, 9.96, 0, 2.48, 1.85, tower, 4);
  cyl(M.bronze, 0, 11.05, 0, 0.045, 0.55, tower, 8);
  ball(M.bronze, 0, 11.38, 0, 0.11, tower);
  house(-13, 1, 3, 3.3, 4.2, 0.04, 0);
  house(-12.2, -4.7, 3.2, 3.0, 4.0, -0.1, 2);
  const cafe = house(-9, 5.1, 4.1, 2.9, 3.7, Math.PI, 1, true);
  awning(cafe, 2.0, 3.6);
  house(-5.4, -6, 3.1, 3.0, 4.8, 0.15, 3);
  house(-14.3, 6, 2.8, 3, 3.6, -0.16, 2, true);
  house(-8.5, -10.6, 3.4, 2.8, 3.7, 0, 1);
  house(-4.1, -11.7, 3.0, 3.1, 4.5, -0.08, 0);
  // Quarter 02: five genuine open arches, upper loggia, roof terrace and cistern.
  const arcade = root(8, 1.08, -6, -0.12);
  const wallShape = new T.Shape();
  wallShape.moveTo(-5, 0);
  // Archways are notches in one valid wall outline, not holes crossing its edge.
  for (let i = 0; i < 5; i++) {
    const x = -4 + i * 2;
    wallShape.lineTo(x - 0.72, 0);
    wallShape.lineTo(x - 0.72, 1.6);
    wallShape.absarc(x, 1.6, 0.72, Math.PI, 0, true);
    wallShape.lineTo(x + 0.72, 0);
  }
  wallShape.lineTo(5, 0);
  wallShape.lineTo(5, 3.25);
  wallShape.lineTo(-5, 3.25);
  wallShape.closePath();
  const arcadeFacade = new T.ExtrudeGeometry(wallShape, {
    depth: 0.38,
    bevelEnabled: false,
    curveSegments: 20,
  });
  for (let side of [-1, 1]) {
    const z = side * 1.4;
    add(arcadeFacade, M.sand, 0, 0, z, 1, 1, 1, 0, 0, 0, arcade);
    const outer = new T.Matrix4().multiplyMatrices(
      arcade,
      root(0, 0, side < 0 ? -1.4 : 1.78, side < 0 ? Math.PI : 0),
    );
    for (let i = 0; i < 5; i++) arch(M.ivory, -4 + i * 2, 0, 0, 0.83, 2.43, 0.1, outer);
    box(M.ivory, 0, 3.28, z + 0.15, 10.3, 0.24, 0.65, arcade);
  }
  box(M.stone, 0, 0.05, 0, 10.4, 0.18, 3.7, arcade);
  box(M.ivory, 0, 3.48, 0, 10.4, 0.16, 3.7, arcade);
  railing(arcade, 0, 3.6, 1.75, 10.3);
  railing(arcade, 0, 3.6, -1.75, 10.3);
  for (let x of [-4, -2, 0, 2, 4]) pot(arcade, x, 3.6, 1.35, 0.22);
  const pumpHouse = house(12.4, -11.9, 3.0, 3.0, 4.4, -0.15, 3, true);
  house(6, -12.2, 3.3, 3.0, 3.7, 0.08, 1);
  house(15.2, 1.5, 3.1, 3, 4.6, -Math.PI / 2, 0);
  house(9.5, -1.2, 3.0, 2.5, 3.5, 0.06, 2, true);
  // Load-bearing barrel soffits bridge the front and rear arch walls.
  for (let i = 0; i < 5; i++) arch(M.sand, -4 + i * 2, 0, -1.05, 0.86, 2.46, 2.42, arcade);
  railing(arcade, -5.08, 3.6, 0, 3.5, Math.PI / 2);
  railing(arcade, 5.08, 3.6, 0.9, 1.65, Math.PI / 2);
  const stairCount = 20,
    rise = 3.55 / stairCount,
    run = 0.24;
  steps(arcade, 5.78, 0, 3.48, 1.18, stairCount, rise, run);
  box(M.ivory, 5.55, 3.49, -1.32, 1.75, 0.14, 0.85, arcade);
  for (const side of [-1, 1]) {
    for (let j = 0; j < stairCount; j += 3)
      box(M.iron, 5.78 + side * 0.59, rise * (j + 1) + 0.44, 3.48 - j * run, 0.035, 0.88, 0.035, arcade);
    beam(
      M.iron,
      new T.Vector3(5.78 + side * 0.59, rise + 0.9, 3.48),
      new T.Vector3(5.78 + side * 0.59, 3.55 + 0.9, -1.08),
      0.025,
      arcade,
    );
  }
  // Quarter 03: cartographers' civic hall, fluted portico and patinated dome.
  const hall = root(4, 1.08, 10, -0.12);
  box(M.stone, 0, 0.17, 0, 6.4, 0.34, 4.9, hall);
  facade(
    hall,
    5.6,
    3.8,
    1.6,
    [-1.8, 0, 1.8].map((x) => ({ x, y: 0.35, w: 1, h: 2.2 })),
    M.ivory,
  );
  const hallBack = new T.Matrix4().multiplyMatrices(hall, root(0, 0, -2.1, Math.PI));
  facade(
    hallBack,
    5.6,
    3.8,
    0,
    [-1.8, 0, 1.8].map((x) => ({ x, y: 1.05, w: 0.65, h: 1.5 })),
    M.ivory,
  );
  for (const x of [-1.8, 0, 1.8]) window(x, 1.05, 0.005, hallBack, 0.65, 1.5, false);
  for (let side of [-1, 1]) {
    const q = new T.Matrix4().multiplyMatrices(hall, root(side * 2.8, 0, -0.25, (side * Math.PI) / 2));
    facade(
      q,
      3.7,
      3.8,
      0,
      [-0.9, 0.9].map((x) => ({ x, y: 1.05, w: 0.65, h: 1.5 })),
      M.ivory,
    );
    for (const x of [-0.9, 0.9]) window(x, 1.05, 0.005, q, 0.65, 1.5, false);
  }
  box(M.wood, 0, 2, -0.25, 5.2, 0.1, 3.3, hall);
  box(M.sand, 0, 3.65, -0.25, 5.9, 0.2, 4.0, hall);
  for (let k = 0; k < 3; k++) {
    const x = -1.8 + k * 1.8;
    archDark(x, 0.35, 1.2, 0.5, 2.2, hall);
    box(M.wood, x, 1.28, 1.32, 0.9, 1.85, 0.06, hall);
    arch(M.sand, x, 0.35, 1.68, 0.62, 2.3, 0.12, hall);
  }
  for (let x of [-2.7, -0.9, 0.9, 2.7]) column(hall, x, 0.35, 2.4, 2.9, 0.19);
  box(M.ivory, 0, 3.38, 2.4, 6.15, 0.35, 0.67, hall);
  const ped = geo('pediment', () => {
    const s = new T.Shape();
    s.moveTo(-3.16, 0);
    s.lineTo(3.16, 0);
    s.lineTo(0, 1.03);
    s.closePath();
    return new T.ExtrudeGeometry(s, { depth: 0.48, bevelEnabled: false });
  });
  add(ped, M.ivory, 0, 3.55, 2.2, 1, 1, 1, 0, 0, 0, hall);
  torus(M.bronze, 0, 3.96, 2.7, 0.29, 0.037, hall, 0);
  box(M.ivory, 0, 3.83, -0.25, 5.95, 0.16, 4.05, hall);
  box(M.stone, 0, 3.93, -0.25, 5.67, 0.06, 3.8, hall);
  cyl(M.ivory, 0, 4.02, -0.25, 1.75, 0.55, hall, 32);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    box(
      M.dark,
      Math.cos(a) * 1.75,
      4.04,
      -0.25 + Math.sin(a) * 1.75,
      0.23,
      0.3,
      0.04,
      hall,
      -a + Math.PI / 2,
    );
  }
  const dome = geo('dome', () => new T.SphereGeometry(1, 96, 40, 0, TAU, 0, Math.PI / 2));
  add(dome, M.copper, 0, 4.3, -0.25, 1.93, 1.52, 1.93, 0, 0, 0, hall);
  torus(M.bronze, 0, 4.3, -0.25, 1.95, 0.055, hall);
  cyl(M.bronze, 0, 5.93, -0.25, 0.12, 0.32, hall, 12);
  ball(M.bronze, 0, 6.18, -0.25, 0.13, hall);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU,
      pts = [];
    for (let j = 0; j <= 18; j++) {
      const t = ((j / 18) * Math.PI) / 2;
      pts.push(
        new T.Vector3(
          Math.cos(a) * Math.cos(t) * 1.94,
          4.3 + Math.sin(t) * 1.53,
          -0.25 + Math.sin(a) * Math.cos(t) * 1.94,
        ),
      );
    }
    curveTube(pts, 0.018, M.bronze, hall);
  }
  steps(hall, 0, 0, 3.38, 5.95, 3, 0.115, 0.31);
  house(-2, 10, 3, 3.2, 4.0, 0.1, 1);
  const books = house(10.8, 10.3, 3.1, 3.3, 3.9, -0.12, 0);
  awning(books, 2.1, 2.6);
  house(-3.8, 14.0, 3, 2.8, 3.6, -0.15, 3, true);
  house(8.3, 14.9, 3, 2.6, 3.5, 0.18, 2, true);
  house(-7.7, 11.0, 3.2, 3.2, 4.1, 0.12, 2);
  house(13, 6, 2.6, 2.6, 3.4, -Math.PI / 2, 1, true);
  // Harbor pier, bollards, mooring ropes and two small boats.
  steps(I, 1, 0.31, 19.1, 1.65, 5, 0.15, 0.3);
  const pier = root(1, 0, 18.8);
  for (let j = 0; j < 15; j++) box(M.wood, 0, 0.31, j * 0.31, 2.1, 0.13, 0.28, pier);
  for (let x of [-0.82, 0.82])
    for (let z of [0, 2, 4]) {
      cyl(M.wood, x, -0.4, z, 0.1, 1.8, pier, 10);
      cyl(M.iron, x, 0.49, z, 0.13, 0.25, pier, 12);
    }
  function boat(x, z, a) {
    const p = root(x, -0.48, z, a),
      g = geo('hull', () => {
        const s = new T.Shape();
        s.moveTo(0, -1.6);
        s.bezierCurveTo(0.7, -1.2, 0.76, 0.9, 0, 1.6);
        s.bezierCurveTo(-0.76, 0.9, -0.7, -1.2, 0, -1.6);
        return new T.ExtrudeGeometry(s, {
          depth: 0.36,
          bevelEnabled: true,
          bevelSize: 0.08,
          bevelThickness: 0.08,
          bevelSegments: 2,
          steps: 1,
        });
      });
    add(g, M.teal, 0, 0, 0, 1, 1, 1, Math.PI / 2, 0, 0, p);
    for (let z of [-0.8, 0, 0.8]) box(M.wood, 0, 0.04, z, 1.05, 0.08, 0.18, p);
    cyl(M.wood, 0, 1.6, 0, 0.035, 3.25, p, 8);
    const sg = geo('sail', () => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute([0.05, 0.3, 0, 0.05, 2.9, 0, 1.0, 0.55, 0], 3));
      g.computeVertexNormals();
      return g;
    });
    const sail = M.fabric.clone();
    sail.side = T.DoubleSide;
    add(sg, sail, 0, 0.15, 0, 1, 1, 1, 0, 0, 0, p);
  }
  boat(-1.5, 21.3, 0.1);
  boat(4.4, 19.8, -0.38);
  // Human-scale streets: lamps, cafe tables, benches, planters and garden courts.
  for (const [x, z, a] of [
    [-6, 3, 0],
    [-12, 8, 0.3],
    [7, 4, 0],
    [1, 13, 0],
    [12, -9, 0],
    [-2, -8, 0],
  ]) {
    tree(x, z, 0.68);
    bench(x + 1.0, z, a);
  }
  for (const [x, z] of [
    [-5, 1],
    [5, -3],
    [-8, 7],
    [7, 7],
    [3, 15],
    [-13, -2],
    [11, -9],
  ]) {
    cyl(M.iron, x, 2.28, z, 0.04, 2.4);
    box(M.iron, x, 3.4, z, 0.34, 0.07, 0.34);
    box(M.fabric, x, 3.61, z, 0.27, 0.29, 0.27);
    cone(M.iron, x, 3.94, z, 0.28, 0.21, I, 4);
    cyl(M.iron, x, 1.16, z, 0.13, 0.23, I, 12);
  }
  for (const [x, z] of [
    [-10, 3.1],
    [-8.3, 3.1],
    [10, 12.9],
  ]) {
    cyl(M.iron, x, 1.45, z, 0.035, 0.8, I, 8);
    cyl(M.wood, x, 1.87, z, 0.44, 0.09, I, 24);
    for (let a = 0; a < 3; a++) {
      const t = (a / 3) * TAU;
      box(M.wood, x + Math.cos(t) * 0.65, 1.48, z + Math.sin(t) * 0.65, 0.3, 0.08, 0.3);
    }
  }
  // Street names are geometry-free canvas signs, embedded locally (no fonts/CDN).
  function sign(text, x, y, z, angle = 0, width = 1.3) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ede3c9';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#7f8c7e';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#3b514d';
    ctx.font = '500 48px Segoe UI, Microsoft YaHei';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 66);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = w.renderer.capabilities.getMaxAnisotropy();
    const m = new T.MeshStandardMaterial({ map: tex, roughness: 0.9 }),
      mesh = new T.Mesh(new T.PlaneGeometry(width, width / 4), m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = angle;
    scene.add(mesh);
  }
  sign('CAFFÈ', -9, 2.84, 3.63, Math.PI, 1.25);
  sign('ATLAS', 10.59, 3.03, 11.96, -0.12, 1.1);
  // Finalize instance batches. Static shadow maps are refreshed only as the
  // sediment changes; the repeated detail doesn't multiply draw calls.
  let instances = 0;
  for (const b of batches.values()) {
    const mesh = new T.InstancedMesh(b.g, b.m, b.a.length);
    b.a.forEach((mat, i) => mesh.setMatrixAt(i, mat));
    mesh.castShadow = b.m !== M.glass;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    scene.add(mesh);
    instances += b.a.length;
  }
  w.townStats = { instances, batches: batches.size, buildings: buildingCount };
  w.landmarkGroups = landmarks.map((l) => {
    const g = new T.Group();
    g.position.set(l.x, 1.08, l.z);
    scene.add(g);
    return g;
  });
  w.lenses = [];
  w.paths = [];
  for (let i = 0; i < 3; i++) w.makeBeam(landmarks[i].x, 1.15, landmarks[i].z, i);
}
