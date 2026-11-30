/**
 * The room's furniture (`room/furniture.ts`, from the real `furniture.glb`): each shot shows only the pieces the engine
 * furnishes it with, each where the engine puts it, so the person sits on the seat, writes on the desk's notebook and
 * looks at the screen the engine framed: the armchair or the chair under the hips at the seat's height, the desk and
 * its notebook, the laptop only in the shots that have one (not in the overhead shot of the notebook, where its lid
 * would cover the page), and the standing screen of the «pantalla» shots with its pole down to the floor.
 */
import { Vector3, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { planShot } from "../../web/src/app/routes/preproduction/camera/shot-plan.ts";
import { createFurniture, type Furniture } from "../../web/src/app/routes/preproduction/camera/room/furniture.ts";
import {
  FURNITURE_MODEL_PATH,
  FURNITURE_NODES,
} from "../../web/src/app/routes/preproduction/camera/room/room-places.ts";
import type { Shot } from "../../web/src/server/storage/shots.ts";
import { readRoomModel } from "./room-model-files.ts";

const context = { text: "Esto que te voy a contar cambia cómo grabás", wordsPerSecond: 2.5 };
let model: Object3D;

beforeAll(async () => {
  model = await readRoomModel(FURNITURE_MODEL_PATH);
});

/** The furniture showing a shot, its matrices up to date. */
function furnished(shot: Shot): { furniture: Furniture; props: ReturnType<typeof planShot>["props"] } {
  const furniture = createFurniture(model, { value: 0 });
  const { props } = planShot(shot, context);
  furniture.show(props);
  furniture.root.updateMatrixWorld(true);
  return { furniture, props };
}

/** The pieces showing, by name. */
function shown(furniture: Furniture): string[] {
  return Object.values(FURNITURE_NODES)
    .filter((name) => furniture.root.getObjectByName(name)?.visible)
    .sort();
}

const where = (furniture: Furniture, name: string) =>
  furniture.root.getObjectByName(name)!.getWorldPosition(new Vector3());

describe("the room's furniture", () => {
  it("seats the person on the armchair or the chair, at the seat's height, under the hips", () => {
    for (const [shot, piece] of [
      [{ postura: "sentado", lugar: "en el sillón" }, FURNITURE_NODES.armchair],
      [{ postura: "sentado" }, FURNITURE_NODES.chair],
    ] as const) {
      const { furniture, props } = furnished(shot);
      expect(shown(furniture)).toEqual([piece]);
      const top = where(furniture, `${piece}-seat-top`);
      expect(top.y).toBeCloseTo(props.seat!.height, 2);
      expect(Math.hypot(top.x - props.seat!.position[0], top.z - props.seat!.position[2])).toBeLessThan(0.15);
      furniture.dispose();
    }
  });

  it("puts the desk and the notebook where the engine does, without the laptop over the page", () => {
    const { furniture, props } = furnished({
      postura: "sentado",
      gesto: "escribe",
      angulo: "cenital",
      plano: "detalle",
    });
    expect(shown(furniture)).toEqual([FURNITURE_NODES.chair, FURNITURE_NODES.desk, FURNITURE_NODES.notebook].sort());
    expect(where(furniture, FURNITURE_NODES.desk).toArray()).toEqual(props.desk!.center);
    expect(where(furniture, FURNITURE_NODES.notebook).toArray()).toEqual(props.notebook!.center);
    furniture.dispose();
  });

  it("shows the laptop where the engine frames it, turned toward the person", () => {
    const { furniture, props } = furnished({ postura: "sentado", angulo: "sobre_hombro", lugar: "en el escritorio" });
    expect(shown(furniture)).toContain(FURNITURE_NODES.laptop);
    const laptop = furniture.root.getObjectByName(FURNITURE_NODES.laptop)!;
    expect(laptop.getWorldPosition(new Vector3()).distanceTo(new Vector3(...props.screen!.center))).toBeLessThan(1e-6);
    // its display faced +Z in the model: turned by the plan's yaw, it faces the person (toward -Z here)
    const facing = new Vector3(0, 0, 1).applyQuaternion(laptop.getWorldQuaternion(laptop.quaternion.clone()));
    expect(facing.z).toBeCloseTo(Math.cos(props.screen!.yaw), 5);
    furniture.dispose();
  });

  it("stands the «pantalla» shots' screen where the engine puts it, its pole from the floor to its bottom", () => {
    const { furniture, props } = furnished({ plano: "pantalla" });
    expect(shown(furniture)).toEqual([FURNITURE_NODES.screen, FURNITURE_NODES.screenPole].sort());
    const screen = props.screen!;
    expect(where(furniture, FURNITURE_NODES.screen).toArray()).toEqual(screen.center);
    const pole = furniture.root.getObjectByName(FURNITURE_NODES.screenPole)!;
    const foot = pole.getWorldPosition(new Vector3());
    expect([foot.x, foot.y, foot.z]).toEqual([screen.center[0], 0, screen.center[2]]);
    // the pole is a meter in the model: stretched to the screen's bottom
    expect(pole.scale.y).toBeCloseTo(screen.center[1] - screen.size[1] / 2, 6);
    furniture.dispose();
  });

  it("shows nothing for a shot standing or walking with nothing around", () => {
    const { furniture } = furnished({ movimiento: "camina_hacia_camara", postura: "caminando" });
    expect(shown(furniture)).toEqual([]);
    furniture.dispose();
  });
});
