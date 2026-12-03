#!/bin/sh
# Copies the site's hero scene code and textures into this project, so the
# composition renders offline (HyperFrames renders without network access).
# Run from this folder: sh sync-site.sh
set -e
SITE=../..
mkdir -p assets/site/js assets/site/textures
cp "$SITE"/js/hero/scene.js "$SITE"/js/hero/hands.js "$SITE"/js/hero/hand-geometry.js "$SITE"/js/hero/hand-worker.js "$SITE"/js/hero/text-timeline.js assets/site/js/
cp "$SITE"/assets/hero/earth-*-2k.webp assets/site/textures/
# three.js, same pinned version as the site (js/hero/hero.js)
if [ ! -f assets/lib/three.module.min.js ]; then
  mkdir -p assets/lib
  curl -fsSL https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js -o assets/lib/three.module.min.js
fi
