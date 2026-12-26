import * as THREE from 'three';
import { GROUND, NAVY, buildAircraft, shade } from './aircraft';

// The scene that the site's pictures are taken from: one aircraft on a wet stand at night, the same
// aircraft seen through its skin, and the same aircraft leaving at dawn. See README.md.

/** `cam` looks at the aircraft from anywhere else: eye x y z, target x y z, lens. */
export type Shot = { stand: number; xray: number; leave: number; cam?: number[] };
export type Stage = {
  set: (s: Shot) => void;
  /** Where the failed valve is in the picture, from 0 to 1. */
  valveAt: () => { x: number; y: number };
  /** `show` is the whole picture, the aircraft cut out, or the background alone. */
  develop: (passes: number, show?: 'all' | 'jet' | 'back') => Promise<HTMLCanvasElement>;
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (t: number) => Math.min(1, Math.max(0, t));

function sky() {
  const uniforms = { dawn: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms,
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      varying vec3 d; uniform float dawn;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = .5, s = 0.; for(int i=0;i<5;i++){ s += a*noise(p); p = p*2.03 + 7.1; a *= .5; } return s; }
      void main(){
        float h = max(d.y, 0.);
        vec3 sun = normalize(mix(vec3(-.55, .02, .84), vec3(-.9, .05, .35), dawn));
        float s = max(dot(normalize(d), sun), 0.);
        vec3 night = mix(${NAVY ? 'vec3(.012,.026,.050)' : 'vec3(.010,.034,.024)'}, ${NAVY ? 'vec3(.002,.0052,.0115)' : 'vec3(.0015,.0078,.0055)'}, pow(smoothstep(0., .5, h), .6));
        night += vec3(.42,.21,.035) * pow(s, 10.) * exp(-h*13.) + vec3(.052,.036,.009) * exp(-h*20.);
        vec3 day = mix(vec3(.98,.78,.42), ${NAVY ? 'vec3(.36,.47,.60)' : 'vec3(.33,.52,.36)'}, smoothstep(0., .34, h));
        day = mix(day, ${NAVY ? 'vec3(.09,.17,.30)' : 'vec3(.10,.27,.21)'}, smoothstep(.22, .95, h));
        day += vec3(1.,.66,.22) * pow(s, 22.) * .9 + vec3(1.2,1.,.7) * pow(s, 900.);
        vec2 q = d.xz / (abs(d.y) + .16);
        float c = smoothstep(.46, .82, fbm(q*1.05 + 3.)) * smoothstep(.0, .10, abs(d.y));
        day = mix(day, vec3(1.,.90,.70) * (.72 + .5*pow(s, 3.)), c * .62);
        night = mix(night, night*1.5 + ${NAVY ? 'vec3(.001,.002,.005)' : 'vec3(.001,.004,.003)'}, c * .7);
        // Below the horizon there is haze, so that the aircraft never meets a hard edge.
        if (d.y < 0.) { day = mix(vec3(.98,.80,.48), ${NAVY ? 'vec3(.22,.32,.45)' : 'vec3(.20,.38,.29)'}, smoothstep(0., .5, -d.y));
          float k = smoothstep(.36,.78,fbm(q*1.6)); day = mix(day, vec3(1.,.90,.72), k*.7*smoothstep(0.,.06,-d.y)); }
        vec3 col = mix(night, day, dawn);
        col += (hash(gl_FragCoord.xy) - .5) / 160.;
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  });
  return { mesh: new THREE.Mesh(new THREE.SphereGeometry(400, 48, 32), mat), uniforms };
}

/** What the paint reflects: a dark room with long lamps and a warm horizon. */
function surroundings(renderer: THREE.WebGLRenderer, day: boolean) {
  const s = new THREE.Scene();
  const panel = (color: string, power: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(shade(color)).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  s.background = new THREE.Color(shade(day ? '#7d9a85' : '#07140f'));
  if (day) {
    panel('#ffe2a8', 5, 60, 14, -40, 3, 14);
    panel('#eef4ea', 1.5, 80, 60, 0, 45, 0);
    panel('#b9b489', 0.55, 90, 60, 0, -40, 0);
  } else {
    panel('#fff3d9', 8, 30, 3, 14, 24, -22);
    panel('#fff3d9', 6, 26, 3, -14, 26, 18);
    panel('#e8f5ec', 2.4, 5, 22, 34, 14, 16);
    panel('#f0b429', 1.3, 90, 5, -30, 1, 34);
    panel('#173c2e', 1.2, 90, 40, 0, -30, 0);
  }
  const gen = new THREE.PMREMGenerator(renderer);
  const t = gen.fromScene(s, 0.035).texture;
  gen.dispose();
  return t;
}

function noiseCanvas(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement('canvas');
  el.width = el.height = size;
  draw(el.getContext('2d')!);
  return new THREE.CanvasTexture(el);
}

export function createStage(el: HTMLCanvasElement): Stage {
  const phone = () => el.width < el.height;
  const renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 900);
  const envNight = surroundings(renderer, false);
  const envDay = surroundings(renderer, true);
  scene.environment = envNight;
  const dome = sky();
  scene.add(dome.mesh);

  const jet = buildAircraft();
  scene.add(jet.group);

  // Everything on the ground goes away together when the aircraft leaves.
  const stand = new THREE.Group();
  scene.add(stand);
  // Wet concrete: a dark sheet over a mirrored copy. Puddles let more of the copy through.
  // The copy shares its shapes and paint with the aircraft, so it costs no extra memory.
  const copy = jet.group.clone();
  copy.scale.y = -1;
  copy.position.y = GROUND * 2;
  stand.add(copy);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const wet = noiseCanvas(1024, (c) => {
    c.fillStyle = '#dcdcdc';
    c.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 340; i++) {
      const [x, y, r] = [rnd() * 1024, rnd() * 1024, 20 + rnd() * 90];
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const v = rnd() > 0.5 ? '150,150,150' : '246,246,246';
      g.addColorStop(0, `rgba(${v},.36)`);
      g.addColorStop(1, `rgba(${v},0)`);
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  wet.wrapS = wet.wrapT = THREE.RepeatWrapping;
  wet.repeat.set(7, 7);
  wet.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshStandardMaterial({ color: shade('#12271f'), roughness: 0.42, metalness: 0.15, alphaMap: wet, transparent: true, opacity: 1, envMapIntensity: 0.5 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = GROUND;
  floor.receiveShadow = true;
  floor.renderOrder = 1;
  stand.add(floor);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), new THREE.MeshBasicMaterial({ color: shade('#071610') }));
  under.rotation.x = -Math.PI / 2;
  under.position.y = GROUND - 13;
  stand.add(under);

  // Painted lines: the gold line leads into the stand and stops under the nose wheel.
  const paint = (color: string, w: number, d: number, x: number, z: number, glow = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color, roughness: 0.55, emissive: color, emissiveIntensity: glow, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, GROUND + 0.015, z);
    m.receiveShadow = true;
    m.renderOrder = 2;
    stand.add(m);
  };
  paint('#f0b429', 100, 0.34, -36.2, 0, 0.32);
  paint('#f0b429', 0.42, 7, 14.4, 0, 0.32);
  for (const z of [-19.5, 19.5]) paint('#cfd8d1', 62, 0.2, -4, z, 0.06);
  for (let i = 0; i < 9; i++) paint('#cfd8d1', 1.6, 0.2, 27.2, -19 + i * 4.75, 0.06);
  // Contact shadow
  const soft = noiseCanvas(256, (c) => { const g = c.createRadialGradient(128, 128, 0, 128, 128, 128); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 256, 256); });
  for (const [w, d, x, z] of [[38, 8, 0, 0], [13, 32, -1, 0], [4, 3, 12.7, 0], [5, 9, -0.9, 0]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, opacity: 0.5 }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, GROUND + 0.03, z);
    m.renderOrder = 3;
    stand.add(m);
  }

  // The airport behind: buildings, their windows and edge lights
  const box = (w: number, h: number, d: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: shade('#0a1a14'), roughness: 0.8 }));
    m.position.set(x, GROUND + h / 2, z);
    stand.add(m);
  };
  box(16, 4.6, 300, -150, 90); box(18, 8, 60, -152, 120); box(150, 6, 16, 10, 158); box(52, 10, 18, -40, 160);
  const dots: number[] = [];
  const tint: number[] = [];
  const dot = (x: number, y: number, z: number, c: string, k = 1) => { dots.push(x, y, z); const t = new THREE.Color(c).multiplyScalar(k); tint.push(t.r, t.g, t.b); };
  for (let i = 0; i < 110; i++) dot(-141.5, GROUND + 1.4 + (i % 2) * 1.6, -40 + i * 2.1, '#ffcf7a', 0.2 + rnd() * 0.9);
  for (let i = 0; i < 84; i++) dot(-62 + i * 1.75, GROUND + 1.6 + (i % 2) * 2.2, 149.5, '#ffd891', 0.2 + rnd() * 0.9);
  for (let i = 0; i < 34; i++) dot(-70, GROUND + 0.3, -70 + i * 6.4, '#58c08a', 0.9);
  for (let i = 0; i < 30; i++) dot(-110 + i * 7, GROUND + 0.3, 82, '#58c08a', 0.8);
  const disc = noiseCanvas(64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.35, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 64, 64); });
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3));
  pg.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  stand.add(new THREE.Points(pg, new THREE.PointsMaterial({ size: 1.5, fog: false, map: disc, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  // Floodlight masts
  const lamp = (x: number, y: number, z: number, power: number, shadow = false) => {
    const l = new THREE.SpotLight('#fff0d2', power, 130, 0.72, 0.75, 1.55);
    l.position.set(x, y, z);
    l.target.position.set(0, -2, 0);
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.05; l.shadow.radius = 5; l.shadow.camera.near = 12; }
    stand.add(l, l.target);
  };
  lamp(16, 27, -30, 1050, true);
  lamp(-30, 24, -16, 1050);
  lamp(26, 20, 24, 700);

  const sun = new THREE.DirectionalLight('#ffd48a', 0);
  sun.position.set(-60, 14, 26);
  const fill = new THREE.HemisphereLight(shade('#cfe6d8'), '#6b5a30', 0);
  scene.add(sun, fill);
  const fog = new THREE.FogExp2(shade('#0b2018'), phone() ? 0.0046 : 0.0062);
  scene.fog = fog;

  // ---- What each part of the page shows
  const shot: Shot = { stand: 0, xray: 0, leave: 0 };
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  type Cam = [number, number, number, number, number, number, number];
  // eye x y z, target x y z, lens
  // Night shots share one camera position, so the see-through picture lies exactly over the painted one.
  const cams = (): Record<'open' | 'close' | 'away', Cam> => phone() ? {
    open: [71, 3, -53, -1.3, 21, -2.6, 47], close: [30, 0, -21, 3, 1, 0, 40], away: [44, -13, 34, 0, 0, 0, 40],
  } : {
    open: [36, -0.4, -27.5, 1.2, 4.1, 1.4, 31], close: [27, -1.2, -13.5, 5.5, 0.9, 5.5, 34], away: [44, -15, 28, 0, 0, 0, 34],
  };
  const pose = () => {
    const c = cams();
    const [a, b] = [clamp(shot.stand), clamp(shot.xray)];
    const v = shot.cam ?? (shot.leave > 0 ? c.away : c.open.map((o, i) => mix(o, c.close[i], a)));
    eye.set(v[0], v[1], v[2]);
    look.set(v[3], v[4], v[5]);
    camera.position.copy(eye);
    camera.lookAt(look);
    if (camera.fov !== v[6]) { camera.fov = v[6]; camera.updateProjectionMatrix(); }

    const away = shot.leave > 0;
    stand.visible = !away && b < 0.98;
    jet.xray(b);
    copy.visible = b < 0.4;
    (floor.material as THREE.MeshStandardMaterial).opacity = 1 - b;
    dome.uniforms.dawn.value = away ? 1 : 0;
    scene.environment = away ? envDay : envNight;
    scene.environmentIntensity = away ? 1 : mix(0.62, 0.5, b);
    jet.cabin(away ? 0 : 3.2 * (1 - b));
    scene.fog = away ? null : fog;
    sun.intensity = away ? 3.4 : 0;
    fill.intensity = away ? 0.85 : 0.25 * b;
    if (away) {
      jet.group.position.set(0, 0, 0);
      jet.group.rotation.set(-0.16, 0.02, 0.17, 'YZX');
      jet.gear(0);
      jet.spin(0.6);
    } else {
      jet.group.position.set(0, 0, 0);
      jet.group.rotation.set(0, 0, 0);
      jet.gear(1);
      jet.spin(0.2);
    }
  };

  const spot = new THREE.Vector3();
  const W = el.width;
  const H = el.height;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  const keys = [...stand.children].filter((o): o is THREE.SpotLight => o instanceof THREE.SpotLight).map((l) => ({ l, home: l.position.clone() }));
  const j = () => rnd() - 0.5;
  return {
    set: (s) => Object.assign(shot, s),
    valveAt() {
      pose();
      camera.updateMatrixWorld();
      jet.valve.getWorldPosition(spot).project(camera);
      return { x: (spot.x + 1) / 2, y: (1 - spot.y) / 2 };
    },
    /** Averages many slightly different passes: soft shadows, smooth edges, a blurred wet floor. */
    async develop(passes, show = 'all') {
      pose();
      const cutout = show === 'jet';
      jet.group.visible = show !== 'back';
      dome.mesh.visible = !cutout;
      const gl = renderer.getContext();
      const sum = new Float32Array(W * H * 4);
      const px = new Uint8Array(W * H * 4);
      for (let n = 0; n < passes; n++) {
        camera.setViewOffset(W, H, j(), j(), W, H);
        for (const { l, home } of keys) l.position.set(home.x + j() * 5, home.y + j() * 2, home.z + j() * 5);
        sun.position.set(-60 + j() * 8, 14 + j() * 5, 26 + j() * 8);
        const r = Math.abs(j()) * 2;
        copy.position.set(j() * 0.5 * r, GROUND * 2 - Math.abs(j()) * 0.9 * r, j() * 0.5 * r);
        renderer.setClearColor(0x000000, cutout ? 0 : 1);
        renderer.render(scene, camera);
        gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
        for (let i = 0; i < sum.length; i++) sum[i] += px[i];
        if (n % 4 === 3) await new Promise((r2) => setTimeout(r2));
      }
      const out = document.createElement('canvas');
      out.width = W; out.height = H;
      const c = out.getContext('2d')!;
      const img = c.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const from = ((H - 1 - y) * W + x) * 4;
        const to = (y * W + x) * 4;
        const alpha = sum[from + 3] / passes;
        // The passes are premultiplied; an image file is not.
        const k = alpha > 0 ? 255 / alpha : 0;
        for (let q = 0; q < 3; q++) img.data[to + q] = (sum[from + q] / passes) * k + (cutout ? 0 : j());
        img.data[to + 3] = alpha;
      }
      c.putImageData(img, 0, 0);
      return out;
    },
  };
}
