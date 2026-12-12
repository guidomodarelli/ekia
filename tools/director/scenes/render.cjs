/** @file Streams frames from the kit's 3D scene to a silent H.264 clip for each insert. */
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { existsSync, readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { pipeline } = require("node:stream/promises");
const { chromium } = createRequire(resolve("package.json"))("playwright-core");

/**
 * Samples WebGL on the same frame grid as the editor, honoring encoder backpressure.
 * @param {import('playwright-core').Page} page - Isolated offline page.
 * @param {object} shot - Authorized state and integer duration in frames.
 * @param {number} fps - Frames per second.
 * @returns {AsyncGenerator<Buffer>} One JPEG per video frame.
 */
async function* pictures(page, shot, fps) {
  for (let index = 0; index < shot.frames; index++) {
    const encoded = await page.evaluate((sample) => window.renderAt(sample), {
      state: shot.state,
      previous: shot.previous,
      offset: shot.offset,
      index,
      frames: shot.frames,
      fps,
    });
    yield Buffer.from(encoded, "base64");
  }
}

/**
 * Encodes only the selected image stream. The cut's audio stays with the main renderer.
 * @param {import('playwright-core').Page} page - Loaded scene.
 * @param {object} shot - Frame count, state and local output.
 * @param {number} fps - Frames per second.
 * @param {string} ffmpeg - Kit executable.
 * @returns {Promise<void>} Resolves after FFmpeg has closed the MP4.
 * @throws {Error} If the encoder exits unsuccessfully.
 */
async function encode(page, shot, fps, ffmpeg) {
  const encoder = spawn(
    ffmpeg,
    [
      "-nostdin",
      "-v",
      "error",
      "-n",
      "-f",
      "image2pipe",
      "-framerate",
      String(fps),
      "-c:v",
      "mjpeg",
      "-i",
      "pipe:0",
      "-an",
      "-c:v",
      "libx264",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
      "-vf",
      // Accurate rounding preserves the neutral compositor matte when converting full-range JPEG.
      "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int," +
        "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709",
      shot.path,
    ],
    { stdio: ["pipe", "ignore", "inherit"], windowsHide: true },
  );
  try {
    const [[code]] = await Promise.all([
      once(encoder, "close"),
      pipeline(pictures(page, shot, fps), encoder.stdin),
    ]);
    if (code !== 0)
      throw new Error(
        `FFmpeg no pudo guardar el plano ${shot.index} (código ${code}).`,
      );
  } finally {
    if (encoder.exitCode === null) encoder.kill();
  }
}

/**
 * Launches an ephemeral Chromium context for the complete set of selected inserts.
 * @returns {Promise<void>} Resolves when the clips are saved and the browser has exited.
 */
async function render() {
  const job = JSON.parse(readFileSync(0, "utf8"));
  const channel = existsSync(chromium.executablePath())
    ? "chromium"
    : process.platform === "win32"
      ? "msedge"
      : "chrome";
  const browser = await chromium.launch({
    channel,
    args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
  });
  try {
    const page = await browser.newPage({ offline: true });
    await page.addScriptTag({ path: job.bundle });
    await page.evaluate((matte) => window.setBackdrop(matte), job.matte);
    for (const shot of job.shots) await encode(page, shot, job.fps, job.ffmpeg);
  } finally {
    await browser.close();
  }
}

render().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
