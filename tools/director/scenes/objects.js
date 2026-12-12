/**
 * Builds the clock, task board and portable computer on the shared studio stage.
 * @module objects
 */
import * as THREE from "three";
import {
  piece,
  block,
  blue,
  cyan,
  gold,
  amber,
  green,
  red,
  silver,
  navy,
  white,
  ink,
} from "./shapes.js";

const TURN = Math.PI * 2;
const mix = THREE.MathUtils.lerp;

/**
 * Places a beveled object's circular component facing the positive Z direction.
 * @param {THREE.Group} parent - Local coordinate system.
 * @param {THREE.Material} material - Surface finish.
 * @param {number} radius - Radius of the disc.
 * @param {number} x - Horizontal coordinate.
 * @param {number} y - Vertical coordinate.
 * @param {number} z - Front offset.
 * @param {number} [depth] - Axial thickness in scene units.
 * @returns {THREE.Mesh} Disc centered at the given location.
 */
function disc(parent, material, radius, x, y, z, depth = 0.05) {
  const disk = piece(
    parent,
    new THREE.CylinderGeometry(radius, radius, depth, 64),
    material,
    x,
    y,
    z,
  );
  disk.rotation.x = Math.PI / 2;
  return disk;
}

/**
 * Builds a mechanical alarm clock with a hand and a pivoting clapper.
 * The dial has no printed numbers or reported deadlines.
 * @param {THREE.Group} group - Object rooted at the studio floor.
 * @returns {Function} Draws the selected ring state on a continuous clock.
 */
export function createClock(group) {
  group.userData.shadow = [0.72, 0.56];
  const center = 2.04;
  const dial = new THREE.Group();
  group.add(dial);
  dial.position.y = center;
  disc(dial, blue, 1.8, 0, 0, 0, 0.92);
  disc(dial, cyan, 1.78, 0, 0, 0.49, 0.1);
  disc(dial, navy, 1.66, 0, 0, 0.56);
  disc(dial, white, 1.57, 0, 0, 0.6);
  for (let i = 0; i < 12; i++) {
    const angle = (i * TURN) / 12;
    block(
      dial,
      navy,
      1.37 * Math.sin(angle),
      1.37 * Math.cos(angle),
      0.65,
      0.08,
      0.21,
      0.04,
    ).rotation.z = -angle;
  }
  const hands = [];
  for (const [length, width, color] of [
    [0.86, 0.17, blue],
    [1.13, 0.13, ink],
    [1.25, 0.075, red],
  ]) {
    const hand = new THREE.Group();
    dial.add(hand);
    hand.position.z = 0.7 + hands.length * 0.07;
    block(hand, color, 0, length * 0.38, 0, width, length, 0.06);
    hands.push(hand);
  }
  disc(dial, red, 0.15, 0, 0, 0.9, 0.1);
  for (const sign of [-1, 1]) {
    block(dial, navy, sign * 1.05, -1.68, 0, 0.2, 0.73, 0.44, 0.07).rotation.z =
      sign * 0.47;
    block(dial, silver, sign * 1.04, 1.48, 0, 0.15, 0.68, 0.18).rotation.z =
      -sign * 0.64;
    const bell = new THREE.Group();
    dial.add(bell);
    bell.position.set(sign * 1.22, 1.68, 0);
    bell.rotation.z = -sign * 0.64;
    piece(
      bell,
      new THREE.SphereGeometry(0.78, 32, 16, 0, TURN, 0, Math.PI / 2),
      gold,
      0,
      0,
      0,
    );
    piece(bell, new THREE.CylinderGeometry(0.79, 0.79, 0.1, 48), gold, 0, 0, 0);
    piece(bell, new THREE.SphereGeometry(0.12, 16, 12), silver, 0, 0.78, 0);
  }
  const clapper = new THREE.Group();
  dial.add(clapper);
  clapper.position.y = 1.72;
  block(clapper, silver, 0, 0.27, 0, 0.11, 0.6, 0.12);
  block(clapper, navy, 0, 0.56, 0, 0.51, 0.18, 0.27);
  return ({ state, previous, time, progress }) => {
    const ringing = mix(
      Number(!!previous.ringing),
      Number(!!state.ringing),
      progress,
    );
    const tilt = 0.085 * ringing * Math.sin(TURN * 5 * time);
    group.rotation.z = tilt;
    group.position.y = 1.1 * Math.abs(tilt);
    clapper.rotation.z = ringing * 0.6 * Math.sin(TURN * 8 * time);
    hands[0].rotation.z = 1.03 - (time * TURN) / 43200;
    hands[1].rotation.z = -0.89 - (time * TURN) / 3600;
    hands[2].rotation.z = -2.3 - (time * TURN) / 60;
  };
}

/**
 * Builds a clipboard with abstract task rows. Only a completed state draws the ticks.
 * @param {THREE.Group} group - Stage for a page and a pencil leaning alongside it.
 * @returns {Function} Changes checkmarks row by row as progress advances.
 */
export function createTasks(group) {
  group.userData.shadow = [0.7, 0.38];
  const board = new THREE.Group();
  group.add(board);
  board.rotation.x = -0.08;
  board.rotation.z = 0.045;
  board.position.y = 0.13;
  block(board, blue, 0, 2.04, 0, 3.34, 4.08, 0.27, 0.13);
  block(board, white, 0, 2.02, 0.17, 2.98, 3.71, 0.08);
  block(board, silver, 0, 3.86, 0.285, 1.46, 0.42, 0.19, 0.09);
  block(board, navy, 0, 3.73, 0.38, 1.23, 0.08, 0.06);
  const marks = [];
  for (let i = 0; i < 3; i++) {
    const y = 2.91 - i * 0.88;
    const x = -0.92;
    block(board, ink, x, y, 0.25, 0.56, 0.56, 0.08);
    block(board, white, x, y, 0.292, 0.43, 0.43, 0.04);
    block(board, navy, 0.38, y + 0.095, 0.23, 1.63, 0.135, 0.05);
    const length = 1.05 + i * 0.15;
    block(board, cyan, -0.42 + length / 2, y - 0.13, 0.23, length, 0.107, 0.04);
    const tick = new THREE.Group();
    tick.position.set(x + 0.06, y + 0.1, 0.38);
    board.add(tick);
    block(tick, green, -0.21, -0.09, 0, 0.48, 0.21, 0.11).rotation.z = -0.78;
    block(tick, green, 0.135, 0.018, 0, 0.78, 0.21, 0.115).rotation.z = 0.88;
    marks.push(tick);
  }
  const pencil = new THREE.Group();
  group.add(pencil);
  block(pencil, gold, 0, 1.5, 0, 0.29, 2.46, 0.29, 0.055);
  block(pencil, silver, 0, 2.69, 0, 0.32, 0.2, 0.32);
  block(pencil, red, 0, 2.92, 0, 0.29, 0.29, 0.29);
  piece(
    pencil,
    new THREE.ConeGeometry(0.18, 0.39, 8),
    ink,
    0,
    0.16,
    0,
  ).rotation.z = Math.PI;
  pencil.position.set(1.28, 0.16, 0.64);
  return ({ state, previous, progress, time }) => {
    const fraction = mix(
      Number(!!previous.done),
      Number(!!state.done),
      progress,
    );
    marks.forEach((tick, index) => {
      const amount = THREE.MathUtils.clamp(
        fraction * marks.length - index,
        0,
        1,
      );
      tick.visible = amount > 0;
      tick.scale.setScalar(amount + 0.095 * Math.sin(Math.PI * amount));
    });
    pencil.rotation.z = -0.37 - 0.078 * Math.sin(time * 3);
  };
}

/**
 * Creates a screen with a browser, a webpage and a video player.
 * No text, URLs, names, counts or progress data are taken from external services.
 * @param {THREE.Group} group - Root at the keyboard base.
 * @returns {Function} Stages the desktop, website or lesson and animates its content.
 */
export function createComputer(group) {
  group.userData.shadow = [1.16, 1];
  block(group, blue, 0, 0.14, 0, 5.83, 0.25, 3.34, 0.1);
  block(group, silver, 0, 0.27, 0.03, 5.78, 0.11, 3.24, 0.05);
  block(group, navy, 0, 0.33, -0.35, 5.04, 0.06, 1.51);
  block(group, cyan, 0, 0.346, 1.01, 1.9, 0.05, 0.93);
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 11; j++) {
      if (i === 3 && j >= 3 && j <= 7) continue;
      block(
        group,
        ink,
        (j - 5) * 0.446,
        0.42,
        -0.9 + i * 0.39,
        0.36,
        0.139,
        0.3,
      );
    }
  }
  block(group, ink, 0, 0.42, 0.27, 2.15, 0.14, 0.3);
  const display = new THREE.Group();
  display.position.set(0, 0.23, -1.48);
  display.rotation.x = -0.16;
  group.add(display);
  block(display, blue, 0, 1.83, 0, 5.79, 3.64, 0.29, 0.14);
  block(display, navy, 0, 1.84, 0.145, 5.67, 3.54, 0.09);
  block(display, ink, 0, 1.81, 0.196, 5.34, 3.1, 0.05);
  disc(display, silver, 0.045, 0, 3.48, 0.21);
  const desktop = new THREE.Group();
  display.add(desktop);
  for (let i = 0; i < 4; i++) {
    const panel = block(
      desktop,
      [cyan, blue, gold, white][i],
      (i - 1.5) * 0.51,
      1.81,
      0.34,
      0.4,
      0.4,
      0.13,
    );
    panel.rotation.z = 0.18;
  }
  const page = new THREE.Group();
  display.add(page);
  page.position.set(0, 1.84, 0.33);
  const panel = block(page, white, 0, 0, 0, 4.78, 2.66, 0.1);
  block(page, cyan, 0, 1.13, 0.075, 4.78, 0.38, 0.07);
  for (let i = 0; i < 3; i++)
    disc(page, white, 0.073, -2.15 + i * 0.22, 1.13, 0.137);
  block(page, white, 0.12, 1.13, 0.134, 2.44, 0.15, 0.04);
  const website = new THREE.Group();
  page.add(website);
  const globe = disc(website, blue, 0.91, -1.16, -0.2, 0.12, 0.07);
  const latitude = new THREE.TorusGeometry(0.84, 0.034, 8, 44);
  piece(globe, latitude, white, 0, 0.066, 0).rotation.x = -Math.PI / 2;
  const meridian = piece(globe, latitude, white, 0, 0.07, 0);
  meridian.rotation.x = -Math.PI / 2;
  meridian.scale.x = 0.45;
  block(website, white, -1.16, -0.2, 0.19, 1.67, 0.075, 0.04);
  block(website, white, -1.16, -0.2, 0.19, 0.075, 1.67, 0.04);
  for (let i = 0; i < 3; i++) {
    const width = 1.7 - i * 0.23;
    block(
      website,
      ink,
      0.13 + width / 2,
      0.44 - i * 0.26,
      0.12,
      width,
      0.14,
      0.05,
    );
  }
  block(website, gold, 0.79, -0.67, 0.125, 1.32, 0.45, 0.1);
  const lesson = new THREE.Group();
  lesson.position.set(0, -0.18, 0.17);
  page.add(lesson);
  block(lesson, navy, 0, 0, 0, 4.4, 1.99, 0.09);
  const play = piece(
    lesson,
    new THREE.CylinderGeometry(0.68, 0.68, 0.1, 3),
    amber,
    0,
    0.13,
    0.11,
  );
  play.rotation.x = Math.PI / 2;
  play.rotation.y = Math.PI / 2;
  block(lesson, cyan, 0, -0.71, 0.095, 3.87, 0.16, 0.07);
  const track = block(lesson, amber, 0, -0.71, 0.15, 3.87, 0.16, 0.08);
  const cursor = disc(lesson, white, 0.115, 0, -0.71, 0.22);
  return ({ state, previous, progress, phase, time }) => {
    const opening = mix(
      Number(!!(previous.web || previous.lesson)),
      Number(!!(state.web || state.lesson)),
      progress,
    );
    desktop.visible = opening < 0.06;
    desktop.rotation.z = 0.1 * Math.sin(time * 2);
    page.visible = opening >= 0.06;
    page.scale.setScalar(opening);
    // Opening the player from the desktop must not pass through an unrequested website.
    const playing =
      previous.web || state.web
        ? mix(Number(!!previous.lesson), Number(!!state.lesson), progress)
        : Number(!!(previous.lesson || state.lesson));
    website.visible = playing < 0.5;
    lesson.visible = !website.visible;
    panel.material = lesson.visible ? ink : white;
    lesson.scale.setScalar(0.7 + 0.3 * playing);
    playerPosition(track, cursor, phase);
    play.position.y = 0.13 + 0.042 * Math.sin(time * 4);
    meridian.scale.x = 0.3 + 0.2 * Math.cos(time * 2);
  };
}

/**
 * Moves a symbolic playhead over a fixed track without showing a measured percentage.
 * @param {THREE.Mesh} track - Filled portion of the track.
 * @param {THREE.Mesh} cursor - Playhead.
 * @param {number} phase - Normalized animated interval.
 * @returns {void}
 */
function playerPosition(track, cursor, phase) {
  track.scale.x = 0.12 + 0.58 * phase;
  track.position.x = 1.935 * (track.scale.x - 1);
  cursor.position.x = track.position.x + 1.935 * track.scale.x;
}
