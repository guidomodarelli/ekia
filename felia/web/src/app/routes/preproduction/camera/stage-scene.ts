/**
 * The camera viewer's 3D scene, without a renderer (`camera-stage.ts` draws it twice, from outside and from the
 * phone): a wireframe set (a floor with a grid and two walls of wire), the mannequin, the phone with its pyramid of
 * view (what ends in the reel, with the zoom of the edit) on its tripod or in a hand, and each shot's props (a seat, a
 * desk with a notebook, a screen) and paths (where the phone goes, where its frame points and where the person
 * walks), in the accent color.
 *
 * The phone, its pyramid, its support and the paths live on {@link HELPERS_LAYER}: the view from the phone does not
 * see them. Everything it creates is freed when the shot changes (the props and paths) and in `dispose`.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { createMannequin } from "./mannequin.ts";
import { REEL_ASPECT, SET_WALLS, type ShotPlan, type ShotPose, type StageProps, type Vec3 } from "./shot-plan.ts";
import { disposeObjectTree } from "./three-dispose.ts";

/** The layer of what only the view of the set shows (the phone and its helpers). */
export const HELPERS_LAYER = 1;
/** The floor's grid: its size and the spacing of its lines, in meters. */
const FLOOR = { size: 7, step: 0.5, centerZ: 0.5 } as const;
const WALL_STEP = 0.5;
const PHONE = { width: 0.075, height: 0.155, depth: 0.009 } as const;
/** How far the pyramid of view reaches (to the framed person, within these). */
const PYRAMID_REACH = { min: 0.35, max: 3.2 } as const;
const PATH_MIN_LENGTH = 0.05;
/** The spacing of the «interface» rows drawn on a screen. */
const SCREEN_ROW_STEP = 0.07;
/** An open notebook on the desk and the spacing of its ruled lines, in meters. */
const NOTEBOOK = { width: 0.21, length: 0.28, ruleStep: 0.025 } as const;
const AIM_MIN_DEGREES = 8;

/** The colors of the scene, from Felia's tokens (`camera-stage.ts` reads them from the page). */
export interface StagePalette {
  background: number;
  grid: number;
  wall: number;
  /** The mannequin. */
  body: number;
  /** Lines and small dark parts. */
  ink: number;
  /** The phone, its pyramid and the paths. */
  accent: number;
  /** The fill of the props. */
  prop: number;
}

/** The scene and how to show a shot in it. */
export interface StageScene {
  scene: Scene;
  /** The phone's own camera: what «Lo que se ve» renders. */
  phoneCamera: PerspectiveCamera;
  /** Puts the props and paths of a shot (freeing those of the one before). */
  showShot(plan: ShotPlan): void;
  /** Puts the mannequin and the phone as they are at one instant. */
  place(pose: ShotPose, plan: ShotPlan): void;
  dispose(): void;
}

/** Puts an object and everything under it on the helpers' layer. */
function onHelpersLayer<Item extends Object3D>(object: Item): Item {
  object.traverse((child) => child.layers.set(HELPERS_LAYER));
  return object;
}

/** A wire grid of `width` × `height` in its XY plane, from its bottom edge up, centered in X. */
function wireGrid(width: number, height: number, step: number, material: Material): LineSegments {
  const points: number[] = [];
  for (let x = -width / 2; x <= width / 2 + 1e-6; x += step) points.push(x, 0, 0, x, height, 0);
  for (let y = 0; y <= height + 1e-6; y += step) points.push(-width / 2, y, 0, width / 2, y, 0);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  return new LineSegments(geometry, material);
}

/** A box with its edges drawn, the look of every prop. */
function wireBox(size: Vec3, center: Vec3, fill: Material, edges: Material): Group {
  const group = new Group();
  const geometry = new BoxGeometry(size[0], size[1], size[2]);
  group.add(new Mesh(geometry, fill), new LineSegments(new EdgesGeometry(geometry), edges));
  group.position.set(center[0], center[1], center[2]);
  return group;
}

/** A line through the points (dashed with `dashed`), with an arrowhead at its end. */
function pathLine(points: readonly Vec3[], material: LineBasicMaterial | LineDashedMaterial, arrow: Material): Group {
  const group = new Group();
  const geometry = new BufferGeometry().setFromPoints(points.map((point) => new Vector3(point[0], point[1], point[2])));
  const line = new Line(geometry, material);
  if (material instanceof LineDashedMaterial) line.computeLineDistances();
  group.add(line);
  const end = points.at(-1);
  const before = points.at(-4) ?? points[0];
  if (end && before) {
    const direction = new Vector3(end[0] - before[0], end[1] - before[1], end[2] - before[2]);
    if (direction.length() > 1e-4) {
      const head = new Mesh(new ConeGeometry(0.035, 0.09, 10), arrow);
      head.position.set(end[0], end[1], end[2]);
      head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize());
      group.add(head);
    }
  }
  return group;
}

const pathLength = (points: readonly Vec3[]) =>
  points.reduce((total, point, index) => {
    const previous = points[index - 1];
    return previous
      ? total + Math.hypot(point[0] - previous[0], point[1] - previous[1], point[2] - previous[2])
      : total;
  }, 0);

/** How many degrees the phone's frame turns along the shot (a pan, a whip, an orbit). */
function aimTurnDegrees(plan: ShotPlan): number {
  const look = (index: number) => {
    const camera = plan.paths.camera[index];
    const aim = plan.paths.aim[index];
    return camera && aim ? new Vector3(aim[0] - camera[0], 0, aim[2] - camera[2]).normalize() : new Vector3(0, 0, 1);
  };
  return (look(0).angleTo(look(plan.paths.aim.length - 1)) * 180) / Math.PI;
}

/** The props of a shot: a seat, a desk with its notebook, a screen on its stand. */
function buildProps(props: StageProps, palette: StagePalette): Group {
  const group = new Group();
  const fill = new MeshLambertMaterial({ color: palette.prop, transparent: true, opacity: 0.55 });
  const edges = new LineBasicMaterial({ color: palette.ink, transparent: true, opacity: 0.45 });
  if (props.seat) {
    const { position, height, kind } = props.seat;
    const width = kind === "sillon" ? 0.85 : 0.48;
    const seat = new Group();
    seat.name = "seat";
    seat.add(
      wireBox([width, height, 0.5], [position[0], height / 2, position[2] - 0.02], fill, edges),
      wireBox([width, 0.5, 0.08], [position[0], height + 0.25, position[2] - 0.27], fill, edges),
    );
    if (kind === "sillon")
      for (const side of [-1, 1])
        seat.add(
          wireBox(
            [0.12, 0.2, 0.5],
            [position[0] + side * (width / 2 - 0.06), height + 0.1, position[2] - 0.02],
            fill,
            edges,
          ),
        );
    group.add(seat);
  }
  if (props.desk) {
    const { center, width, depth, height } = props.desk;
    const desk = new Group();
    desk.name = "desk";
    desk.add(wireBox([width, 0.035, depth], [center[0], height - 0.0175, center[2]], fill, edges));
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        desk.add(
          wireBox(
            [0.035, height - 0.035, 0.035],
            [center[0] + x * (width / 2 - 0.04), (height - 0.035) / 2, center[2] + z * (depth / 2 - 0.04)],
            fill,
            edges,
          ),
        );
    group.add(desk);
  }
  if (props.notebook) {
    const paper = new MeshLambertMaterial({ color: palette.background });
    const notebook = wireBox([NOTEBOOK.width, 0.008, NOTEBOOK.length], props.notebook.center, paper, edges);
    notebook.name = "notebook";
    // its ruled lines, so the page reads against the desk from above
    const ruled: number[] = [];
    for (let line = 1; line * NOTEBOOK.ruleStep < NOTEBOOK.length - 0.02; line++) {
      const z = -NOTEBOOK.length / 2 + line * NOTEBOOK.ruleStep;
      ruled.push(-NOTEBOOK.width / 2 + 0.02, 0.0045, z, NOTEBOOK.width / 2 - 0.02, 0.0045, z);
    }
    const ruledGeometry = new BufferGeometry();
    ruledGeometry.setAttribute("position", new Float32BufferAttribute(ruled, 3));
    notebook.add(
      new LineSegments(
        ruledGeometry,
        new LineBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.55 }),
      ),
    );
    group.add(notebook);
  }
  if (props.screen) {
    const { center, size, yaw, base } = props.screen;
    const screen = new Group();
    screen.name = "screen";
    const frame = new MeshLambertMaterial({ color: palette.ink });
    const glow = new MeshBasicMaterial({ color: palette.background, side: DoubleSide });
    const interfaceLines = new LineBasicMaterial({ color: palette.accent });
    const body = new Mesh(new BoxGeometry(size[0] + 0.03, size[1] + 0.03, 0.02), frame);
    const display = new Mesh(new PlaneGeometry(size[0], size[1]), glow);
    display.position.z = 0.0105;
    // a few rows of «interface», so it reads as a screen and not as a blank sign
    const rows: number[] = [];
    const rowCount = Math.max(2, Math.floor((size[1] - 0.06) / SCREEN_ROW_STEP));
    for (let row = 0; row < rowCount; row++) {
      const y = size[1] / 2 - 0.05 - row * SCREEN_ROW_STEP;
      const length = row % 2 ? size[0] * 0.55 : size[0] * 0.75;
      rows.push(-size[0] / 2 + 0.03, y, 0.012, -size[0] / 2 + 0.03 + length, y, 0.012);
    }
    const rowGeometry = new BufferGeometry();
    rowGeometry.setAttribute("position", new Float32BufferAttribute(rows, 3));
    // on a stand down to the floor, or a laptop's keyboard lying on the desk in front of it
    const support =
      base === "stand"
        ? new Mesh(new BoxGeometry(0.025, center[1] - size[1] / 2, 0.025), frame)
        : new Mesh(new BoxGeometry(size[0] + 0.03, 0.015, size[1]), frame);
    if (base === "stand") support.position.y = -(size[1] / 2) - (center[1] - size[1] / 2) / 2;
    else support.position.set(0, -(size[1] / 2) - 0.02, size[1] / 2);
    screen.add(body, display, new LineSegments(rowGeometry, interfaceLines), support);
    screen.position.set(center[0], center[1], center[2]);
    screen.rotation.y = yaw;
    group.add(screen);
  }
  return group;
}

/** The paths of a shot: the phone's (and where its frame points, when it turns) and the person's on the floor. */
function buildPaths(plan: ShotPlan, palette: StagePalette): Group {
  const group = new Group();
  const accent = new LineBasicMaterial({ color: palette.accent });
  const accentDashed = new LineDashedMaterial({ color: palette.accent, dashSize: 0.04, gapSize: 0.03 });
  const inkDashed = new LineDashedMaterial({
    color: palette.ink,
    dashSize: 0.08,
    gapSize: 0.06,
    transparent: true,
    opacity: 0.6,
  });
  const accentFill = new MeshBasicMaterial({ color: palette.accent });
  const inkFill = new MeshBasicMaterial({ color: palette.ink, transparent: true, opacity: 0.6 });
  if (pathLength(plan.paths.camera) > PATH_MIN_LENGTH)
    group.add(onHelpersLayer(pathLine(plan.paths.camera, accent, accentFill)));
  if (aimTurnDegrees(plan) > AIM_MIN_DEGREES)
    group.add(onHelpersLayer(pathLine(plan.paths.aim, accentDashed, accentFill)));
  const walked = plan.paths.subject.map((point): Vec3 => [point[0], 0.012, point[2]]);
  if (pathLength(walked) > PATH_MIN_LENGTH * 4) group.add(onHelpersLayer(pathLine(walked, inkDashed, inkFill)));
  return group;
}

/**
 * The scene.
 *
 * @param palette its colors.
 * @returns the scene and how to show each shot and instant.
 */
export function createStageScene(palette: StagePalette): StageScene {
  const scene = new Scene();
  scene.background = new Color(palette.background);
  scene.add(new HemisphereLight(0xffffff, 0x9a9a9a, 2.3));
  const sun = new DirectionalLight(0xffffff, 1.3);
  sun.position.set(2.5, 4, 3);
  scene.add(sun);

  // the set: the floor's grid and two walls of wire
  const gridLines = new LineBasicMaterial({ color: palette.grid });
  const wallLines = new LineBasicMaterial({ color: palette.wall, transparent: true, opacity: 0.3 });
  const floor = wireGrid(FLOOR.size, FLOOR.size, FLOOR.step, gridLines);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, FLOOR.centerZ + FLOOR.size / 2);
  const backWall = wireGrid(FLOOR.size, SET_WALLS.height, WALL_STEP, wallLines);
  backWall.position.z = SET_WALLS.back;
  const sideWall = wireGrid(FLOOR.size, SET_WALLS.height, WALL_STEP, wallLines);
  sideWall.rotation.y = Math.PI / 2;
  sideWall.position.set(SET_WALLS.side, 0, FLOOR.centerZ);
  scene.add(floor, backWall, sideWall);

  const mannequin = createMannequin({ body: palette.body, ink: palette.ink, object: palette.prop });
  scene.add(mannequin.root);

  // the phone: its body, its lens, its pyramid of view and its support (a tripod or a hand)
  const phone = new Group();
  phone.name = "phone";
  const accentSolid = new MeshLambertMaterial({ color: palette.accent });
  const inkSolid = new MeshLambertMaterial({ color: palette.ink });
  const lens = new Mesh(new CapsuleGeometry(0.008, 0.001, 2, 8), inkSolid);
  lens.position.set(-0.022, 0.06, -PHONE.depth / 2 - 0.002);
  phone.add(new Mesh(new BoxGeometry(PHONE.width, PHONE.height, PHONE.depth), accentSolid), lens);
  const pyramidGeometry = new BufferGeometry();
  pyramidGeometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(16 * 3), 3));
  const pyramid = new LineSegments(pyramidGeometry, new LineBasicMaterial({ color: palette.accent }));
  pyramid.frustumCulled = false;
  const frame = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      color: palette.accent,
      transparent: true,
      opacity: 0.07,
      side: DoubleSide,
      depthWrite: false,
    }),
  );
  phone.add(pyramid, frame);
  const tripodGeometry = new BufferGeometry();
  tripodGeometry.setAttribute("position", new Float32BufferAttribute(new Float32Array(8 * 3), 3));
  const tripod = new LineSegments(tripodGeometry, new LineBasicMaterial({ color: palette.ink }));
  tripod.name = "tripod";
  tripod.frustumCulled = false;
  const hand = new Mesh(new CapsuleGeometry(0.03, 0.06, 4, 8), new MeshLambertMaterial({ color: palette.body }));
  hand.name = "phone-hand";
  scene.add(onHelpersLayer(phone), onHelpersLayer(tripod), onHelpersLayer(hand));

  const phoneCamera = new PerspectiveCamera(52, REEL_ASPECT, 0.02, 60);
  let shotObjects: Group | null = null;
  const lookDown = new Vector3();
  const tilt = new Quaternion();

  return {
    scene,
    phoneCamera,
    showShot(plan) {
      if (shotObjects) {
        disposeObjectTree(shotObjects);
        shotObjects.removeFromParent();
      }
      shotObjects = new Group();
      shotObjects.name = "shot";
      shotObjects.add(buildProps(plan.props, palette), buildPaths(plan, palette));
      scene.add(shotObjects);
    },
    place(pose, plan) {
      mannequin.pose(pose.subject);
      const [x, y, z] = pose.camera.position;
      phoneCamera.position.set(x, y, z);
      phoneCamera.up.set(pose.camera.up[0], pose.camera.up[1], pose.camera.up[2]);
      phoneCamera.lookAt(pose.camera.target[0], pose.camera.target[1], pose.camera.target[2]);
      phoneCamera.fov = pose.outputFov;
      phoneCamera.updateProjectionMatrix();
      phone.position.copy(phoneCamera.position);
      phone.quaternion.copy(phoneCamera.quaternion);

      // the pyramid: from the lens to the frame of the result, as far as the framed point
      const toTarget = Math.hypot(pose.camera.target[0] - x, pose.camera.target[1] - y, pose.camera.target[2] - z);
      const depth = Math.min(PYRAMID_REACH.max, Math.max(PYRAMID_REACH.min, toTarget));
      const halfHeight = depth * Math.tan((pose.outputFov * Math.PI) / 360);
      const halfWidth = halfHeight * REEL_ASPECT;
      const corners = [
        [-halfWidth, -halfHeight],
        [halfWidth, -halfHeight],
        [halfWidth, halfHeight],
        [-halfWidth, halfHeight],
      ] as const;
      const positions = pyramidGeometry.getAttribute("position") as Float32BufferAttribute;
      corners.forEach(([cornerX, cornerY], index) => {
        const [nextX, nextY] = corners[(index + 1) % corners.length]!;
        positions.setXYZ(index * 2, 0, 0, 0);
        positions.setXYZ(index * 2 + 1, cornerX, cornerY, -depth);
        positions.setXYZ(8 + index * 2, cornerX, cornerY, -depth);
        positions.setXYZ(8 + index * 2 + 1, nextX, nextY, -depth);
      });
      positions.needsUpdate = true;
      frame.position.set(0, 0, -depth);
      frame.scale.set(halfWidth * 2, halfHeight * 2, 1);

      // the support: a tripod to the floor, or the hand that holds it
      const onTripod = plan.support === "tripode";
      tripod.visible = onTripod;
      hand.visible = !onTripod;
      lookDown.set(0, -1, 0).applyQuaternion(phoneCamera.quaternion);
      if (onTripod) {
        const legs = tripodGeometry.getAttribute("position") as Float32BufferAttribute;
        const top = new Vector3(x, y, z).addScaledVector(lookDown, PHONE.height / 2);
        const spread = Math.min(0.38, Math.max(0.12, top.y * 0.3));
        for (let leg = 0; leg < 3; leg++) {
          const angle = (leg * 2 * Math.PI) / 3 + Math.PI / 6;
          legs.setXYZ(leg * 2, top.x, top.y, top.z);
          legs.setXYZ(leg * 2 + 1, top.x + spread * Math.cos(angle), 0, top.z + spread * Math.sin(angle));
        }
        legs.setXYZ(6, top.x, top.y, top.z);
        legs.setXYZ(7, top.x, Math.max(0, top.y - 0.25), top.z);
        legs.needsUpdate = true;
      } else {
        hand.position.set(x, y, z).addScaledVector(lookDown, PHONE.height / 2 + 0.03);
        hand.quaternion.copy(tilt.copy(phoneCamera.quaternion));
      }
    },
    dispose() {
      disposeObjectTree(scene);
      scene.clear();
      shotObjects = null;
    },
  };
}
