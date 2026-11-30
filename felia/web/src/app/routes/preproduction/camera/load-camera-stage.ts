/**
 * Loads the camera viewer's 3D (`camera-stage.ts`, with Three.js) only when the viewer opens: Vite makes it a chunk of
 * its own, so the page of Guiones does not download Three.js until then. It lives outside the component because the
 * native React Compiler does not compile an `import()` inside one.
 *
 * @returns the 3D module.
 */
export const loadCameraStage = () => import("./camera-stage.ts");
