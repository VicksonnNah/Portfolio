// The hero text and HUD motion: one GSAP timeline spec, shared by the live
// site (js/hero/hero.js) and the HyperFrames composition that was used to
// design it and to render the intro reel (hyperframes/hero-intro/).

export const TEXT = {
  start: 6.9,        // s: just after the fingertips meet (scene.js TIMING.touch = 6.8)
  duration: 1.1,     // s per line
  stagger: 0.08,     // s between lines
  distance: 72,      // px each line travels in from its side
  blur: 10,          // px of blur that resolves to sharp
  ease: 'expo.out',
};

export const HUD = {
  start: 0.4,        // corner brackets
  lines: 0.75,       // telemetry lines, one after another
  lineGap: 0.12,
  duration: 0.8,
  ease: 'power3.out',
  reticle: 6.85,     // the thin reticle round the touch point
};

/**
 * Add the text slide-in to a timeline.
 * left/right: arrays of elements (the lines of each group, top to bottom).
 * Lines of the left group come from the left, the right group's from the right.
 */
export function addTextIn(tl, { left, right }, at = TEXT.start) {
  const from = (side) => ({ x: side * TEXT.distance, opacity: 0, filter: `blur(${TEXT.blur}px)` });
  const to = { x: 0, opacity: 1, filter: 'blur(0px)', duration: TEXT.duration, ease: TEXT.ease, stagger: TEXT.stagger };
  tl.fromTo(left, from(-1), { ...to }, at);
  tl.fromTo(right, from(1), { ...to }, at);
  return tl;
}

/** HUD: brackets draw in, then the telemetry lines; the reticle at the touch. */
export function addHudIn(tl, { brackets, lines, reticle }) {
  if (brackets?.length) {
    tl.fromTo(brackets, { opacity: 0, scale: 1.25 }, { opacity: 1, scale: 1, duration: HUD.duration, ease: HUD.ease, stagger: 0.05 }, HUD.start);
  }
  if (lines?.length) {
    tl.fromTo(lines, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: HUD.duration * 0.75, ease: HUD.ease, stagger: HUD.lineGap }, HUD.lines);
  }
  if (reticle) {
    tl.fromTo(reticle, { opacity: 0, scale: 0.6, rotation: -30 }, { opacity: 1, scale: 1, rotation: 0, duration: 1.2, ease: 'expo.out' }, HUD.reticle);
  }
  return tl;
}
