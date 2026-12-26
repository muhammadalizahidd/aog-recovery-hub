import * as THREE from 'three';

// The aircraft on the front page, built from cross-sections in code. It is a fictional type (SJ-200)
// in a fictional livery, so no real airline or photograph is involved. Units are metres, nose along +x.

// `theme=navy` in the address of the picture page gives the colours of the second theme.
export const NAVY = new URLSearchParams(location.search).get('theme') === 'navy';
/** The same shade in blue where the first theme has green. */
export const shade = (hex: string) => {
  const c = new THREE.Color(hex);
  const h = c.getHSL({ h: 0, s: 0, l: 0 });
  if (NAVY && h.h > 0.3 && h.h < 0.5) c.setHSL(0.592, h.s * 0.9, h.l);
  return `#${c.getHexString()}`;
};
const GREEN = NAVY ? '#16304f' : '#0b4634';
const GOLD = NAVY ? '#dcae68' : '#f0b429';
const PAPER = '#f3f4ee';
const LENGTH = 35;
const NOSE = 17.5;

type P3 = [number, number, number];
type Ring = P3[];

/** Joins rings of points into one smooth surface. `along` is where each ring lies on its paint, from 0 to 1. */
function loft(rings: Ring[], along = rings.map((_, i) => i / (rings.length - 1))) {
  const n = rings[0].length;
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  rings.forEach((ring, i) => ring.forEach((p, j) => {
    pos.push(...p);
    uv.push(along[i], j / (n - 1));
  }));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // The first and last point of each ring are the same place, so their normals must agree.
  const nm = g.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  rings.forEach((_, i) => {
    const a = i * n;
    const b = a + n - 1;
    v.fromBufferAttribute(nm, a).add(w.fromBufferAttribute(nm, b)).normalize();
    nm.setXYZ(a, v.x, v.y, v.z);
    nm.setXYZ(b, v.x, v.y, v.z);
  });
  return g;
}

/** The same rings as thin lines, for the see-through view. */
function wires(rings: Ring[], everyRing = 1, everyPoint = 4) {
  const pos: number[] = [];
  rings.forEach((r, i) => {
    if (i % everyRing === 0) for (let j = 0; j < r.length - 1; j++) pos.push(...r[j], ...r[j + 1]);
    if (i < rings.length - 1) for (let j = 0; j < r.length - 1; j += everyPoint) pos.push(...r[j], ...rings[i + 1][j]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Smooth interpolation through a table of [position, ...values]. */
function table(rows: number[][]) {
  return (s: number) => {
    let i = 0;
    while (i < rows.length - 2 && s > rows[i + 1][0]) i++;
    const [a, b] = [rows[i], rows[i + 1]];
    const t = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0])));
    return a.slice(1).map((y1, k) => {
      const y2 = b[k + 1];
      const p = rows[i - 1];
      const q = rows[i + 2];
      const h = b[0] - a[0];
      const m1 = p ? ((y2 - p[k + 1]) / (b[0] - p[0])) * h : (y2 - y1) * 1.4;
      const m2 = q ? ((q[k + 1] - y1) / (q[0] - a[0])) * h : y2 - y1;
      const [t2, t3] = [t * t, t * t * t];
      return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * y2 + (t3 - t2) * m2;
    });
  };
}

// Distance from the nose, half height, half width, height of the centre.
const BODY = table([
  // A round tip just under the middle, a windscreen that is steeper than the nose below it, then the full cabin.
  [0, 0.01, 0.01, -0.36], [0.03, 0.18, 0.19, -0.36], [0.12, 0.36, 0.38, -0.36], [0.45, 0.66, 0.72, -0.35], [1.1, 0.96, 1.07, -0.33], [1.7, 1.16, 1.3, -0.28],
  [2.7, 1.49, 1.54, -0.12], [3.6, 1.665, 1.68, -0.03], [4.6, 1.75, 1.755, 0], [5.6, 1.77, 1.77, 0], [8, 1.77, 1.77, 0], [22, 1.77, 1.77, 0], [24.5, 1.7, 1.69, 0.07],
  [27, 1.44, 1.42, 0.3], [30, 0.97, 0.95, 0.72], [33, 0.47, 0.46, 1.13], [34.6, 0.23, 0.22, 1.32], [35, 0.06, 0.06, 1.36],
]);
const bodyPoint = (s: number, a: number): P3 => {
  const [h, w, y] = BODY(s);
  return [NOSE - s, y + Math.cos(a) * h, Math.sin(a) * w];
};
const bodyRings = (stations: number[], n: number) =>
  stations.map((s) => Array.from({ length: n + 1 }, (_, j) => bodyPoint(s, (j / n) * Math.PI * 2)));

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d')!);
  const t = new THREE.CanvasTexture(el);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Paint for the fuselage. Across: nose to tail. Down: around the body, starting at the top. */
function bodyPaint(glow: boolean) {
  const W = 4096;
  const H = 2048;
  const X = (s: number) => (s / LENGTH) * W;
  const Y = (deg: number) => (deg / 360) * H;
  const both = (c: CanvasRenderingContext2D, f: () => void) => {
    f();
    c.save();
    c.translate(0, H);
    c.scale(1, -1);
    f();
    c.restore();
  };
  // The lights need less detail than the paint.
  const k = glow ? 0.5 : 1;
  return canvas(W * k, H * k, (c) => {
    c.scale(k, k);
    c.fillStyle = glow ? '#000' : PAPER;
    c.fillRect(0, 0, W, H);
    if (!glow) {
      both(c, () => {
        // Belly and tail in green, with a gold edge that climbs toward the fin.
        const edge = (o: number) => {
          c.beginPath();
          c.moveTo(X(-0.2), Y(180 + o));
          c.bezierCurveTo(X(2.4), Y(122 + o), X(17), Y(126 + o), X(22), Y(104 + o));
          c.bezierCurveTo(X(25), Y(88 + o), X(26.5), Y(52 + o), X(28.2), Y(-6 + o));
          c.lineTo(W, Y(-6));
          c.lineTo(W, H / 2 + 1);
          c.lineTo(0, H / 2 + 1);
        };
        c.fillStyle = GOLD;
        edge(-3.4);
        c.fill();
        c.fillStyle = GREEN;
        edge(0);
        c.fill();
        // Skin joints
        c.strokeStyle = 'rgba(20,50,40,.2)';
        c.lineWidth = 2;
        for (const s of [5.4, 8.6, 11.8, 15, 18.2, 21.4, 24.6, 27.4, 30.4]) { c.beginPath(); c.moveTo(X(s), 0); c.lineTo(X(s), H / 2); c.stroke(); }
        for (const d of [34, 61, 112]) { c.beginPath(); c.moveTo(X(4), Y(d)); c.lineTo(X(29), Y(d)); c.stroke(); }
        // Doors
        c.strokeStyle = 'rgba(16,48,38,.62)';
        c.lineWidth = 4;
        for (const [s, w] of [[5.75, 0.95], [24.3, 0.85]]) { c.beginPath(); c.roundRect(X(s), Y(60), X(w), Y(56), 22); c.stroke(); }
        c.beginPath(); c.roundRect(X(14.4), Y(66), X(0.6), Y(30), 16); c.stroke();
        c.fillStyle = 'rgba(16,48,38,.7)';
        c.fillRect(X(6.05), Y(92), X(0.34), 6);
      });
      for (const flip of [false, true]) {
        c.save();
        c.translate(X(10.9), flip ? H - Y(101) : Y(101)); // Below the windows, out of the lamp reflections
        c.scale(flip ? -1 : 1, flip ? -1 : 1);
        c.fillStyle = GREEN;
        c.font = "600 84px 'Mona Sans Variable', sans-serif";
        c.textAlign = 'center';
        c.fillText('N0472R', 0, 30);
        c.restore();
      }
    }
    both(c, () => {
      // Cabin windows
      for (let i = 0; i < 27; i++) {
        const s = 7.35 + i * 0.62;
        const lit = [3, 4, 5, 9, 10, 14, 15, 16, 17, 21, 22].includes(i);
        c.fillStyle = glow ? (lit ? '#ffc861' : '#1a1204') : '#0b1a15';
        c.beginPath();
        c.roundRect(X(s), Y(76), X(0.27), Y(13), 15);
        c.fill();
      }
      // Cockpit glass: a front, a middle and a side pane
      const pane = (pts: number[][], shade: string) => {
        c.fillStyle = shade;
        c.beginPath();
        pts.forEach(([s, d], i) => (i ? c.lineTo(X(s), Y(d)) : c.moveTo(X(s), Y(d))));
        c.closePath();
        c.fill();
        if (!glow) { c.strokeStyle = '#26443a'; c.lineWidth = 5; c.stroke(); }
      };
      const a = glow ? '#150e04' : '#07130f';
      pane([[1.8, 2.5], [2.56, 2.5], [2.62, 30], [1.88, 35]], a);
      pane([[1.91, 37.5], [2.66, 32], [3.06, 55], [2.32, 65]], a);
      pane([[2.42, 66], [3.15, 56.5], [3.8, 63], [3.62, 74], [2.86, 77]], a);
    });
  });
}

/** An aerofoil around a line from leading edge to trailing edge. `up` is the direction of its thickness. */
function foil(le: P3, chord: number, thick: number, up: P3, n = 22): Ring {
  const half = Array.from({ length: n + 1 }, (_, i) => {
    const x = (1 - Math.cos((i / n) * Math.PI)) / 2;
    return [x, 5 * thick * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4)];
  });
  const at = (x: number, t: number): P3 => [le[0] - x * chord, le[1] + t * chord * up[1], le[2] + t * chord * up[2]];
  return [...[...half].reverse().map(([x, t]) => at(x, t)), ...half.slice(1).map(([x, t]) => at(x, -t * 0.8))];
}

function between(a: Ring[], steps: number) {
  const out: Ring[] = [];
  for (let i = 0; i < a.length - 1; i++) {
    const n = i === a.length - 2 ? steps + 1 : steps;
    for (let k = 0; k < n; k++) out.push(a[i].map((p, j) => p.map((v, c) => v + (a[i + 1][j][c] - v) * (k / steps)) as P3));
  }
  return out;
}

export type Aircraft = {
  group: THREE.Group;
  /** 0 is painted metal, 1 is see-through. */
  xray: (t: number) => void;
  gear: (down: number) => void;
  /** Brightness of the cabin windows. */
  cabin: (power: number) => void;
  spin: (angle: number) => void;
  /** Where the failed valve is, for the label on the page. */
  valve: THREE.Object3D;
};

export function buildAircraft(): Aircraft {
  const group = new THREE.Group();
  const lines = new THREE.Group();
  const skin: THREE.Material[] = [];
  const std = (o: THREE.MeshPhysicalMaterialParameters) => {
    const m = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, ...o });
    skin.push(m);
    return m;
  };
  const paint = std({ map: bodyPaint(false), emissiveMap: bodyPaint(true), emissive: '#ffffff', emissiveIntensity: 1.5, roughness: 0.32, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.12 });
  const white = std({ color: shade('#dfe4de'), roughness: 0.38, metalness: 0.12, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const green = std({ color: GREEN, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.1 });
  const metal = std({ color: shade('#c9d1cc'), roughness: 0.18, metalness: 1 });
  const dark = std({ color: shade('#161d1a'), roughness: 0.6, metalness: 0.4 });
  const rubber = std({ color: shade('#0d1110'), roughness: 0.9 });
  const wire = new THREE.LineBasicMaterial({ color: shade('#bfe0cf'), transparent: true, opacity: 0, depthWrite: false });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const draw = (rings: Ring[], ringStep: number, pointStep: number, parent: THREE.Object3D = lines) => {
    parent.add(new THREE.LineSegments(wires(rings, ringStep, pointStep), wire));
  };

  // Fuselage
  const stations: number[] = [];
  for (let i = 0; i <= 130; i++) { const t = i / 130; stations.push(LENGTH * (t < 0.3 ? (t / 0.3) ** 2 * 0.2 : 0.2 + ((t - 0.3) / 0.7) * 0.8)); }
  // The rings are closer together at the nose, so the paint must follow their real distance.
  add(loft(bodyRings(stations, 72), stations.map((s) => s / LENGTH)), paint);
  draw(bodyRings([0.4, 1.1, 2, 3.1, 4.3, ...Array.from({ length: 25 }, (_, i) => 5.6 + i * 1.12), 34.4], 40), 1, 5);

  // Wing to body fairing
  add(loft(Array.from({ length: 29 }, (_, i) => {
    const t = i / 28;
    const k = Math.min(1, (Math.sin(t * Math.PI) * 1.5) ** 0.7) + 0.02;
    return Array.from({ length: 49 }, (_, j) => { const a = (j / 48) * Math.PI * 2; return [5.4 - t * 10.6, -1.2 + Math.cos(a) * 0.86 * k, Math.sin(a) * 2.05 * k] as P3; });
  })), green);

  for (const side of [1, -1]) {
    const flat: P3 = [0, 1, 0];
    const wing = between([
      foil([5.1, -1.0, 1.0 * side], 7.2, 0.13, flat),
      foil([1.9, -0.55, 6 * side], 4.25, 0.115, flat),
      foil([-3.9, 0.42, 15.6 * side], 1.75, 0.1, flat),
      foil([-4.55, 0.72, 16.35 * side], 1.5, 0.095, [0, 0.8, -0.6 * side]),
      foil([-5.15, 1.45, 16.85 * side], 1.2, 0.09, [0, 0.35, -0.94 * side]),
      foil([-6.0, 2.75, 17.15 * side], 0.7, 0.08, [0, 0.1, -1 * side]),
    ], 6);
    add(loft(wing.slice(0, 13)), white);
    add(loft(wing.slice(12, 19)), white);
    add(loft(wing.slice(18)), green);
    draw(wing, 2, 6);
    // Joints of the flaps and ailerons, slightly above the surface
    const joint = new THREE.LineBasicMaterial({ color: shade('#7f8d86'), transparent: true });
    skin.push(joint);
    const at = (r: number, f: number) => { const ring = wing[r]; const p = ring[Math.round((1 - f) * 22)]; return new THREE.Vector3(p[0], p[1] + 0.012, p[2]); };
    const seam = (pts: THREE.Vector3[]) => group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), joint));
    seam([at(1, 0.72), at(6, 0.72), at(12, 0.72)]);
    seam([at(1, 0.14), at(6, 0.14), at(12, 0.14)]);
    for (const r of [6, 9, 11]) seam([at(r, 0.72), at(r, 1)]);
    // Fairings of the flap tracks
    for (const [z, x, y, s] of [[4.2, -1.9, -0.86, 1], [7.7, -2.5, -0.5, 0.86], [10.8, -3.35, -0.2, 0.7]]) {
      const pod = add(new THREE.SphereGeometry(1, 18, 12), white);
      pod.scale.set(1.25 * s, 0.2 * s, 0.17 * s);
      pod.position.set(x, y, z * side);
    }

    const tail = between([foil([-12.1, 0.95, 0.5 * side], 3.7, 0.1, flat), foil([-15.7, 1.4, 6.2 * side], 1.45, 0.09, flat)], 8);
    add(loft(tail), white);
    draw(tail, 2, 6);

    // Engine
    const pod = new THREE.Group();
    pod.position.set(3.55, -2.12, 5.7 * side);
    group.add(pod);
    const lathe = (pts: number[][], m: THREE.Material) => { const g = new THREE.LatheGeometry(pts.map(([x, r]) => new THREE.Vector2(r, x)), 56); g.rotateZ(-Math.PI / 2); return add(g, m, pod); };
    lathe([[1.86, 0.98], [1.98, 1.03], [2.02, 1.1], [1.96, 1.18], [1.82, 1.23]], metal);
    lathe([[1.82, 1.23], [1.2, 1.31], [0.3, 1.34], [-0.7, 1.26], [-1.6, 1.06], [-1.95, 0.95]], green);
    lathe([[1.86, 0.98], [1.5, 0.95], [1.1, 0.98]], metal);
    lathe([[-1.95, 0.95], [-1.9, 0.88], [-0.4, 0.95]], dark);
    lathe([[-0.9, 0.72], [-1.9, 0.64], [-2.5, 0.46]], metal);
    lathe([[-1.9, 0.38], [-2.5, 0.34], [-3.05, 0.02]], dark);
    lathe([[1.0, 0.97], [0.98, 0.02]], dark);
    const fan = new THREE.Group();
    fan.name = 'fan';
    pod.add(fan);
    const blade = loft([0.26, 0.6, 0.94].map((r, i) => {
      const tw = [0.5, 0.85, 1.1][i];
      return [-0.09, 0.09, -0.09].map((c) => [1.12 + Math.cos(tw) * c * 1.4, r, Math.sin(tw) * c * 1.5] as P3);
    }));
    for (let i = 0; i < 22; i++) { const b = new THREE.Mesh(blade, metal); b.rotation.x = (i / 22) * Math.PI * 2; fan.add(b); }
    const cone = new THREE.SphereGeometry(1, 28, 18);
    const spinner = new THREE.Mesh(cone, dark);
    spinner.scale.set(0.5, 0.3, 0.3);
    spinner.position.x = 1.12;
    fan.add(spinner);
    const ring = (x: number, r: number): Ring => Array.from({ length: 41 }, (_, j) => [x, Math.cos((j / 40) * Math.PI * 2) * r, Math.sin((j / 40) * Math.PI * 2) * r]);
    const podLines = new THREE.Group();
    podLines.position.copy(pod.position);
    lines.add(podLines);
    draw([ring(2, 1.1), ring(1.6, 1.26), ring(1, 1.32), ring(0.3, 1.34), ring(-0.4, 1.3), ring(-1.1, 1.18), ring(-1.9, 0.95), ring(-2.5, 0.46)], 1, 4, podLines);
    draw([ring(1, 0.5), ring(0.2, 0.55), ring(-0.6, 0.5), ring(-1.4, 0.55)], 1, 8, podLines);
    // Pylon
    add(loft(between([foil([4.6, -1.12, 5.7 * side], 5.4, 0.075, [0, 0, 1]), foil([3.9, -0.62, 5.7 * side], 4.9, 0.075, [0, 0, 1])], 2)), white);
  }

  // Fin
  const fin = between([foil([-8.4, 1.55, 0], 7.4, 0.075, [0, 0, 1]), foil([-10.6, 2.75, 0], 5.35, 0.1, [0, 0, 1]), foil([-15.55, 8.1, 0], 2.45, 0.09, [0, 0, 1])], 8);
  const mark = canvas(1024, 512, (c) => {
    // Across: root to tip. Down: around the section, trailing edge to nose and back.
    c.fillStyle = GREEN;
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = GOLD;
    for (const y of [(v: number) => v, (v: number) => 512 - v]) {
      c.beginPath(); c.moveTo(470, y(0)); c.lineTo(600, y(0)); c.lineTo(960, y(256)); c.lineTo(870, y(256)); c.closePath(); c.fill();
      c.beginPath(); c.moveTo(330, y(0)); c.lineTo(385, y(0)); c.lineTo(760, y(256)); c.lineTo(715, y(256)); c.closePath(); c.fill();
    }
  });
  add(loft(fin), std({ map: mark, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }));
  draw(fin, 2, 6);

  // Landing gear
  const gear = new THREE.Group();
  group.add(gear);
  const tube = (a: P3, b: P3, r: number, m: THREE.Material) => {
    const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const t = add(new THREE.CylinderGeometry(r, r, p.distanceTo(q), 14), m, gear);
    t.position.copy(p).add(q).multiplyScalar(0.5);
    t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.sub(p).normalize());
  };
  const wheel = (x: number, z: number, r: number, w: number) => {
    const tyre = add(new THREE.TorusGeometry(r * 0.72, r * 0.28, 14, 34), rubber, gear);
    tyre.scale.z = w / (r * 0.56);
    tyre.position.set(x, GROUND + r, z);
    const hub = add(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w * 0.72, 24), metal, gear);
    hub.rotation.x = Math.PI / 2;
    hub.position.copy(tyre.position);
  };
  tube([12.4, -1.3, 0], [12.7, GROUND + 0.42, 0], 0.1, metal);
  tube([11.2, -1.4, 0], [12.6, -2.6, 0], 0.055, metal);
  wheel(12.7, 0.24, 0.42, 0.24);
  wheel(12.7, -0.24, 0.42, 0.24);
  for (const s of [1, -1]) {
    tube([-0.9, -0.9, 3.1 * s], [-0.9, GROUND + 0.58, 2.9 * s], 0.15, metal);
    tube([-0.9, -1.1, 1.3 * s], [-0.9, -2.5, 2.9 * s], 0.075, metal);
    wheel(-0.9, 2.9 * s + 0.36, 0.58, 0.36);
    wheel(-0.9, 2.9 * s - 0.36, 0.58, 0.36);
    const door = add(new THREE.BoxGeometry(1.1, 1.25, 0.05), green, gear);
    door.position.set(-0.9, -1.75, 3.42 * s);
  }

  // The failed bleed air valve, in the left engine
  const valve = new THREE.Group();
  valve.position.set(2.7, -1.72, -5.7);
  const hot = new THREE.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3 });
  {
    const part = (g: THREE.BufferGeometry, x: number, y: number, z: number, rz = 0) => { const m = new THREE.Mesh(g, hot); m.position.set(x, y, z); m.rotation.z = rz; valve.add(m); };
    part(new THREE.CylinderGeometry(0.2, 0.2, 0.62, 28), 0, 0, 0, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 28), 0.32, 0, 0, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.3, 0.3, 0.08, 28), -0.32, 0, 0, Math.PI / 2);
    part(new THREE.CylinderGeometry(0.09, 0.09, 0.4, 18), 0, 0.3, 0);
    part(new THREE.CylinderGeometry(0.22, 0.22, 0.2, 24), 0, 0.55, 0);
  }
  valve.visible = false;
  group.add(valve, lines);
  lines.visible = false;

  const base = skin.map((m) => m.opacity);
  return {
    group,
    valve,
    xray(t) {
      const seen = 1 - t * 0.93;
      skin.forEach((m, i) => {
        const clear = t > 0.002;
        if (m.transparent !== clear) { m.transparent = clear; m.needsUpdate = true; }
        m.opacity = base[i] * seen;
        m.depthWrite = t < 0.4;
      });
      wire.opacity = 0.62 * t;
      lines.visible = valve.visible = t > 0.02;
      valve.scale.setScalar(0.4 + 0.9 * t);
    },
    cabin(power) { paint.emissiveIntensity = power; },
    gear(down) {
      gear.visible = down > 0.02;
      gear.position.y = (1 - down) * 2.1;
    },
    spin(angle) {
      group.traverse((o) => { if (o.name === 'fan') o.rotation.x = angle; });
    },
  };
}

/** Height of the ground below the middle of the body. */
export const GROUND = -4.05;
