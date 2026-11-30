/**
 * Whether this browser can draw the camera viewer's 3D. Three.js (0.163 on) draws only with WebGL 2, which Chromium
 * and WebKit (Safari 15 on) have. A browser without it (WebGL turned off, an old one) and jsdom answer no: the viewer
 * then shows how to record each shot without the simulation, never a blank screen.
 */

/**
 * Tries a WebGL 2 context on a canvas that is thrown away (and gives the context back right away).
 *
 * @returns whether WebGL 2 works here.
 */
export function hasWebGL(): boolean {
  if (typeof WebGL2RenderingContext === "undefined") return false;
  const context = document.createElement("canvas").getContext("webgl2");
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}
