// Home hero: the 3D scene (three.js).
//
// Earth with a day map, city lights on the night side, ocean glint and
// clouds; a thin atmosphere rim lit by the sun; stars; a sunrise flare; the
// two line-drawn hands (hands.js) and the spark where they touch.
//
// Everything drawn is a function of the timeline time t (seconds), never of
// the previous frame. The live page calls renderAt(t) from its own clock;
// the HyperFrames composition calls it for each video frame.

import { buildHands } from './hands.js';

// The one continuous take (seconds). hero.js and the HyperFrames
// composition read the same numbers.
export const TIMING = {
  hudIn: 0.4,       // HUD fades in
  dollyStart: 1.7,  // close-up ends, the camera starts pulling back
  dollyEnd: 5.0,
  panStart: 4.3,    // pan up into space overlaps the end of the pull-back
  panEnd: 6.9,
  handsIn: 5.0,     // points start drifting in
  touch: 6.8,       // fingertips meet
  textIn: 6.9,      // hero text starts sliding in
  settled: 8.5,     // everything at rest; idle motion from here on
};

const EARTH_SPIN = 0.0045;   // rad/s, very slow
const CLOUD_DRIFT = 0.0009;  // texture u per second, relative to the ground
const ATMO_RADIUS = 1.075;
const SINGAPORE_LON = 103.8198;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ramp = (a, b, x) => clamp01((x - a) / (b - a));
const smooth = (a, b, x) => { const t = ramp(a, b, x); return t * t * (3 - 2 * t); };
const easeInOutCubic = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const lerp = (a, b, t) => a + (b - a) * t;

// Small seeded PRNG so stars and particles are the same on every render.
export function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Camera keys: close-up over the night side looking at the lit limb, the
// wide shot with the planet low in frame, then the pan up into space.
const CAMERA = {
  close: { pos: [-0.25, -0.45, 1.45], target: [0.58, 0.45, 0.37], fov: 40 },
  wide: { pos: [0.0, -0.55, 4.5], target: [0.0, 0.42, 0.0], fov: 30 },
  pan: { pos: [-0.55, 0.15, 4.25], target: [0.25, 1.82, -0.2], fov: 31 },
};

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const EARTH_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;
  void main() {
    vUv = uv;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const EARTH_FRAG = /* glsl */ `
  uniform sampler2D uDay;
  uniform sampler2D uNight;
  uniform sampler2D uClouds;
  uniform sampler2D uWater;
  uniform vec3 uSun;
  uniform float uCloudShift;
  uniform float uExposure;
  uniform vec2 uTexel; // 1 / texture size
  varying vec2 vUv;
  varying vec3 vNormalW;
  varying vec3 vPosW;

  // Cubic B-spline filtering from four bilinear taps: smooth when the
  // close-up magnifies the maps, where plain bilinear looks blocky.
  vec4 cubic(float v) {
    vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
    vec4 s = n * n * n;
    float x = s.x;
    float y = s.y - 4.0 * s.x;
    float z = s.z - 4.0 * s.y + 6.0 * s.x;
    float w = 6.0 - x - y - z;
    return vec4(x, y, z, w) / 6.0;
  }
  float bicubic(sampler2D tex, vec2 uv) {
    vec2 size = 1.0 / uTexel;
    vec2 p = uv * size - 0.5;
    vec2 f = fract(p);
    p -= f;
    vec4 xc = cubic(f.x);
    vec4 yc = cubic(f.y);
    vec4 c = p.xxyy + vec2(-0.5, 1.5).xyxy;
    vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
    vec4 o = (c + vec4(xc.yw, yc.yw) / s) * uTexel.xxyy;
    float s0 = texture2D(tex, o.xz).r;
    float s1 = texture2D(tex, o.yz).r;
    float s2 = texture2D(tex, o.xw).r;
    float s3 = texture2D(tex, o.yw).r;
    float sx = s.x / (s.x + s.y);
    float sy = s.z / (s.z + s.w);
    return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float ndl = dot(N, uSun);
    float dayMix = smoothstep(-0.08, 0.2, ndl);

    vec3 day = texture2D(uDay, vUv).rgb;
    float water = texture2D(uWater, vUv).r;
    vec2 cuv = vUv + vec2(uCloudShift, 0.0);
    float cloud = bicubic(uClouds, cuv);
    // Cloud shadows: the same layer, nudged away from the sun.
    float shade = texture2D(uClouds, cuv + vec2(-0.0022, 0.0016)).r;

    // Sunlight reddens near the terminator (longer path through the air).
    vec3 sunTint = mix(vec3(1.0, 0.5, 0.26), vec3(1.0, 0.97, 0.93), smoothstep(0.0, 0.32, ndl));
    float diffuse = max(ndl, 0.0);
    float wrap = smoothstep(-0.12, 0.25, ndl);

    vec3 ground = day * (1.0 - 0.45 * shade) * 1.25;
    vec3 col = ground * sunTint * mix(diffuse, wrap * 0.6, 0.25);

    // Ocean: deeper colour plus a sun glint (Blinn-Phong) where it's clear.
    vec3 H = normalize(uSun + V);
    float nh = max(dot(N, H), 0.0);
    float glint = (pow(nh, 140.0) * 1.2 + pow(nh, 18.0) * 0.07) * water * (1.0 - cloud) * smoothstep(-0.02, 0.12, ndl);
    col += glint * vec3(1.0, 0.86, 0.66);

    // Clouds, lit like the ground but bright, a touch blue in shadow.
    vec3 cloudCol = mix(vec3(0.62, 0.72, 0.9) * 0.08, vec3(1.0) * sunTint * 1.05, wrap) * mix(0.55, 1.0, diffuse);
    col = mix(col, cloudCol, cloud * 0.92);

    // City lights on the night side, dimmed under cloud.
    float lights = bicubic(uNight, vUv);
    col += vec3(1.0, 0.68, 0.32) * pow(lights, 1.6) * 1.6 * (1.0 - dayMix) * (1.0 - 0.8 * cloud);

    // Faint earthshine so the night side isn't pure black.
    col += day * vec3(0.05, 0.08, 0.14) * 0.22 * (1.0 - dayMix);

    // Atmosphere over the disc: blue haze that thickens towards the limb.
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.6);
    float atmoLit = smoothstep(-0.28, 0.35, ndl);
    vec3 haze = mix(vec3(1.0, 0.45, 0.2), vec3(0.32, 0.6, 1.0), smoothstep(-0.05, 0.3, ndl));
    col = mix(col, haze * 1.2, fres * atmoLit * 0.85);
    col += vec3(0.1, 0.25, 0.6) * 0.08 * atmoLit;

    gl_FragColor = vec4(col * uExposure, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ATMO_VERT = /* glsl */ `
  varying vec3 vPosW;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPosW = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// The rim: for each pixel, how close the view ray passes to the planet
// (its height through the air shell) and how lit that point is.
const ATMO_FRAG = /* glsl */ `
  uniform vec3 uSun;
  uniform float uRadius;
  uniform float uIntensity;
  varying vec3 vPosW;
  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vPosW - ro);
    float tca = -dot(ro, rd);
    vec3 pc = ro + rd * max(tca, 0.0);
    float d = length(pc);
    float h = clamp((d - 1.0) / (uRadius - 1.0), 0.0, 1.0);
    // Dense near the surface, thinning out; long grazing paths glow most.
    float density = exp(-h * 6.5) * (1.0 - h);
    vec3 n = normalize(pc);
    float sunAt = dot(n, uSun);
    float lit = smoothstep(-0.32, 0.22, sunAt);
    float twilight = smoothstep(-0.35, -0.02, sunAt) * (1.0 - smoothstep(-0.02, 0.32, sunAt));
    float mu = max(dot(rd, uSun), 0.0);
    float forward = pow(mu, 10.0) * 1.6 + pow(mu, 80.0) * 5.0;
    vec3 rayleigh = vec3(0.16, 0.45, 1.0);
    vec3 col = rayleigh * density * lit * 1.15
             + vec3(1.0, 0.5, 0.22) * density * twilight * 0.55
             + vec3(1.0, 0.82, 0.62) * density * forward * smoothstep(-0.2, 0.1, sunAt);
    gl_FragColor = vec4(col * uIntensity, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uRipple;      // xy: touch point in NDC, z: seconds since touch (<0: none)
  uniform float uAspect;
  uniform float uFade;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec4 clip = projectionMatrix * viewMatrix * vec4(position, 1.0);
    float twinkle = 0.72 + 0.28 * sin(uTime * (0.6 + fract(aPhase * 7.13) * 1.6) + aPhase * 6.2831);
    float alpha = twinkle;
    // A faint ripple passes through the stars from the touch point.
    if (uRipple.z >= 0.0 && clip.w > 0.0) {
      vec2 ndc = clip.xy / clip.w;
      vec2 delta = (ndc - uRipple.xy) * vec2(uAspect, 1.0);
      float dist = length(delta);
      float radius = uRipple.z * 1.35;
      float band = exp(-pow((dist - radius) / 0.09, 2.0)) * exp(-uRipple.z * 1.4);
      clip.xy += normalize(delta + 1e-5) / vec2(uAspect, 1.0) * band * 0.012 * clip.w;
      alpha += band * 1.6;
    }
    vColor = aColor;
    vAlpha = alpha * uFade;
    gl_Position = clip;
    gl_PointSize = aSize * uPixelRatio * (1.0 + 0.15 * (twinkle - 0.72));
  }
`;

const STAR_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = dot(p, p);
    if (r > 1.0) discard;
    float core = exp(-r * 5.0);
    gl_FragColor = vec4(vColor * core * vAlpha, 1.0);
  }
`;

// Screen-space sprites (flare, spark): positioned in NDC, sized in px.
const SPRITE_VERT = /* glsl */ `
  uniform vec2 uCenter;     // NDC
  uniform vec2 uSize;       // px
  uniform vec2 uViewport;   // px
  uniform float uRotation;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float c = cos(uRotation), s = sin(uRotation);
    vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c);
    gl_Position = vec4(uCenter + p * uSize / uViewport, 0.0, 1.0);
  }
`;
const SPRITE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec4 t = texture2D(uMap, vUv);
    gl_FragColor = vec4(uColor * t.rgb * t.a * uOpacity, 1.0);
  }
`;

// ---------------------------------------------------------------------------
// Procedural sprite textures (no image files)
// ---------------------------------------------------------------------------
function canvasTexture(THREE, size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function glowTexture(THREE, falloff = 2.2) {
  return canvasTexture(THREE, 128, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (x + 0.5) / s * 2 - 1;
      const dy = (y + 0.5) / s * 2 - 1;
      const r = Math.min(1, Math.hypot(dx, dy));
      const v = Math.pow(1 - r, falloff);
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(v * 255);
    }
    g.putImageData(img, 0, 0);
  });
}
function streakTexture(THREE) {
  return canvasTexture(THREE, 128, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (x + 0.5) / s * 2 - 1;
      const dy = (y + 0.5) / s * 2 - 1;
      const v = Math.exp(-dy * dy * 900) * Math.pow(1 - Math.min(1, Math.abs(dx)), 2.4);
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, v) * 255);
    }
    g.putImageData(img, 0, 0);
  });
}
function ringTexture(THREE) {
  return canvasTexture(THREE, 128, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const dx = (x + 0.5) / s * 2 - 1;
      const dy = (y + 0.5) / s * 2 - 1;
      const r = Math.hypot(dx, dy);
      const v = Math.exp(-Math.pow((r - 0.86) / 0.05, 2)) * 0.9 + Math.exp(-Math.pow((r - 0.86) / 0.16, 2)) * 0.12;
      const i = (y * s + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, r > 1 ? 0 : v) * 255);
    }
    g.putImageData(img, 0, 0);
  });
}

// ---------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------
/**
 * @param THREE  the three.js module
 * @param canvas the canvas to draw into
 * @param opts   { textureBase, quality: '2k'|'1k', pixelRatio, stars, handPoints, layout() }
 *               layout() returns { width, height, hands: {x,y,w,h}, mobile } in CSS px
 */
export async function createHeroScene(THREE, canvas, opts) {
  const quality = opts.quality || '2k';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setClearColor(0x020617, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.autoClear = false;

  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- Hands (their own scene, drawn over the world). Started first: the
  // human hand's geometry is built in a worker while the textures download.
  const handScene = new THREE.Scene();
  const handCam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  handCam.position.set(0, 0, 10);
  const hands = buildHands(THREE, { points: opts.handPoints || 2600, seed: 7, cell: opts.handCell, inline: opts.inlineHands });
  handScene.add(hands.group);
  disposables.push(...hands.disposables);

  // ---- Textures ----------------------------------------------------------
  const loader = new THREE.TextureLoader();
  const load = async (name, srgb) => {
    const tex = await loader.loadAsync(`${opts.textureBase}${name}-${quality}.webp`);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.wrapS = THREE.RepeatWrapping;
    return keep(tex);
  };
  const [dayTex, nightTex, cloudTex, waterTex] = await Promise.all([
    load('earth-day', true), load('earth-lights', false), load('earth-clouds', false), load('earth-water', false), hands.ready,
  ]);

  // ---- World -------------------------------------------------------------
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200);
  const sun = new THREE.Vector3(0.62, 0.62, -0.48).normalize();

  const segments = quality === '2k' ? 160 : 96;
  const earthGeo = keep(new THREE.SphereGeometry(1, segments, segments / 2));
  const earthMat = keep(new THREE.ShaderMaterial({
    vertexShader: EARTH_VERT,
    fragmentShader: EARTH_FRAG,
    uniforms: {
      uDay: { value: dayTex }, uNight: { value: nightTex }, uClouds: { value: cloudTex }, uWater: { value: waterTex },
      uSun: { value: sun }, uCloudShift: { value: 0 }, uExposure: { value: 1 },
      uTexel: { value: new THREE.Vector2(1 / dayTex.image.width, 1 / dayTex.image.height) },
    },
  }));
  const earth = new THREE.Mesh(earthGeo, earthMat);
  // Turn the globe so Singapore faces the camera at the start.
  const phi = (SINGAPORE_LON + 180) / 360 * Math.PI * 2;
  const baseSpin = Math.atan2(Math.cos(phi), Math.sin(phi)) - 0.18;
  scene.add(earth);

  const atmoGeo = keep(new THREE.SphereGeometry(ATMO_RADIUS, 96, 48));
  const atmoMat = keep(new THREE.ShaderMaterial({
    vertexShader: ATMO_VERT,
    fragmentShader: ATMO_FRAG,
    uniforms: { uSun: { value: sun }, uRadius: { value: ATMO_RADIUS }, uIntensity: { value: 1.0 } },
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  scene.add(new THREE.Mesh(atmoGeo, atmoMat));

  // ---- Stars: a sphere of points, a third of them along a faint band ------
  const rand = mulberry32(20261203);
  const starCount = opts.stars || 2600;
  const starPos = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);
  const starColor = new Float32Array(starCount * 3);
  const bandNormal = new THREE.Vector3(0.35, 0.82, 0.45).normalize();
  const v = new THREE.Vector3();
  const palette = [[0.81, 0.98, 1.0], [0.85, 0.9, 1.0], [0.77, 0.71, 0.99], [1.0, 0.93, 0.82], [0.65, 0.95, 0.99]];
  for (let i = 0; i < starCount; i++) {
    v.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
    if (v.lengthSq() > 1 || v.lengthSq() < 1e-4) { i--; continue; }
    v.normalize();
    if (i % 3 === 0) {
      // Pull towards the band plane: a hint of the Milky Way.
      v.addScaledVector(bandNormal, -v.dot(bandNormal) * (0.82 + rand() * 0.17)).normalize();
    }
    v.multiplyScalar(60);
    starPos.set([v.x, v.y, v.z], i * 3);
    const bright = rand();
    starSize[i] = bright > 0.985 ? 3.6 + rand() * 1.4 : bright > 0.9 ? 2.3 + rand() : 1.1 + rand() * 1.1;
    starPhase[i] = rand();
    const c = palette[Math.floor(rand() * palette.length)];
    const dim = bright > 0.9 ? 1 : 0.45 + rand() * 0.4;
    starColor.set([c[0] * dim, c[1] * dim, c[2] * dim], i * 3);
  }
  const starGeo = keep(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
  const starMat = keep(new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    uniforms: {
      uTime: { value: 0 }, uPixelRatio: { value: 1 }, uRipple: { value: new THREE.Vector3(0, 0, -1) },
      uAspect: { value: 1 }, uFade: { value: 1 },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // ---- Screen-space overlay: sun flare and the spark ----------------------
  const overlay = new THREE.Scene();
  const overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = keep(new THREE.PlaneGeometry(2, 2));
  const glowTex = keep(glowTexture(THREE, 2.4));
  const softTex = keep(glowTexture(THREE, 1.4));
  const streakTex = keep(streakTexture(THREE));
  const ringTex = keep(ringTexture(THREE));
  function sprite(map, color) {
    const mat = keep(new THREE.ShaderMaterial({
      vertexShader: SPRITE_VERT,
      fragmentShader: SPRITE_FRAG,
      uniforms: {
        uMap: { value: map }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 },
        uCenter: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(10, 10) },
        uViewport: { value: new THREE.Vector2(1, 1) }, uRotation: { value: 0 },
      },
      transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
    }));
    const mesh = new THREE.Mesh(quad, mat);
    mesh.frustumCulled = false;
    overlay.add(mesh);
    const u = mat.uniforms;
    return {
      mesh,
      set(cx, cy, w, h, opacity, rotation = 0) {
        u.uCenter.value.set(cx, cy);
        u.uSize.value.set(w, h);
        u.uOpacity.value = opacity;
        u.uRotation.value = rotation;
        mesh.visible = opacity > 0.002;
      },
    };
  }
  const flare = {
    halo: sprite(softTex, '#ffd9b0'),
    core: sprite(glowTex, '#ffffff'),
    streak: sprite(streakTex, '#bfe9ff'),
    ghosts: [
      { s: sprite(softTex, '#67e8f9'), at: -0.35, size: 0.09, o: 0.11 },
      { s: sprite(ringTex, '#c4b5fd'), at: -0.75, size: 0.16, o: 0.09 },
      { s: sprite(softTex, '#a5f3fc'), at: -1.15, size: 0.05, o: 0.14 },
      { s: sprite(ringTex, '#67e8f9'), at: 0.4, size: 0.07, o: 0.07 },
    ],
  };
  const spark = {
    glow: sprite(softTex, '#a5f3fc'),
    core: sprite(glowTex, '#ffffff'),
    rayH: sprite(streakTex, '#e0f7ff'),
    rayV: sprite(streakTex, '#ddd6fe'),
    ring: sprite(ringTex, '#a5f3fc'),
  };

  // ---- Sizing ------------------------------------------------------------
  let width = 1;
  let height = 1;
  let layout = null;
  const pointer = { x: 0, y: 0 };
  function resize() {
    layout = { ...opts.layout(), pixelRatio: opts.pixelRatio };
    width = Math.max(1, Math.round(layout.width));
    height = Math.max(1, Math.round(layout.height));
    const ratio = opts.pixelRatio;
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    handCam.aspect = width / height;
    handCam.updateProjectionMatrix();
    starMat.uniforms.uPixelRatio.value = ratio;
    starMat.uniforms.uAspect.value = width / height;
    for (const m of overlay.children) m.material.uniforms.uViewport.value.set(width, height);
  }
  resize();

  // ---- Camera path ---------------------------------------------------------
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  function placeCamera(t) {
    const T = TIMING;
    const dolly = easeInOutCubic(ramp(T.dollyStart, T.dollyEnd, t));
    const pan = easeInOutCubic(ramp(T.panStart, T.panEnd, t));
    const k = CAMERA;
    // Portrait screens see less sideways: step back a little further.
    const aspect = width / height;
    const back = aspect < 1 ? lerp(1.0, 1.55, ramp(1, 0.5, aspect)) : 1;
    tmpA.fromArray(k.close.pos).lerp(tmpB.fromArray(k.wide.pos).multiplyScalar(back), dolly);
    camPos.copy(tmpA).lerp(tmpB.fromArray(k.pan.pos).multiplyScalar(back), pan);
    tmpA.fromArray(k.close.target).lerp(tmpB.fromArray(k.wide.target), dolly);
    camTarget.copy(tmpA).lerp(tmpB.fromArray(k.pan.target), pan);
    if (aspect < 1) camTarget.y -= 0.35 * pan * ramp(1, 0.5, aspect);
    // A slow push during the close-up, so the opening shot is never static.
    const creep = 1 - dolly;
    // It also lifts the camera so the sun rises over the limb (a sunrise).
    const early = Math.min(t, T.dollyStart) * creep;
    camPos.x += 0.03 * early;
    camPos.y += 0.04 * early;
    camPos.z -= 0.012 * early;
    // Settled: a very slow sway, plus the pointer parallax.
    const idle = smooth(T.settled - 1, T.settled + 2, t);
    camPos.x += Math.sin(t * 0.07) * 0.05 * idle + pointer.x * 0.09 * pan;
    camPos.y += Math.sin(t * 0.05 + 1) * 0.03 * idle - pointer.y * 0.06 * pan;
    camera.fov = lerp(lerp(k.close.fov, k.wide.fov, dolly), k.pan.fov, pan);
    camera.position.copy(camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(camTarget);
    // The close-up is rolled so the limb lies across the frame like a
    // horizon; the roll unwinds as the camera pulls back.
    camera.rotateZ(-0.95 * (1 - easeInOutCubic(ramp(T.dollyStart - 0.2, T.dollyEnd - 0.4, t))));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // ---- Sun flare ----------------------------------------------------------
  const sunNdc = new THREE.Vector3();
  function updateFlare(t) {
    // How much of the sun shows past the limb: distance of the camera->sun
    // ray from the planet's centre (1 = grazing the surface).
    const toCentre = tmpA.copy(camera.position).negate();
    const along = toCentre.dot(sun);
    let visible = 1;
    if (along > 0) {
      const miss = tmpB.copy(toCentre).addScaledVector(sun, -along).length();
      visible = smooth(1.035, 1.068, miss);
    }
    sunNdc.copy(camera.position).addScaledVector(sun, 100).project(camera);
    const inFront = sunNdc.z < 1;
    const onScreen = inFront ? 1 - smooth(1.0, 1.6, Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y))) : 0;
    const strength = visible * onScreen;
    const base = Math.min(width, height);
    const cx = sunNdc.x;
    const cy = sunNdc.y;
    // Grazing the limb: a brief starburst (the sunrise glint).
    const glint = visible * (1 - visible) * 4;
    flare.core.set(cx, cy, base * 0.07, base * 0.07, strength * 1.1);
    flare.halo.set(cx, cy, base * 0.75, base * 0.75, strength * 0.34);
    flare.streak.set(cx, cy, base * (1.4 + glint * 0.6), base * 0.05, strength * (0.35 + glint * 0.5));
    for (const g of flare.ghosts) {
      g.s.set(cx * g.at, cy * g.at, base * g.size, base * g.size, strength * g.o);
    }
  }

  // ---- Spark and ripple at the touch point -------------------------------
  function updateSpark(t, touchNdc) {
    const s = t - TIMING.touch;
    const base = Math.min(width, height);
    if (s < -0.05 || !touchNdc) {
      for (const k of Object.values(spark)) k.set(0, 0, 1, 1, 0);
      starMat.uniforms.uRipple.value.set(0, 0, -1);
      return;
    }
    const bloom = smooth(-0.05, 0.12, s) * (1 - 0.7 * smooth(0.15, 1.1, s));  // flash, then a small steady light
    const breathe = 1 + 0.08 * Math.sin(t * 1.7) * smooth(1, 2, s);
    const [x, y] = touchNdc;
    spark.core.set(x, y, base * 0.035 * breathe, base * 0.035 * breathe, 0.9 * bloom + 0.25);
    spark.glow.set(x, y, base * 0.2 * (0.6 + bloom * 0.6), base * 0.2 * (0.6 + bloom * 0.6), 0.32 * bloom + 0.06);
    const rays = smooth(-0.02, 0.1, s) * (1 - smooth(0.2, 1.3, s));
    spark.rayH.set(x, y, base * 0.42 * (0.4 + rays), base * 0.018, rays * 0.7);
    spark.rayV.set(x, y, base * 0.24 * (0.4 + rays), base * 0.014, rays * 0.45, Math.PI / 2);
    const ring = s < 1.4 ? s / 1.4 : 1;
    spark.ring.set(x, y, base * (0.04 + ring * 0.5), base * (0.04 + ring * 0.5), (1 - ring) * 0.35 * smooth(0, 0.06, s));
    starMat.uniforms.uRipple.value.set(x, y, s < 2.4 ? Math.max(0, s) : -1);
  }

  // ---- Render --------------------------------------------------------------
  function renderAt(t) {
    placeCamera(t);
    earth.rotation.y = baseSpin + t * EARTH_SPIN;
    earthMat.uniforms.uCloudShift.value = t * CLOUD_DRIFT;
    starMat.uniforms.uTime.value = t;
    updateFlare(t);

    const handState = hands.update(t, TIMING, layout, handCam, width, height, pointer);
    updateSpark(t, handState.touchNdc);

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(handScene, handCam);
    renderer.render(overlay, overlayCam);
  }

  return {
    renderer,
    renderAt,
    resize,
    setPointer(x, y) { pointer.x = x; pointer.y = y; },
    dispose() {
      for (const d of disposables) d.dispose?.();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
}
