/**
 * The camera viewer's 3D scene, without a renderer (`camera-stage.ts` draws it twice, from outside and from the
 * phone): a wireframe set (a floor with a grid and two walls of wire), the mannequin (`mannequin.glb`), the phone with its pyramid of
 * view (what ends in the reel, with the zoom of the edit) on its tripod, on a stand with an arm over the desk, in the
 * mannequin's own hand (a selfie), on a selfie stick in that hand or, to orbit or follow, in someone's hand from
 * behind, and each shot's props (a seat, a desk with a notebook, a screen) and paths (where the phone goes, where its
 * frame points and where the person walks), in the accent color.
 *
 * The phone, its pyramid, its support and the paths live on {@link HELPERS_LAYER}: the view from the phone does not
 * see them. Everything it creates is freed when the shot changes (the props, paths and stand) and in `dispose`.
 */
import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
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
  Scene,
  SphereGeometry,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { createMannequin } from "./mannequin.ts";
import {
  REEL_ASPECT,
  SET_WALLS,
  type PhoneStand,
  type ShotPlan,
  type ShotPose,
  type StageProps,
  type Vec3,
} from "./shot-plan.ts";
import { disposeObjectTree } from "./three-dispose.ts";

/** The layer of what only the view of the set shows (the phone and its helpers). */
export const HELPERS_LAYER = 1;
/** The floor's grid: its size and the spacing of its lines, in meters. */
const FLOOR = { size: 7, step: 0.5, centerZ: 0.5 } as const;
const WALL_STEP = 0.5;
const PHONE = { width: 0.075, height: 0.155, depth: 0.009 } as const;
/** A tripod's legs: how wide they open for its height (between these), and its stem down from the head. */
const TRIPOD = { spreadPerHeight: 0.3, narrowest: 0.12, widest: 0.38, stem: 0.25 } as const;
/** How far the pyramid of view reaches (to the framed person, within these). */
const PYRAMID_REACH = { min: 0.35, max: 3.2 } as const;
const PATH_MIN_LENGTH = 0.05;
/** The spacing of the «interface» rows drawn on a screen. */
const SCREEN_ROW_STEP = 0.07;
/** An open notebook on the desk and the spacing of its ruled lines, in meters. */
const NOTEBOOK = { width: 0.21, length: 0.28, ruleStep: 0.025 } as const;
/** The alarm clock in the wire set: its round case (the room has the real one, `prop-clock.glb`) and its two hands. */
const WIRE_CLOCK = { radius: 0.085, depth: 0.05, segments: 28 } as const;
const AIM_MIN_DEGREES = 8;

/** The colors of the scene, from Reloop's tokens (`camera-stage.ts` reads them from the page). */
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
  place(pose: ShotPose): void;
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

/** The props of a shot: a seat, a desk with its notebook and its alarm clock, a screen on its stand. */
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
  if (props.alarmClock) {
    const { face, pose } = props.alarmClock;
    const clock = new Group();
    clock.name = "alarm-clock";
    const caseGeometry = new CylinderGeometry(
      WIRE_CLOCK.radius,
      WIRE_CLOCK.radius,
      WIRE_CLOCK.depth,
      WIRE_CLOCK.segments,
    );
    // the cylinder stands along Y: standing, its face toward the phone (+Z); lying, face up
    caseGeometry.rotateX(Math.PI / 2).translate(0, 0, -WIRE_CLOCK.depth / 2);
    const paper = new MeshBasicMaterial({ color: palette.background });
    const hands: number[] = [
      0,
      0,
      0.002,
      0,
      WIRE_CLOCK.radius * 0.6,
      0.002,
      0,
      0,
      0.002,
      WIRE_CLOCK.radius * 0.45,
      0,
      0.002,
    ];
    const handsGeometry = new BufferGeometry();
    handsGeometry.setAttribute("position", new Float32BufferAttribute(hands, 3));
    clock.add(
      new Mesh(caseGeometry, paper),
      new LineSegments(new EdgesGeometry(caseGeometry, 20), edges),
      new LineSegments(handsGeometry, new LineBasicMaterial({ color: palette.ink })),
    );
    clock.position.set(face[0], face[1], face[2]);
    // lying: tipped back, its top away from the person (as `ALARM_CLOCK` in shot-plan.ts)
    if (pose === "lying") clock.rotation.set(-Math.PI / 2, Math.PI, 0, "YXZ");
    group.add(clock);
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

/** Line segments through pairs of points, in one geometry. */
function segments(pairs: readonly (readonly [Vec3, Vec3])[], material: Material): LineSegments {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      pairs.flatMap(([from, to]) => [...from, ...to]),
      3,
    ),
  );
  return new LineSegments(geometry, material);
}

/** Three legs opening from `top` down to the floor around `center`. */
function legsAround(top: Vec3, center: Vec3, spread: number): [Vec3, Vec3][] {
  return [0, 1, 2].map((leg) => {
    const angle = (leg * 2 * Math.PI) / 3 + Math.PI / 6;
    return [top, [center[0] + spread * Math.cos(angle), 0, center[2] + spread * Math.sin(angle)]];
  });
}

/**
 * What the phone stands on (`plan.stand`): a tripod under it, or a column beside the desk with its legs, an arm over
 * the table and the clamp down to the phone's back. In the ink color, thin lines like the rest of the set.
 *
 * @param stand the stand.
 * @param phone where the phone is (the tripod's stem and the clamp reach it).
 * @param palette the colors.
 */
function buildStand(stand: PhoneStand, phone: Vec3 | undefined, palette: StagePalette): Group {
  const group = new Group();
  group.name = "stand";
  const ink = new LineBasicMaterial({ color: palette.ink });
  if (stand.kind === "tripode") {
    const spread = Math.min(TRIPOD.widest, Math.max(TRIPOD.narrowest, stand.top[1] * TRIPOD.spreadPerHeight));
    const stemBottom: Vec3 = [stand.top[0], Math.max(0, stand.top[1] - TRIPOD.stem), stand.top[2]];
    const toPhone: [Vec3, Vec3][] = phone ? [[stand.top, [phone[0], phone[1] - PHONE.height / 2, phone[2]]]] : [];
    group.add(segments([...legsAround(stand.top, stand.foot, spread), [stand.top, stemBottom], ...toPhone], ink));
  } else {
    const baseTop: Vec3 = [stand.foot[0], TRIPOD.stem, stand.foot[2]];
    const clamp: [Vec3, Vec3][] = phone ? [[stand.grip, [phone[0], phone[1] + PHONE.depth, phone[2]]]] : [];
    group.add(
      segments(
        [
          ...legsAround(baseTop, stand.foot, TRIPOD.narrowest * 1.6),
          [stand.foot, stand.top],
          [stand.top, stand.grip],
          ...clamp,
        ],
        ink,
      ),
    );
  }
  return group;
}

const UP = new Vector3(0, 1, 0);

/** Stretches a cylinder of height 1 (along Y) from one point to another. */
function placeBetween(mesh: Mesh, from: Vec3, to: Vec3): void {
  const direction = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  mesh.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
  mesh.scale.set(1, direction.length(), 1);
  mesh.quaternion.setFromUnitVectors(UP, direction.normalize());
}

/** The selfie stick, a thin rod from the person's left hand to the phone: placed each instant. */
function createSelfieStick(palette: StagePalette): { root: Mesh; place(stick: ShotPose["stick"]): void } {
  const root = new Mesh(new CylinderGeometry(0.007, 0.007, 1, 10), new MeshLambertMaterial({ color: palette.ink }));
  root.name = "selfie-stick";
  return {
    root,
    place(stick) {
      root.visible = stick !== null;
      if (stick) placeBetween(root, stick.hand, stick.tip);
    },
  };
}

/** The hand (and arm) that holds the phone from behind to orbit or follow the person: placed each instant. */
function createPhoneHolder(palette: StagePalette): { root: Group; place(holder: ShotPose["holder"]): void } {
  const root = new Group();
  root.name = "phone-holder";
  const skin = new MeshLambertMaterial({ color: palette.body });
  const forearm = new Mesh(new CylinderGeometry(0.033, 0.033, 1, 12), skin);
  const upperArm = new Mesh(new CylinderGeometry(0.04, 0.04, 1, 12), skin);
  const hand = new Mesh(new SphereGeometry(0.04, 12, 8), skin);
  const elbow = new Mesh(new SphereGeometry(0.036, 12, 8), skin);
  root.add(forearm, upperArm, hand, elbow);
  return {
    root,
    place(holder) {
      root.visible = holder !== null;
      if (!holder) return;
      placeBetween(forearm, holder.hand, holder.elbow);
      placeBetween(upperArm, holder.elbow, holder.shoulder);
      hand.position.set(holder.hand[0], holder.hand[1], holder.hand[2]);
      elbow.position.set(holder.elbow[0], holder.elbow[1], holder.elbow[2]);
    },
  };
}

/**
 * The scene.
 *
 * @param palette its colors.
 * @param mannequinModel the mannequin's model, already loaded (`mannequin-model.ts`): the scene copies it.
 * @returns the scene and how to show each shot and instant.
 * @throws when the model is not the mannequin this code poses (`createMannequin`).
 */
export function createStageScene(palette: StagePalette, mannequinModel: Object3D): StageScene {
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

  const mannequin = createMannequin(mannequinModel, { object: palette.prop });
  scene.add(mannequin.root);

  // the phone: its body, its lens (flush on the side that faces the person), its pyramid of view
  const phone = new Group();
  phone.name = "phone";
  const accentSolid = new MeshLambertMaterial({ color: palette.accent });
  const lens = new Mesh(new CircleGeometry(0.0075, 16), new MeshBasicMaterial({ color: palette.ink }));
  lens.rotation.y = Math.PI;
  lens.position.set(-0.022, 0.06, -PHONE.depth / 2 - 0.0008);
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
  const holder = createPhoneHolder(palette);
  const stick = createSelfieStick(palette);
  scene.add(onHelpersLayer(phone), onHelpersLayer(holder.root), onHelpersLayer(stick.root));

  const phoneCamera = new PerspectiveCamera(52, REEL_ASPECT, 0.02, 60);
  let shotObjects: Group | null = null;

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
      if (plan.stand) shotObjects.add(onHelpersLayer(buildStand(plan.stand, plan.paths.camera[0], palette)));
      scene.add(shotObjects);
    },
    place(pose) {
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
      // the mannequin's own arm holds a selfie, and a stand is part of the shot: here only the stick and the hand from
      // behind (orbiting, following)
      holder.place(pose.holder);
      stick.place(pose.stick);
    },
    dispose() {
      disposeObjectTree(scene);
      scene.clear();
      shotObjects = null;
    },
  };
}
