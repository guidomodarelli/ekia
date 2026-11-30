/**
 * Loads the camera viewer's 3D only when the viewer opens: the module that draws it (`camera-stage.ts`, with Three.js),
 * which Vite makes a chunk of its own so the page of Guiones does not download Three.js until then, and then the
 * mannequin's model (`mannequin.glb`), which the stage needs already loaded. It lives outside the component because the
 * native React Compiler does not compile an `import()` inside one.
 *
 * @returns the 3D module and the mannequin's model.
 * @throws {MannequinModelError} when the model does not load (see `mannequin-model-error.ts`); any other error when the
 *   module itself does not.
 */
export async function loadCameraStage() {
  const stage = await import("./camera-stage.ts");
  const mannequinModel = await stage.loadMannequinModel();
  return { createCameraStage: stage.createCameraStage, paletteFrom: stage.paletteFrom, mannequinModel };
}
