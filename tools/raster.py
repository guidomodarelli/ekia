"""Fast full-frame operations shared by the reel engines.

FFmpeg defines the look: a color table is its own output for every possible YUV value, so grading a frame costs one
lookup per pixel however many filters the look has. OpenCV applies the camera. Pillow keeps drawing the text and the
graphics, directly on the frame that goes to the encoder.
"""
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import subprocess

import cv2
import numpy as np
from PIL import Image

import ff
import render_cache

TABLE_VERSION = 1
TABLE_SIDE = 4096   # 4096 × 4096 = every (U, V, Y) combination of 8 bits
OPAQUE_BLACK = (0, 0, 0, 255)

# The engines already spread the frames among processes: more threads here would only compete with them.
cv2.setNumThreads(1)


def _build_table(filters):
    level = np.arange(256, dtype=np.uint8)
    planes = np.empty((3, 256, 256, 256), np.uint8)   # Y, U, V at each [U, V, Y]
    planes[0], planes[1], planes[2] = level, level[:, None, None], level[:, None]
    chain = ",".join(filter(None, ["setparams=colorspace=bt709:range=tv", filters, "format=rgb24", "format=rgb0"]))
    pixels = subprocess.run(
        [ff.ffmpeg(), "-v", "error", "-f", "rawvideo", "-pix_fmt", "yuv444p", "-s", f"{TABLE_SIDE}x{TABLE_SIDE}",
         "-i", "-", "-vf", chain, "-f", "rawvideo", "-"], input=planes.tobytes(), capture_output=True, check=True).stdout
    table = np.frombuffer(pixels, np.uint32).copy()
    table.view(np.uint8)[3::4] = 255
    return table


@lru_cache(maxsize=4)
def color_table(filters=""):
    """The RGBA pixel for each BT.709 (U << 16 | V << 8 | Y) after these per-pixel FFmpeg filters.

    64 MB on disk, mapped read-only: every process shares the same memory. Filters that depend on the position in the
    frame (a vignette, a blur) do not fit in a table."""
    entry = render_cache.path("color", render_cache.key(TABLE_VERSION, filters), ".npy")
    if not render_cache.touch(entry):
        table = _build_table(filters)

        def write(temporary):
            with temporary.open("wb") as stream:
                np.save(stream, table)
        render_cache.publish(entry, write)
    return np.load(entry, mmap_mode="r")


def start_color_table(filters=""):
    """Build the table in the background, if it is missing, and return the function that waits for it.

    An engine calls it before mixing the sound and capturing the graphics, and waits before opening its processes:
    otherwise each one would build the same table."""
    builder = ThreadPoolExecutor(1)
    table = builder.submit(color_table, filters)
    builder.shutdown(wait=False)
    return table.result


@lru_cache(maxsize=4)
def vignette(size, angle):
    """The gain of FFmpeg's vignette filter for each pixel, ready for to_rgba."""
    width, height = size
    columns = np.arange(width) - width // 2
    rows = np.arange(height)[:, None] - height // 2
    distance = np.hypot(columns, rows) / np.hypot(width / 2, height / 2)
    gain = np.where(distance > 1, 0, np.cos(angle * distance) ** 4)
    shade = np.repeat(np.rint(gain * 255).astype(np.uint8)[..., None], 4, 2)
    shade[..., 3] = 255
    return shade


def lookup(luma, u, v, table):
    """The RGBA array of three planes of the same size."""
    # Four bytes in this order are the little-endian index of the table.
    index = cv2.merge([luma, v, u, np.zeros_like(u)]).view(np.int32)[..., 0]
    return np.take(table, index, mode="wrap").view(np.uint8).reshape(*luma.shape, 4)


def to_rgba(planar, size, table, shade=None):
    """A yuv420p frame as a graded RGBA array."""
    width, height = size
    luma = width * height
    u, v = (cv2.resize(planar[start:start + luma // 4].reshape(height // 2, width // 2), size,
                       interpolation=cv2.INTER_NEAREST) for start in (luma, luma * 5 // 4))
    rgba = lookup(planar[:luma].reshape(height, width), u, v, table)
    return rgba if shade is None else cv2.multiply(rgba, shade, scale=1 / 255)


def affine(pixels, coefficients, size=None, border=OPAQUE_BLACK, sampling=cv2.INTER_LINEAR):
    """Pillow's AFFINE transform: coefficients map each output pixel to its source. Outside of it there is border, or the
    nearest pixel of the edge if it is None."""
    a, b, c, d, e, f = coefficients
    matrix = np.float64([[a, b, c + (a + b - 1) / 2], [d, e, f + (d + e - 1) / 2]])   # OpenCV counts from pixel centers
    height, width = pixels.shape[:2]
    return cv2.warpAffine(pixels, matrix, size or (width, height), flags=sampling | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE if border is None else cv2.BORDER_CONSTANT,
                          borderValue=border or 0)


def enlarge(rgba, coefficients):
    """affine for a camera that moves closer, as sharp as bicubic and in half its time.

    The eye sees detail in the brightness: only that plane is bicubic. The color is bilinear and takes the difference."""
    brightness = cv2.cvtColor(rgba, cv2.COLOR_RGBA2GRAY)
    soft, sharp = (affine(brightness, coefficients, border=None, sampling=sampling)
                   for sampling in (cv2.INTER_LINEAR, cv2.INTER_CUBIC))
    lighter, darker = cv2.subtract(sharp, soft), cv2.subtract(soft, sharp)
    unchanged = np.zeros_like(soft)
    enlarged = cv2.add(affine(rgba, coefficients, border=None), cv2.merge([lighter, lighter, lighter, unchanged]))
    return cv2.subtract(enlarged, cv2.merge([darker, darker, darker, unchanged]))


def canvas(rgba):
    """A Pillow image that draws on this RGBA array, without copying it either way."""
    pixels = np.require(rgba, np.uint8, ["C", "W"])
    height, width = pixels.shape[:2]
    image = Image.frombuffer("RGBA", (width, height), pixels, "raw", "RGBA", 0, 1)
    image.readonly = 0   # frombuffer copies on the first change otherwise
    image.shared_pixels = pixels
    return image


def pixels(image):
    """The array of a Pillow image: the shared one if it comes from canvas, a copy otherwise."""
    shared = getattr(image, "shared_pixels", None)
    return np.asarray(image) if shared is None else shared
