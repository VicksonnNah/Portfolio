// Builds the human hand's contour lines and surface points off the main
// thread (about half a second of maths), then hands the arrays back.
import { humanField, humanContours, humanSurfacePoints } from './hand-geometry.js';

self.onmessage = (event) => {
  const { points, seed, cell, step } = event.data;
  let s = seed >>> 0 || 1;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const field = humanField();
  const lines = humanContours(field, { cell, step });
  const surface = humanSurfacePoints(field, points, rand).slice();
  self.postMessage(
    { positions: lines.positions, normals: lines.normals, along: lines.along, surface, tip: field.skeleton.tip },
    [lines.positions.buffer, lines.normals.buffer, lines.along.buffer, surface.buffer],
  );
};
