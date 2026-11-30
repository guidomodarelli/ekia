/**
 * Loads the camera viewer's 3D only when the viewer opens: the modules that draw it (`camera-stage.ts`, today's set,
 * and `room/room-stage.ts`, the room), which Vite makes chunks of their own so the page of Guiones does not download
 * Three.js until then, and then the models: the mannequin, the furniture and the places the viewer's shots use, all
 * at once. It lives outside the component because the native React Compiler does not compile an `import()` inside one.
 *
 * The room needs its models; today's set needs only the mannequin. So when a place or the furniture does not load (a
 * Reloop compiled without them, a broken file), the viewer still opens with today's set, saying so in a short notice,
 * and the console says which file and what Reloop answered.
 *
 * @throws {MannequinModelError} when the mannequin does not load (see `mannequin-model-error.ts`): then neither 3D can
 *   show the person; any other error when a module itself does not load.
 */
import type { Object3D } from "three";
import type { RoomModels } from "./room/room-scene.ts";
import { FURNITURE_MODEL_PATH, placeModelPath, type Place } from "./room/room-places.ts";

/** What the viewer can draw with what loaded. */
export type LoadedCameraStage = { kind: "room" | "set" } & Awaited<ReturnType<typeof loadModules>> & {
    mannequinModel: Object3D;
  } & ({ kind: "room"; models: RoomModels } | { kind: "set"; notice: string });

/** The modules that draw the 3D (the room's imports today's set's, so they share Three.js). */
async function loadModules() {
  const [set, room] = await Promise.all([import("./camera-stage.ts"), import("./room/room-stage.ts")]);
  return {
    createCameraStage: set.createCameraStage,
    paletteFrom: set.paletteFrom,
    createRoomStage: room.createRoomStage,
  };
}

/**
 * Loads the 3D for a viewer whose shots happen in `places`.
 *
 * @param places the places of the viewer's shots (`placeOf`).
 * @param base where Reloop is: the page's own address by default.
 * @returns the modules and the models: the room's, or today's set's with the notice of why.
 */
export async function loadCameraStage(
  places: readonly Place[],
  base: string = document.baseURI,
): Promise<LoadedCameraStage> {
  const modules = await loadModules();
  const [{ loadMannequinModel, MANNEQUIN_MODEL_PATH }, { loadPlaceModel, PlaceModelError }] = await Promise.all([
    import("./mannequin-model.ts"),
    import("./room/place-models.ts"),
  ]);
  const wanted = [...new Set(places)];
  const room = Promise.all([
    loadPlaceModel(FURNITURE_MODEL_PATH, base),
    ...wanted.map((place) => loadPlaceModel(placeModelPath(place), base)),
  ]);
  // the room's files may fail later; the mannequin's failure is the one the viewer reports first
  room.catch(() => {});
  const mannequinModel = await loadMannequinModel(new URL(MANNEQUIN_MODEL_PATH, base).href);
  try {
    const [furniture, ...placeModels] = await room;
    const loadedPlaces = new Map(wanted.map((place, index) => [place, placeModels[index]!]));
    return {
      ...modules,
      kind: "room",
      mannequinModel,
      models: { mannequin: mannequinModel, furniture, places: loadedPlaces },
    };
  } catch (roomError) {
    if (!(roomError instanceof PlaceModelError)) throw roomError;
    console.error(
      `load-camera-stage:loadCameraStage la habitación no cargó, va el set de siempre: ${roomError.message}`,
      roomError,
    );
    return { ...modules, kind: "set", mannequinModel, notice: roomError.userMessage };
  }
}
