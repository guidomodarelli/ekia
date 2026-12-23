/**
 * The raw videos a person drops in a Contenido a escala project (components/new-project-dialog.tsx): which files are
 * videos and what the browser can tell of each one before it goes up (its length, size and a
 * thumbnail).
 */
import { createUploadJob, titleOfFile, type UploadJob } from "./video-upload.ts";

/** The extensions taken as video when the browser gives no type (a `.mov` from the iPhone sometimes comes without). */
const VIDEO_EXTENSION = /\.(mov|mp4|m4v|mkv|webm)$/i;
/** What the picker offers. */
export const RAW_VIDEO_ACCEPT = "video/*,.mov,.mp4,.m4v";
/** How long the browser gets to open a video before it goes up without its length and thumbnail. */
const PROBE_TIMEOUT_MS = 8000;
/** The thumbnail's longest side. */
const THUMBNAIL_SIDE = 480;

/**
 * Whether a dropped file is a video.
 *
 * @param file the file.
 * @returns `true` for a video type or a video extension.
 */
export const isVideoFile = (file: File): boolean => file.type.startsWith("video/") || VIDEO_EXTENSION.test(file.name);

/** What the browser read of a video: its seconds and pixels (0 when it could not open it) and maybe a thumbnail. */
type VideoProbe = Pick<UploadJob, "duration" | "width" | "height" | "thumbnail">;

const UNREADABLE: VideoProbe = { duration: 0, width: 0, height: 0, thumbnail: null };

/**
 * Opens a video in the browser for its length, its size and a thumbnail at a third of the way (up to 1 s). A video
 * the browser cannot open (an HEVC `.mov` on some computers) goes up anyway, with zeros and no thumbnail.
 *
 * @param file the video.
 * @returns what was read.
 */
export function probeVideo(file: File): Promise<VideoProbe> {
  return new Promise((resolve) => {
    let url = "";
    let done = false;
    const finish = (probe: VideoProbe) => {
      if (done) return;
      done = true;
      if (url) URL.revokeObjectURL(url);
      resolve(probe);
    };
    const video = document.createElement("video");
    try {
      url = URL.createObjectURL(file);
    } catch (urlError) {
      console.warn(`raw-videos:probeVideo no pudo abrir "${file.name}": sube sin miniatura`, urlError);
      finish(UNREADABLE);
      return;
    }
    video.muted = true;
    video.preload = "metadata";
    video.addEventListener("loadedmetadata", () => {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      video.addEventListener("seeked", () => {
        const read = { duration, width: video.videoWidth, height: video.videoHeight };
        const canvas = thumbnailCanvas(video);
        if (!canvas) return finish({ ...read, thumbnail: null });
        canvas.toBlob((thumbnail) => finish({ ...read, thumbnail }), "image/jpeg", 0.8);
      });
      video.currentTime = Math.min(1, duration / 3);
    });
    video.addEventListener("error", () => finish(UNREADABLE));
    setTimeout(() => finish(UNREADABLE), PROBE_TIMEOUT_MS);
    video.src = url;
  });
}

/** The frame on screen, drawn at {@link THUMBNAIL_SIDE} px on its longest side (`null` if the canvas refused it). */
function thumbnailCanvas(video: HTMLVideoElement): HTMLCanvasElement | null {
  try {
    const scale = THUMBNAIL_SIDE / Math.max(video.videoWidth, video.videoHeight, 1);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  } catch (canvasError) {
    console.warn("raw-videos:thumbnailCanvas no pudo dibujar la miniatura", canvasError);
    return null;
  }
}

/**
 * The type a video goes up with: the browser's, or by its extension when it gave none.
 *
 * @param file the video.
 * @returns the MIME type.
 */
export const videoTypeOf = (file: File): string =>
  file.type || (/\.mov$/i.test(file.name) ? "video/quicktime" : "video/mp4");

/**
 * A picked video, ready to go up: titled like its file, with what the browser could read of it.
 *
 * @param file the video.
 * @param folder the folder it goes to.
 * @returns the upload job.
 */
export async function uploadJobOfFile(file: File, folder: string | null): Promise<UploadJob> {
  return createUploadJob({
    title: titleOfFile(file.name.replace(/\.[^.]+$/, "")),
    folder,
    ...(await probeVideo(file)),
    withCamera: false,
    // the type it goes up with, also for a file the browser gave none
    video: file.type ? file : file.slice(0, file.size, videoTypeOf(file)),
    audio: null,
  });
}
