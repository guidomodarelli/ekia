/**
 * Whether this browser can draw the camera viewer's 3D (WebGL 2 or 1, both in Chromium and WebKit). A browser without
 * it (WebGL turned off, an old one) and jsdom answer no: the viewer then shows how to record each shot without the
 * simulation, never a blank screen.
 */

/**
 * Tries a WebGL context on a canvas that is thrown away (and gives the context back right away).
 *
 * @returns whether WebGL works here.
 */
export function hasWebGL(): boolean {
  if (typeof WebGLRenderingContext === "undefined") return false;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}
