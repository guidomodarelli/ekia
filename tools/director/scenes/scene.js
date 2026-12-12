/**
 * @file Draws the document and capacity templates without loading external assets.
 * Geometry uses a shared scale so a binder can stand alone or fit inside the case.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// The 4:3 insert fits inside the protected caption and title margins in either orientation.
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setSize(768, 576);
document.body.append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.91;
const scene = new THREE.Scene();
const lighting = new THREE.PMREMGenerator(renderer);
scene.environment = lighting.fromScene(new RoomEnvironment(), 0.05).texture;
scene.environmentIntensity = 0.78;

/**
 * Blends the studio light into the surrounding video rather than exposing the rectangular insert.
 * @param {number[]} matte - Compositor background in eight-bit RGB.
 * @returns {void}
 */
window.setBackdrop = (matte) => {
  const background = document.createElement("canvas");
  background.width = background.height = 512;
  const paint = background.getContext("2d");
  const wash = paint.createRadialGradient(256, 256, 0, 256, 256, 253);
  wash.addColorStop(0, "#324866");
  wash.addColorStop(1, "rgb(" + matte.join(",") + ")");
  paint.fillStyle = wash;
  paint.fillRect(0, 0, 512, 512);
  scene.background = new THREE.CanvasTexture(background);
  scene.background.colorSpace = THREE.SRGBColorSpace;
};

const camera = new THREE.OrthographicCamera(-4.0, 4.0, 3, -3, 0.1, 50);
const light = new THREE.DirectionalLight(0xfff6dc, 2.7);
light.position.set(-4, 9, 5);
light.castShadow = true;
light.shadow.mapSize.set(1536, 1536);
Object.assign(light.shadow.camera, {
  left: -5,
  right: 5,
  top: 6,
  bottom: -5,
  near: 1,
  far: 22,
});
light.shadow.normalBias = 0.014;
light.shadow.bias = -0.0007;
light.shadow.radius = 4;
scene.add(light, new THREE.HemisphereLight(0xe2eeff, 0xffdfbf, 0.95));
const cool = new THREE.DirectionalLight(0xa8cfff, 1.75);
cool.position.set(3, 4, -6);
scene.add(cool);
const base = new THREE.Group();
scene.add(base);
const materials = new Map();

/**
 * Shares equivalent finishes across the document meshes.
 * @param {number} color - sRGB color in hex notation.
 * @param {number} [metal] - Metallic fraction.
 * @param {number} [roughness] - Surface roughness.
 * @returns {THREE.MeshStandardMaterial} Shaded material.
 */
function paint(color, metal = 0, roughness = 0.48) {
  const key = [color, metal, roughness].join("/");
  if (!materials.has(key))
    materials.set(
      key,
      new THREE.MeshStandardMaterial({ color, metalness: metal, roughness }),
    );
  return materials.get(key);
}

/**
 * Adds a solid object affected by both ambient lighting and directional shadows.
 * @param {THREE.Object3D} parent - Local coordinate system.
 * @param {THREE.BufferGeometry} geometry - Solid shape.
 * @param {THREE.Material} material - Surface finish.
 * @param {number} x - Horizontal coordinate.
 * @param {number} y - Height above the local origin.
 * @param {number} z - Depth toward the viewer.
 * @returns {THREE.Mesh} Attached mesh, ready for local rotation.
 */
function piece(parent, geometry, material, x, y, z) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/**
 * Rounds the edges without allowing the bevels of thin parts to overlap.
 * @param {THREE.Object3D} parent - Local coordinate system.
 * @param {THREE.Material} material - Surface finish.
 * @param {number} x - Center along the horizontal axis.
 * @param {number} y - Center along the vertical axis.
 * @param {number} z - Center along the depth axis.
 * @param {number} width - Width in scene units.
 * @param {number} height - Height in scene units.
 * @param {number} depth - Depth in scene units.
 * @param {number} [radius] - Requested bevel radius.
 * @returns {THREE.Mesh} Attached rounded box.
 */
function block(parent, material, x, y, z, width, height, depth, radius = 0.05) {
  return piece(
    parent,
    new RoundedBoxGeometry(
      width,
      height,
      depth,
      2,
      Math.min(width / 2, height / 2, depth / 2, radius),
    ),
    material,
    x,
    y,
    z,
  );
}

const blue = paint(0x1646c2, 0.1, 0.32),
  cyan = paint(0x4585ff, 0.08, 0.3),
  navy = paint(0x122a60),
  silver = paint(0xe2e9ff, 0.76, 0.2),
  lining = paint(0x28467e),
  white = paint(0xfffbed),
  ink = paint(0x203358);
const surface = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.ShadowMaterial({ opacity: 0.52 }),
);
surface.rotation.x = -Math.PI / 2;
surface.receiveShadow = true;
scene.add(surface);
const shadowCanvas = document.createElement("canvas");
shadowCanvas.width = 512;
shadowCanvas.height = 512;
// A soft contact shadow keeps the object anchored during the camera orbit.
const context = shadowCanvas.getContext("2d");
context.filter = "blur(30px)";
context.fillStyle = "#102443";
context.fillRect(68, 60, 376, 390);
const groundShadow = new THREE.Mesh(
  new THREE.PlaneGeometry(6.7, 3.86),
  new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(shadowCanvas),
    opacity: 0.32,
    transparent: true,
    depthWrite: false,
  }),
);
groundShadow.rotation.x = -Math.PI / 2;
groundShadow.position.y = 0.008;
scene.add(groundShadow);

// Lower shell, rim, clasps and handle.
block(base, blue, 0, 0.26, 0, 5.05, 0.42, 2.65, 0.17);
block(base, navy, 0, 0.42, 0, 4.78, 0.15, 2.4, 0.065);
for (const sign of [-1, 1]) {
  block(base, blue, sign * 2.425, 0.76, 0, 0.21, 1.15, 2.64, 0.09);
  block(base, blue, 0, 0.74, sign * 1.23, 4.98, 1.16, 0.2, 0.08);
  block(base, cyan, 0, 1.3, sign * 1.23, 5.01, 0.09, 0.2, 0.04);
  block(base, cyan, sign * 2.42, 1.3, 0, 0.2, 0.09, 2.49, 0.04);
  block(base, silver, sign * 1.56, 1.06, 1.36, 0.43, 0.49, 0.12, 0.05);
  block(base, navy, sign * 1.56, 1.1, 1.43, 0.23, 0.28, 0.08, 0.04);
  block(base, silver, sign * 1.56, 1.1, 1.475, 0.18, 0.18, 0.05, 0.02);
  block(base, silver, sign * 0.63, 0.72, 1.43, 0.2, 0.32, 0.26, 0.05);
  block(base, navy, sign * 0.63, 0.72, 1.665, 0.16, 0.19, 0.36, 0.06);
}
block(base, navy, 0, 0.72, 1.82, 1.42, 0.22, 0.22, 0.08);

// The hinge at the back of the rim is the local origin of the whole lid.
const lid = new THREE.Group();
base.add(lid);
lid.position.set(0, 1.34, -1.27);
block(lid, blue, 0, 1.305, -0.06, 5.06, 2.63, 0.32, 0.15);
block(lid, cyan, 0, 1.305, 0.085, 4.85, 2.43, 0.09, 0.04);
block(lid, navy, 0, 1.3, 0.13, 4.72, 2.29, 0.1, 0.048);
block(lid, lining, 0, 1.3, 0.18, 4.52, 2.1, 0.06, 0.03);
for (const sign of [-1, 1]) {
  const strap = block(
    lid,
    navy,
    sign * 1.48,
    1.31,
    0.225,
    0.28,
    2.08,
    0.046,
    0.02,
  );
  strap.rotation.z = sign * 0.24;
  block(lid, silver, sign * 1.55, 2.52, 0.185, 0.34, 0.16, 0.2, 0.05);
  block(lid, silver, sign * 1.6, 0.1, 0.215, 0.5, 0.16, 0.17, 0.045);
}
block(lid, navy, 0, 1.53, 0.23, 0.88, 0.36, 0.07, 0.03);
for (let i = 0; i < 3; i++)
  block(lid, cyan, (i - 1) * 0.16, 1.53, 0.27, 0.09, 0.19, 0.012, 0.005);

// Five original binders, plus an extra one for a confirmed arrival.
const files = [];
const covers = [0xffa40f, 0xffbf18, 0xff9c0a, 0xffbb14, 0xffac08, 0x009c28];
for (let i = 0; i < covers.length; i++) {
  const file = new THREE.Group();
  scene.add(file);
  const cover = paint(covers[i], 0.04, 0.52);
  block(file, white, 0, 0, 0, 0.78, 1.82, 1.78, 0.035);
  for (const sign of [-1, 1])
    block(file, cover, sign * 0.415, 0, 0, 0.052, 1.93, 1.92, 0.025);
  block(file, cover, 0, 0, 0.935, 0.877, 1.93, 0.108, 0.053);
  block(file, cover, -0.412, 0.999, -0.5, 0.06, 0.17, 0.64, 0.03);
  block(file, white, 0, 0.47, 0.994, 0.56, 0.58, 0.02, 0.01);
  for (let j = 0; j < 3; j++)
    block(
      file,
      ink,
      -0.04 + 0.036 * j,
      0.585 - 0.103 * j,
      1.007,
      0.36 - 0.076 * j,
      0.036,
      0.01,
      0.005,
    );
  const hole = piece(
    file,
    new THREE.CylinderGeometry(0.09, 0.09, 0.017, 32),
    ink,
    0,
    0.135,
    0.998,
  );
  hole.rotation.x = Math.PI / 2;
  files.push(file);
}

/**
 * Gives both ends of a bounded transition zero speed.
 * @param {number} value - Normalized position.
 * @returns {number} Eased progress in [0, 1].
 */
const ease = (value) => {
  const step = THREE.MathUtils.clamp(value, 0, 1);
  return step * step * (3 - 2 * step);
};
const mix = THREE.MathUtils.lerp;

/**
 * Positions one binder to make its spine width legible even on a phone.
 * @param {number} width - Thickness relative to the base document.
 * @param {boolean} client - Whether to show the green incoming binder.
 * @returns {void}
 */
function showDocument(width, client) {
  base.visible = false;
  groundShadow.scale.set(0.29 * width, 1.27, 1);
  files.forEach((file, position) => {
    file.visible = position === (client ? files.length - 1 : 0);
    if (!file.visible) return;
    file.scale.set(2 * width, 2, 2);
    file.position.set(0, 1.96, 0);
    file.rotation.z = 0;
  });
}

/**
 * Moves binders in a staggered fall and folds the contents before closing the lid.
 * @param {object} state - Physical properties of the requested state.
 * @param {object} previous - Starting pose, reset to state at every cutaway.
 * @param {number} phase - Linear progress in the current gesture.
 * @param {number} progress - Eased version of phase.
 * @returns {number} Extra camera height to reveal the available space.
 */
function showSuitcase(state, previous, phase, progress) {
  base.visible = true;
  groundShadow.scale.set(1, 1, 1);
  // A closed lid conceals a state change. Keep contents unchanged while visible.
  const origin = previous.closed ? state : previous;
  const target = state.closed ? previous : state;
  const compression = mix(
    Number(!!origin.compact),
    Number(!!target.compact),
    progress,
  );
  const press = state.press ? Math.sin(Math.PI * phase) ** 2 : 0;
  const closure = mix(
    Number(!!previous.closed),
    Number(!!state.closed),
    progress,
  );
  const height = 1 - 0.75 * ease(closure * 2);
  lid.rotation.x = mix(
    -0.25 + press * 0.36,
    Math.PI / 2,
    ease(closure * 2 - 1),
  );
  const step = mix(0.91, 0.47, compression);
  files.forEach((file, position) => {
    const client = position === files.length - 1;
    const from = client ? !!origin.client : !origin.empty;
    const to = client ? !!target.client : !target.empty;
    const travel = to ? phase : 1 - phase;
    const delay = client ? 0.22 : (0.4 * position) / (files.length - 2);
    const falling =
      from === to
        ? Number(to)
        : THREE.MathUtils.clamp((travel - delay) / 0.5, 0, 1);
    file.visible = falling > 0;
    file.scale.set(1 - compression * 0.5, height, 1);
    file.position.set(
      -2.27 + (position + 0.5) * step,
      0.497 + 0.965 * height + 5.5 * (1 - falling * falling),
      0.102,
    );
    file.rotation.z = (position % 2 ? -0.08 : 0.08) * (1 - falling);
  });
  return compression * 1.2;
}

/**
 * Times a transition on the requested frame grid. A single frame shows the target.
 * The orbit continues across adjacent states even when the clip files are separate.
 * @param {object} sample - Two approved poses, frame index, shot length, run offset and frame rate.
 * @returns {string} A base64 JPEG for the local encoder.
 */
window.renderAt = ({ state, previous, offset, index, frames, fps }) => {
  const phase =
    frames === 1 ? 1 : Math.min(1, index / Math.min(fps, frames - 1));
  const progress = ease(phase);
  const single = state.width !== undefined;
  let extraHeight = 0;
  if (single)
    showDocument(mix(previous.width, state.width, progress), state.client);
  else extraHeight = showSuitcase(state, previous, phase, progress);
  const orbit = Math.sin((offset + index) / fps);
  const angle = single ? 0.37 + 0.06 * orbit : 0.42 + 0.105 * orbit;
  camera.position.set(
    11 * Math.sin(angle),
    8.1 + extraHeight,
    11 * Math.cos(angle),
  );
  camera.zoom = single ? 0.885 : 0.855;
  camera.updateProjectionMatrix();
  camera.lookAt(0, single ? 1.96 : 1.85, single ? 0 : -0.23);
  renderer.render(scene, camera);
  return renderer.domElement.toDataURL("image/jpeg", 0.94).split(",")[1];
};
