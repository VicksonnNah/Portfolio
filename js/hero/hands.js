// The two hands, drawn as light rather than skin.
//
// Human (left of frame, soft white-cyan): contour lines of an implicit hand
// surface plus points on that surface. Robotic (right, violet): the same
// skeleton mirrored, built from mechanical parts (octagonal phalanges, joint
// barrels, a bevelled palm plate with panel lines and tendon cables) drawn as
// their edges. Both assemble from drifting points, then reach until the index
// fingertips meet at TIMING.touch.

import { POSES, skeleton, humanField, humanContours, humanSurfacePoints } from './hand-geometry.js';

const HUMAN_COLOUR = '#a5f3fc';
const HUMAN_SCAN = '#ecfeff';
const ROBOT_COLOUR = '#c4b5fd';
const ROBOT_SCAN = '#f5f3ff';
const TILT = 0.62;          // rad about each hand's long axis: back of the hand towards the camera
const HUMAN_ANGLE = 0.2;    // rad: the human hand reaches slightly up
const ROBOT_ANGLE = 0.16;   // the robotic hand slightly down
const REACH_FROM = 15;      // cm each hand travels in during the entrance
const TIP_RADIUS = 0.6;     // index fingertip radius (cm)
const TOUCH_GAP = 0.18;     // cm left between the fingertips: the spark sits there
const SPAN = 52;            // cm the pair covers, fitted to the layout's hands box
// Forearms fade in from nothing at the far end of their geometry (along 0,
// x = -9 cm) to full at the wrist, squared so the tail falls off softly and
// no end of the arm ever reads as a cut.
const FOREARM_FADE = [0.0, 0.34];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ramp = (a, b, x) => clamp01((x - a) / (b - a));
const easeOutQuart = (x) => 1 - Math.pow(1 - x, 4);

// ---------------------------------------------------------------------------
const LINE_VERT = /* glsl */ `
  attribute vec3 aNormal;
  attribute float aAlong;
  uniform float uReveal;
  uniform vec2 uFade;
  varying float vAlpha;
  varying float vScan;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    float shade = 1.0;
    if (dot(aNormal, aNormal) > 0.25) {
      vec3 n = normalize(mat3(modelMatrix) * aNormal);
      vec3 v = normalize(cameraPosition - world.xyz);
      float facing = dot(n, v);
      // Far side dim, near side clear, silhouette a little brighter.
      shade = mix(0.16, 0.85, smoothstep(-0.3, 0.3, facing)) + pow(1.0 - abs(facing), 4.0) * 0.55;
    }
    float front = uReveal - aAlong;
    vScan = exp(-pow(front / 0.022, 2.0)) * step(0.0, uReveal) * (1.0 - step(1.12, uReveal));
    float fade = smoothstep(uFade.x, uFade.y, aAlong);
    vAlpha = shade * fade * fade * smoothstep(-0.005, 0.05, front);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const LINE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uScanColor;
  uniform float uOpacity;
  varying float vAlpha;
  varying float vScan;
  void main() {
    vec3 c = uColor * vAlpha + uScanColor * vScan * 1.4;
    gl_FragColor = vec4(c * uOpacity, 1.0);
  }
`;

const POINT_VERT = /* glsl */ `
  attribute vec3 aStart;
  attribute float aDelay;
  attribute float aSize;
  attribute float aAlong;
  uniform float uProgress;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uFade;
  uniform float uSettle;
  varying float vAlpha;
  void main() {
    float p = clamp((uProgress - aDelay * 0.42) / 0.58, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - p, 3.0);
    vec3 pos = mix(aStart, position, e);
    // Drift and swirl while in flight; a faint shimmer once in place.
    float ph = aDelay * 40.0;
    pos += vec3(sin(uTime * 1.3 + ph), cos(uTime * 1.1 + ph * 1.3), sin(uTime * 0.9 + ph * 0.7)) * (0.55 * (1.0 - e) + 0.03);
    vec4 world = modelMatrix * vec4(pos, 1.0);
    float twinkle = 0.7 + 0.3 * sin(uTime * 2.2 + ph * 3.0);
    float fade = smoothstep(uFade.x, uFade.y, aAlong);
    vAlpha = smoothstep(0.0, 0.25, uProgress - aDelay * 0.3) * mix(1.0, 0.5, uSettle * e) * twinkle * fade * fade;
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_PointSize = aSize * uPixelRatio * (1.0 + (1.0 - e) * 0.6);
  }
`;
const POINT_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0) discard;
    gl_FragColor = vec4(uColor * exp(-r * 3.5) * vAlpha * uOpacity, 1.0);
  }
`;

// ---------------------------------------------------------------------------
function lineMaterial(THREE, colour, scan) {
  return new THREE.ShaderMaterial({
    vertexShader: LINE_VERT,
    fragmentShader: LINE_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colour) }, uScanColor: { value: new THREE.Color(scan) },
      uOpacity: { value: 1 }, uReveal: { value: -1 }, uFade: { value: new THREE.Vector2(...FOREARM_FADE) },
    },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
}
function pointMaterial(THREE, colour) {
  return new THREE.ShaderMaterial({
    vertexShader: POINT_VERT,
    fragmentShader: POINT_FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(colour) }, uOpacity: { value: 1 }, uProgress: { value: 0 }, uTime: { value: 0 },
      uPixelRatio: { value: 1 }, uFade: { value: new THREE.Vector2(...FOREARM_FADE) }, uSettle: { value: 0 },
    },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
}

// Points that fly in: targets on the hand, starts scattered away from it.
function pointGeometry(THREE, targets, rand, { side, minX, span, sizes }) {
  const n = targets.length / 3;
  const start = new Float32Array(n * 3);
  const delay = new Float32Array(n);
  const size = new Float32Array(n);
  const along = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = targets[i * 3];
    along[i] = (x - minX) / span;
    // From behind the hand (the forearm side) and spread out.
    const r = 4 + rand() * 9;
    const a = rand() * Math.PI * 2;
    const b = rand() * 2 - 1;
    start[i * 3] = x - side * (6 + rand() * 14);
    start[i * 3 + 1] = targets[i * 3 + 1] + Math.cos(a) * r * Math.sqrt(1 - b * b);
    start[i * 3 + 2] = targets[i * 3 + 2] + Math.sin(a) * r * 0.6;
    // The wrist end settles first, the fingertips last.
    delay[i] = clamp01(along[i] * 0.75 + rand() * 0.25);
    size[i] = rand() < 0.08 ? sizes[1] : sizes[0] * (0.7 + rand() * 0.6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(targets, 3));
  geo.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
  geo.setAttribute('aDelay', new THREE.BufferAttribute(delay, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  return geo;
}

function lineGeometry(THREE, positions, normals, along) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aNormal', new THREE.BufferAttribute(normals || new Float32Array(positions.length), 3));
  geo.setAttribute('aAlong', new THREE.BufferAttribute(along, 1));
  return geo;
}

// Human hand data: from a worker when possible (keeps the page smooth).
function humanData(opts) {
  const params = { points: opts.points, seed: opts.seed, cell: opts.cell, step: opts.step };
  const inline = () => {
    let s = params.seed >>> 0 || 1;
    const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const field = humanField();
    const lines = humanContours(field, { cell: params.cell, step: params.step });
    return { ...lines, surface: humanSurfacePoints(field, params.points, rand).slice(), tip: field.skeleton.tip };
  };
  if (opts.inline || typeof Worker === 'undefined') return Promise.resolve(inline());
  return new Promise((resolve) => {
    let worker;
    try {
      worker = new Worker(new URL('./hand-worker.js', import.meta.url), { type: 'module' });
    } catch {
      resolve(inline());
      return;
    }
    worker.onmessage = (event) => { worker.terminate(); resolve(event.data); };
    worker.onerror = () => { worker.terminate(); resolve(inline()); };
    worker.postMessage(params);
  });
}

// ---------------------------------------------------------------------------
// Robotic hand: mechanical parts, collected as one set of line segments.
function robotLines(THREE) {
  const sk = skeleton(POSES.robot);
  const out = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Vector3();
  const addEdges = (geometry, matrix, threshold = 20) => {
    const edges = new THREE.EdgesGeometry(geometry, threshold);
    edges.applyMatrix4(matrix);
    out.push(edges.attributes.position.array);
    edges.dispose();
    geometry.dispose();
  };
  const addPolyline = (points, closed = false) => {
    const arr = [];
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      arr.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    out.push(new Float32Array(arr));
  };
  const circle = (centre, axis, radius, segments = 20) => {
    const a = new THREE.Vector3().copy(axis).normalize();
    const u = new THREE.Vector3().crossVectors(a, Math.abs(a.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    const w = new THREE.Vector3().crossVectors(a, u);
    const pts = [];
    for (let i = 0; i < segments; i++) {
      const t = i / segments * Math.PI * 2;
      pts.push(new THREE.Vector3().copy(centre).addScaledVector(u, Math.cos(t) * radius).addScaledVector(w, Math.sin(t) * radius));
    }
    addPolyline(pts, true);
  };
  // A prism along a -> b, flat face up.
  const segment = (a, b, r1, r2, sides = 8, gap = 0.32) => {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const dir = tmp.subVectors(B, A);
    const len = dir.length();
    dir.normalize();
    const geo = new THREE.CylinderGeometry(r2, r1, Math.max(0.2, len - gap), sides, 1);
    geo.rotateY(Math.PI / sides);
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    const m = new THREE.Matrix4().compose(new THREE.Vector3().addVectors(A, B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
    addEdges(geo, m, 10);
    return { A, B, dir: dir.clone(), len };
  };
  // A joint barrel across the finger (the hinge axis).
  const joint = (p, dir, r) => {
    const axis = new THREE.Vector3().crossVectors(up, dir).normalize();
    const geo = new THREE.CylinderGeometry(r * 0.56, r * 0.56, r * 1.95, 14, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(up, axis);
    addEdges(geo, new THREE.Matrix4().compose(new THREE.Vector3(...p), q, new THREE.Vector3(1, 1, 1)), 40);
    circle(new THREE.Vector3(...p), axis, r * 0.32, 12);
  };

  for (const f of sk.fingers) {
    const j = f.joints;
    for (let i = 0; i < 3; i++) {
      const s = segment(j[i], j[i + 1], f.r[i] * 0.78, f.r[i + 1] * (i === 2 ? 0.62 : 0.74));
      joint(j[i], s.dir, f.r[i]);
      // A band a third of the way along each phalanx.
      circle(s.A.clone().addScaledVector(s.dir, s.len * 0.36), s.dir, f.r[i] * 0.8, 8);
      if (i === 2) circle(s.B.clone().addScaledVector(s.dir, -0.18), s.dir, f.r[3] * 0.5, 8);
    }
  }
  // Thumb: an actuator for the metacarpal, then two phalanges.
  const t = sk.thumb.joints;
  const tm = segment(t[0], t[1], 0.55, 0.62, 6, 0.6);
  circle(tm.A.clone().addScaledVector(tm.dir, 0.4), tm.dir, 0.95, 10);
  segment(t[0], t[0].map((v, i) => v + (t[1][i] - t[0][i]) * 0.55), 1.05, 0.95, 8, 0.1);
  for (let i = 1; i < 3; i++) {
    const s = segment(t[i], t[i + 1], sk.thumb.r[i] * 0.8, sk.thumb.r[i + 1] * (i === 2 ? 0.62 : 0.76));
    joint(t[i], s.dir, sk.thumb.r[i]);
  }

  // Palm plate: an outline extruded and bevelled; shape x -> x, y -> z.
  const outline = [[0.5, -1.85], [5.2, -2.95], [7.7, -3.25], [8.7, -2.6], [9.6, -1.25], [10.05, 0.75], [9.75, 2.55], [8.2, 3.35], [4.4, 3.45], [2.4, 2.75], [0.5, 2.05]];
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  const thick = 1.5;
  const palmGeo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: 0.32, bevelSize: 0.3, bevelSegments: 1, curveSegments: 1 });
  palmGeo.rotateX(Math.PI / 2);
  palmGeo.translate(0, thick / 2 + 0.05, 0);
  addEdges(palmGeo, new THREE.Matrix4(), 12);
  const top = thick / 2 + 0.05 + 0.33;
  // Panel inset on the back of the hand, cables to the knuckles, bolts.
  const centre = new THREE.Vector2(5.1, 0.2);
  addPolyline(outline.map(([x, z]) => {
    const p = new THREE.Vector2(x, z).sub(centre).multiplyScalar(0.72).add(centre);
    return new THREE.Vector3(p.x, top + 0.01, p.y);
  }), true);
  for (const f of sk.fingers) {
    const a = new THREE.Vector3(1.6, top + 0.02, f.base[2] * 0.85);
    const b = new THREE.Vector3(f.joints[0][0] - 0.9, top + 0.02, f.joints[0][2]);
    addPolyline([a, a.clone().lerp(b, 0.5).setY(top + 0.12), b]);
    circle(new THREE.Vector3(f.joints[0][0] - 0.9, top + 0.02, f.joints[0][2]), up, 0.28, 10);
  }
  circle(new THREE.Vector3(centre.x, top + 0.02, centre.y), up, 0.9, 6);
  circle(new THREE.Vector3(centre.x, top + 0.02, centre.y), up, 0.45, 6);

  // Wrist joint and forearm: an octagonal tube with rings, fading out.
  const wrist = new THREE.CylinderGeometry(1.55, 1.6, 1.4, 12, 1);
  wrist.rotateZ(Math.PI / 2);
  wrist.scale(1, 1, 1.32);
  addEdges(wrist, new THREE.Matrix4().makeTranslation(-0.45, 0, 0.25), 40);
  // The forearm: open edges (no end cap) running out to x = -9, where the
  // fade reaches zero, so it dissolves instead of ending.
  const armRadius = (x) => 1.62 + (-1.15 - x) * 0.025;
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * Math.PI * 2;
    const at = (x) => new THREE.Vector3(x, Math.cos(a) * armRadius(x), 0.25 + Math.sin(a) * armRadius(x) * 1.3);
    addPolyline([at(-1.15), at(-5), at(-9)]);
  }
  for (const x of [-2.6, -4.6, -6.6]) {
    const ring = [];
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * Math.PI * 2;
      const r = armRadius(x) + 0.06;
      ring.push(new THREE.Vector3(x, Math.cos(a) * r, 0.25 + Math.sin(a) * r * 1.3));
    }
    addPolyline(ring, true);
  }

  const total = out.reduce((n, a) => n + a.length, 0);
  const positions = new Float32Array(total);
  let o = 0;
  for (const a of out) { positions.set(a, o); o += a.length; }
  return { positions, tip: sk.tip };
}

// Points spread along line segments, weighted by length.
function pointsOnLines(positions, count, rand) {
  const segs = positions.length / 6;
  const cum = new Float32Array(segs);
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const o = i * 6;
    total += Math.hypot(positions[o + 3] - positions[o], positions[o + 4] - positions[o + 1], positions[o + 5] - positions[o + 2]);
    cum[i] = total;
  }
  const out = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    const r = rand() * total;
    let lo = 0; let hi = segs - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
    const o = lo * 6;
    const t = rand();
    for (let c = 0; c < 3; c++) out[k * 3 + c] = positions[o + c] + (positions[o + 3 + c] - positions[o + c]) * t;
  }
  return out;
}

// ---------------------------------------------------------------------------
export function buildHands(THREE, opts = {}) {
  let seed = opts.seed || 7;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  const root = new THREE.Group();
  root.visible = false;

  // Pivot (angle, position) > tilt (about the long axis) > model (tip at origin).
  function rig(angle) {
    const pivot = new THREE.Group();
    const tilt = new THREE.Group();
    const model = new THREE.Group();
    pivot.rotation.z = angle;
    tilt.rotation.x = TILT;
    tilt.add(model);
    pivot.add(tilt);
    root.add(pivot);
    return { pivot, tilt, model };
  }
  const human = rig(HUMAN_ANGLE);
  const robot = rig(ROBOT_ANGLE);
  robot.model.scale.x = -1;

  const MIN_X = -9;
  const humanLineMat = keep(lineMaterial(THREE, HUMAN_COLOUR, HUMAN_SCAN));
  const humanPointMat = keep(pointMaterial(THREE, '#e0fbff'));
  const robotLineMat = keep(lineMaterial(THREE, ROBOT_COLOUR, ROBOT_SCAN));
  const robotPointMat = keep(pointMaterial(THREE, '#ddd6fe'));
  humanLineMat.uniforms.uOpacity.value = 0.5;
  robotLineMat.uniforms.uOpacity.value = 0.82;

  // Robot: built here, synchronously.
  const rl = robotLines(THREE);
  {
    const along = new Float32Array(rl.positions.length / 3);
    const span = rl.tip[0] + TIP_RADIUS - MIN_X;
    for (let i = 0; i < along.length; i++) along[i] = (rl.positions[i * 3] - MIN_X) / span;
    const lines = new THREE.LineSegments(keep(lineGeometry(THREE, rl.positions, null, along)), robotLineMat);
    const pts = pointsOnLines(rl.positions, Math.round((opts.points || 2600) * 0.5), rand);
    const points = new THREE.Points(keep(pointGeometry(THREE, pts, rand, { side: 1, minX: MIN_X, span, sizes: [1.7, 3.2] })), robotPointMat);
    for (const o of [lines, points]) { o.frustumCulled = false; robot.model.add(o); }
    robot.model.position.set(rl.tip[0], -rl.tip[1], -rl.tip[2]);
  }

  // Human: arrives from the worker.
  const ready = humanData({ points: opts.points || 2600, seed: opts.seed || 7, cell: opts.cell || 0.12, step: opts.step || 0.3, inline: opts.inline }).then((data) => {
    const span = data.tip[0] + TIP_RADIUS - MIN_X;
    const lines = new THREE.LineSegments(keep(lineGeometry(THREE, data.positions, data.normals, data.along)), humanLineMat);
    // The worker's along runs over the whole field; recompute on our span.
    const along = lines.geometry.attributes.aAlong.array;
    for (let i = 0; i < along.length; i++) along[i] = (data.positions[i * 3] - MIN_X) / span;
    const points = new THREE.Points(keep(pointGeometry(THREE, data.surface, rand, { side: 1, minX: MIN_X, span, sizes: [1.6, 3.0] })), humanPointMat);
    for (const o of [lines, points]) { o.frustumCulled = false; human.model.add(o); }
    human.model.position.set(-data.tip[0], -data.tip[1], -data.tip[2]);
  });

  const lineMats = [humanLineMat, robotLineMat];
  const pointMats = [humanPointMat, robotPointMat];

  /**
   * Place and animate for time t. layout.hands is the box (CSS px, in the
   * canvas) the pair must fit; the fingertips meet at its centre.
   */
  function update(t, T, layout, cam, width, height, pointer) {
    const box = layout?.hands || { x: width * 0.3, y: height * 0.25, w: width * 0.4, h: height * 0.3 };
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    const touchNdc = [cx / width * 2 - 1, 1 - cy / height * 2];
    if (t < T.handsIn - 0.05) {
      root.visible = false;
      return { touchNdc };
    }
    root.visible = true;
    // World units per CSS pixel at z = 0 for the hands camera.
    const unitsPerPx = 2 * cam.position.z * Math.tan(cam.fov * Math.PI / 360) / height;
    const scaleCm = Math.min(box.w / SPAN, box.h / 20) * unitsPerPx;
    root.scale.setScalar(scaleCm);
    root.position.set((cx - width / 2) * unitsPerPx, -(cy - height / 2) * unitsPerPx, 0);

    // Entrance: a decelerating approach that ends exactly at the touch.
    const approach = easeOutQuart(ramp(T.handsIn, T.touch, t));
    const reach = REACH_FROM * (1 - approach);
    const half = TIP_RADIUS + TOUCH_GAP / 2;
    const settled = ramp(T.touch, T.settled, t);
    // Breathing, very slight, out of phase between the two hands.
    const breath = Math.sin(t * 1.15) * 0.06 * settled;
    human.pivot.position.set(-half - reach * Math.cos(HUMAN_ANGLE), -reach * Math.sin(HUMAN_ANGLE) * 0.6 + breath, 0);
    robot.pivot.position.set(half + reach * Math.cos(ROBOT_ANGLE), reach * Math.sin(ROBOT_ANGLE) * 0.6 - breath * 0.8, 0);
    human.tilt.rotation.x = TILT + Math.sin(t * 0.8) * 0.02 * settled;
    robot.tilt.rotation.x = TILT + Math.sin(t * 0.8 + 1.4) * 0.02 * settled;
    // Pointer: the pair turns a touch towards the mouse.
    root.rotation.y = (pointer?.x || 0) * 0.12 * settled;
    root.rotation.x = (pointer?.y || 0) * 0.06 * settled;

    const assemble = ramp(T.handsIn, T.handsIn + 1.5, t);
    const reveal = ramp(T.handsIn + 0.55, T.touch - 0.05, t) * 1.2 - 0.02;
    for (const m of pointMats) {
      m.uniforms.uProgress.value = assemble;
      m.uniforms.uTime.value = t;
      m.uniforms.uPixelRatio.value = layout?.pixelRatio || 1;
      m.uniforms.uSettle.value = ramp(T.touch - 0.4, T.settled, t);
    }
    for (const m of lineMats) m.uniforms.uReveal.value = reveal;
    return { touchNdc };
  }

  return { group: root, disposables, ready, update };
}
