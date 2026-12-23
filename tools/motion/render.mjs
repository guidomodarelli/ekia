/**
 * Draws a movie frame by frame in Chromium and hands the raw pixels to ffmpeg: `node render.mjs job.json`.
 *
 * The page reads each frame from the GPU and posts it to a local server, so no screenshot is ever encoded. The GPU
 * draws one frame while the previous one travels, and ffmpeg encodes meanwhile. Progress goes to stdout, one JSON per line.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { once } from "node:events";
import path from "node:path";

const LOCALHOST = "127.0.0.1";
const GPU_ARGUMENTS = { linux: ["--use-angle=gl-egl"], darwin: ["--use-angle=metal"], win32: ["--use-angle=d3d11"] };
const SOFTWARE_ARGUMENTS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const CONTENT_TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".ttf": "font/ttf", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml" };
const FFMPEG_LOG_LIMIT = 4000;

const job = JSON.parse(await readFile(process.argv[2], "utf8"));
const report = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);

/** Receives the frames in order and splits them among the ffmpeg runs: one for a video, one per still. */
function createEncoder(batches) {
  const waiting = [...batches];
  let running, missing = 0, received = 0;
  const start = () => {
    const batch = waiting.shift();
    const program = spawn(job.ffmpeg, batch.arguments, { stdio: ["pipe", "ignore", "pipe"] });
    let log = "";
    program.stderr.on("data", (chunk) => { log = (log + chunk).slice(-FFMPEG_LOG_LIMIT); });
    program.stdin.on("error", () => {}); // a broken pipe is reported by the exit code, with ffmpeg's own message
    const closed = new Promise((resolve, reject) => {
      program.on("error", reject);
      program.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg terminó con código ${code}: ${log.trim()}`))));
    });
    closed.catch(() => {}); // awaited below; avoids an unhandled rejection while the next frame is on its way
    missing = batch.frames;
    return { program, closed };
  };
  return {
    async write(index, pixels) {
      if (index !== received) throw new Error(`llegó el cuadro ${index} y se esperaba el ${received}`);
      running ??= start();
      const { program, closed } = running;
      if (!program.stdin.write(pixels)) await Promise.race([once(program.stdin, "drain"), closed]);
      received++; missing--;
      if (missing === 0) { program.stdin.end(); await closed; running = undefined; }
      report({ event: "frame", done: received });
    },
    // SIGKILL: ffmpeg only obeys a softer signal after its next frame, which will never come, and node would wait for it forever.
    stop: () => running?.program.kill("SIGKILL"),
  };
}

/** Serves the page's folder and takes its frames, only under a secret path. */
async function serve(encoder) {
  const prefix = `/${randomBytes(16).toString("hex")}/`;
  const server = createServer(async (request, response) => {
    const finish = (status, body = "", type = "text/plain; charset=utf-8") => response.writeHead(status, { "content-type": type }).end(body);
    try {
      const { pathname } = new URL(request.url, `http://${LOCALHOST}`);
      if (!pathname.startsWith(prefix)) return finish(404);
      const name = decodeURIComponent(pathname.slice(prefix.length));
      if (request.method === "POST") {
        const chunks = [];
        for await (const chunk of request) chunks.push(chunk);
        const pixels = Buffer.concat(chunks);
        if (pixels.length !== job.frameBytes) throw new Error(`el cuadro ${name} trajo ${pixels.length} bytes de ${job.frameBytes}`);
        await encoder.write(Number(name), pixels);
        return finish(204);
      }
      const file = path.resolve(job.page, name);
      if (path.dirname(file) !== path.resolve(job.page)) return finish(404);
      return finish(200, await readFile(file), CONTENT_TYPES[path.extname(file)] ?? "application/octet-stream");
    } catch (error) {
      return finish(error.code === "ENOENT" ? 404 : 500, error.message);
    }
  });
  server.listen(0, LOCALHOST);
  await once(server, "listening");
  return { server, url: `http://${LOCALHOST}:${server.address().port}${prefix}index.html` };
}

/** Opens Chromium on the graphics card; without a usable one, it draws in software (same image, much slower). */
async function openPage(chromium) {
  for (const angle of [GPU_ARGUMENTS[process.platform] ?? [], SOFTWARE_ARGUMENTS]) {
    const browser = await chromium.launch({ args: [...angle, "--ignore-gpu-blocklist", "--enable-gpu"] });
    const page = await browser.newPage();
    if (await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2")))) return { browser, page };
    await browser.close();
  }
  throw new Error("Chromium no pudo abrir WebGL 2 con la placa de video ni por software");
}

/** Runs inside the page. Two frames travel at once: more would only fill memory. */
async function drawFrames({ times, samples }) {
  const canvas = document.getElementById("movie");
  const lost = new Promise((_, reject) => canvas.addEventListener("webglcontextlost", () => reject(new Error("la placa de video cortó el dibujo (contexto WebGL perdido)"))));
  const movie = await window.mountMovie(canvas, samples);
  window.reportGpu(movie.gpu);
  const send = async (index, read, previous) => {
    const pixels = await read();
    await previous;
    const response = await fetch(String(index), { method: "POST", body: new Blob([pixels]) });
    if (!response.ok) throw new Error(await response.text());
  };
  const draw = async () => {
    let previous = Promise.resolve(), last = previous;
    for (const [index, time] of times.entries()) {
      const sent = send(index, movie.capture(time), last);
      sent.catch(() => {}); // awaited in the next turn
      await previous;
      previous = last = sent;
    }
    await last;
  };
  await Promise.race([draw(), lost]);
}

const { chromium } = createRequire(job.playwrightFrom)("playwright-core");
const encoder = createEncoder(job.batches);
const { server, url } = await serve(encoder);
let browser;
try {
  const opened = await openPage(chromium);
  browser = opened.browser;
  const { page } = opened;
  const broken = new Promise((_, reject) => {
    page.on("pageerror", (error) => reject(error));
    page.on("crash", () => reject(new Error("Chromium se cerró mientras dibujaba")));
  });
  broken.catch(() => {});
  await page.exposeFunction("reportGpu", (gpu) => report({ event: "gpu", gpu, software: /swiftshader|llvmpipe|software/i.test(gpu) }));
  await page.goto(url);
  await Promise.race([page.evaluate(drawFrames, { times: job.times, samples: job.samples }), broken]);
} catch (error) {
  encoder.stop();
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.close();
  server.closeAllConnections();
}
