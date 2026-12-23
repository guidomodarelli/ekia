"""Measure local H.264 encoders against the actual shot and publish one complete export."""
from dataclasses import asdict, dataclass
import json
import logging
import os
from pathlib import Path
import platform
import re
import subprocess
from tempfile import TemporaryDirectory
from time import perf_counter

import render_cache

LOGGER = logging.getLogger(__name__)
MODE = "EKIA_VIDEO_ENCODER"
# Comparing costs about 1.5 s with 4 threads, and a card saves some 90 ms per second of video over the fast CPU preset.
MIN_SECONDS = 20
SAMPLE_FRAMES = 40
PROBE_TIMEOUT = 15
MAX_SIZE_RATIO = 1.15
MAX_SSIM_LOSS = .005
MIN_SPEED_GAIN = .15
# Protect a static opening from starving the motion graphics later in the edit.
MIN_BITS_PER_PIXEL = .08


class EncodingError(RuntimeError):
    """A failed video writer can replay the composition once with software encoding."""


@dataclass(frozen=True)
class Device:
    codec: str
    path: str = ""

    def arguments(self, bitrate, crf, video_filter):
        """Return input device flags separately from output filter and codec options."""
        if self == CPU:
            # Measured with camera footage and a finished reel: superfast with mbtree, one CRF below, stays within .002 of
            # SSIM of veryfast and within 10 % of its size, with 45 % less work.
            return [], ["-vf", video_filter, "-c:v", self.codec, "-crf", str(max(0, crf - 1)), "-preset", "superfast",
                        "-x264-params", "mbtree=1:rc-lookahead=10", "-pix_fmt", "yuv420p"]
        device = []
        options = ["-c:v", self.codec, "-b:v", str(bitrate)]
        if self.codec == "h264_vaapi":
            device = ["-vaapi_device", self.path]
            video_filter += ",format=nv12,hwupload"
            options += ["-rc_mode", "VBR", "-maxrate", str(2 * bitrate), "-bufsize", str(2 * bitrate)]
        elif self.codec == "h264_videotoolbox":
            options += ["-allow_sw", "0", "-pix_fmt", "yuv420p"]
        else:
            options += ["-pix_fmt", "nv12"]
        return device, ["-vf", video_filter, *options, "-colorspace", "bt709", "-color_primaries", "bt709",
                        "-color_trc", "bt709", "-color_range", "tv"]


CPU = Device("libx264")


@dataclass(frozen=True)
class Trial:
    device: Device
    seconds: float
    size: int
    ssim: float


def candidates(system, render_nodes):
    """Actual FFmpeg initialization, not the vendor label, decides hardware support."""
    if system == "Darwin":
        return [Device("h264_videotoolbox")]
    if system == "Windows":
        return [Device(codec) for codec in ("h264_nvenc", "h264_amf", "h264_qsv")]
    if system == "Linux":
        return [Device("h264_nvenc"), *(Device("h264_vaapi", str(node)) for node in render_nodes)]
    return []


def choose(cpu, trials, batches, overhead):
    """Require the projected savings to repay the benchmark, including quality checks."""
    eligible = [trial for trial in trials
                if trial.size <= cpu.size * MAX_SIZE_RATIO and trial.ssim >= cpu.ssim - MAX_SSIM_LOSS
                and trial.seconds <= cpu.seconds * (1 - MIN_SPEED_GAIN)
                and (cpu.seconds - trial.seconds) * batches > overhead]
    return min(eligible, key=lambda trial: trial.seconds, default=cpu).device


def _run(ffmpeg, arguments):
    return subprocess.run([ffmpeg, "-nostdin", "-v", "error", *arguments], check=True, capture_output=True,
                          timeout=PROBE_TIMEOUT).stdout


def _measure(ffmpeg, raw, folder, device, crf, bitrate):
    target = folder / "trial.mp4"
    inputs, options = device.arguments(bitrate, crf, "format=yuv420p")
    start = perf_counter()
    _run(ffmpeg, ["-y", *inputs, *raw, *options, "-an", target])
    elapsed = perf_counter() - start
    scores = _run(ffmpeg, ["-i", target, *raw, "-filter_complex", "[0:v][1:v]ssim=stats_file=-:shortest=1",
                           "-f", "null", "-"])
    values = [float(value) for value in re.findall(rb"All:([0-9.]+)", scores)]
    if len(values) != SAMPLE_FRAMES:
        raise EncodingError(f"{device.codec} entregó {len(values)} cuadros medibles de {SAMPLE_FRAMES}.")
    return Trial(device, elapsed, target.stat().st_size, sum(values) / len(values))


PROBE_ERRORS = (OSError, EncodingError, subprocess.SubprocessError)


def prepare_sample(ffmpeg, source, start, decode_filter, video_filter, sample):
    """Match the caller's color conversion and crop before measuring compression."""
    filters = f"{decode_filter},format=rgb24,{video_filter},format=yuv420p"
    _run(ffmpeg, ["-ss", str(start), "-i", source, "-map", "0:v:0", "-an",
                  "-vf", filters, "-frames:v", str(SAMPLE_FRAMES), "-f", "rawvideo", sample])


def _select(ffmpeg, source, size, fps, frame_count, crf, video_filter, decode_filter):
    mode = os.environ.get(MODE, "auto").lower()
    if mode not in {"auto", "cpu"}:
        raise ValueError(f"{MODE} admite auto o cpu.")
    if mode == "cpu" or crf == 0 or frame_count < MIN_SECONDS * fps:
        return CPU, 0
    started = perf_counter()
    system = platform.system()
    nodes = sorted(Path("/dev/dri").glob("renderD*")) if system == "Linux" else []
    devices = candidates(system, nodes)
    if system == "Linux" and not Path("/dev/nvidiactl").exists():
        devices = [device for device in devices if device.codec != "h264_nvenc"]
    if not devices:
        return CPU, 0
    # A driver usually changes with the system: its version is part of the question.
    question = render_cache.key(render_cache.identity(__file__), render_cache.identity(ffmpeg), render_cache.identity(source),
                                platform.platform(), devices, size, fps, frame_count, crf, video_filter, decode_filter)
    return _remembered(question, lambda: _compare(ffmpeg, source, size, fps, frame_count, crf, video_filter, decode_filter,
                                                  devices, started))


def _remembered(question, measure):
    """The answer of the first render serves the next ones. Besides the time, it keeps their segments: with another encoder,
    or another bitrate, none could be reused."""
    entry = render_cache.path("encoder", question, ".json")
    saved = render_cache.read(entry)
    if saved is None:
        device, bitrate = measure()
        saved = json.dumps({"device": asdict(device), "bitrate": bitrate}).encode()
        render_cache.publish(entry, lambda temporary: temporary.write_bytes(saved))
    answer = json.loads(saved)
    return Device(**answer["device"]), answer["bitrate"]


def _compare(ffmpeg, source, size, fps, frame_count, crf, video_filter, decode_filter, devices, started):
    width, height = size
    with TemporaryDirectory(prefix="encoder-") as directory:
        folder = Path(directory)
        sample = folder / "sample.yuv"
        # Decode the same short interval once. Neither audio nor paths enter the trial outputs.
        prepare_sample(ffmpeg, source, frame_count / fps / 3, decode_filter, video_filter, sample)
        raw = ["-f", "rawvideo", "-pix_fmt", "yuv420p", "-s", f"{width}x{height}", "-r", str(fps), "-i", sample]
        cpu = _measure(ffmpeg, raw, folder, CPU, crf, 0)
        bitrate = round(max(cpu.size * 8 * fps / SAMPLE_FRAMES, width * height * fps * MIN_BITS_PER_PIXEL))
        trials = []
        for device in devices:
            try:
                trial = _measure(ffmpeg, raw, folder, device, crf, bitrate)
            except PROBE_ERRORS as error:
                LOGGER.info("FFmpeg descartó %s al medir H.264 (%s).", device.codec, type(error).__name__)
                continue
            LOGGER.info("H.264 %s %.3f s, SSIM %.5f, %d bytes. CPU %.3f s, SSIM %.5f, %d bytes.",
                        device.codec, trial.seconds, trial.ssim, trial.size, cpu.seconds, cpu.ssim, cpu.size)
            trials.append(trial)
        return choose(cpu, trials, frame_count / SAMPLE_FRAMES, perf_counter() - started), bitrate


def publish(device, bitrate, crf, video_filter, output, render):
    """Keep incomplete results private, even when both attempts fail."""
    output = Path(output)
    with TemporaryDirectory(dir=output.parent, prefix=".encode-") as folder:
        for current in ([device, CPU] if device != CPU else [CPU]):
            destination = Path(folder) / f"{current.codec}.mp4"
            inputs, options = current.arguments(bitrate, crf, video_filter)
            try:
                render(inputs, options, str(destination))
                if not destination.is_file() or not destination.stat().st_size:
                    raise EncodingError(f"FFmpeg no generó video con {current.codec}.")
            except EncodingError:
                if current == CPU:
                    raise
                LOGGER.warning("Falló la exportación con %s. Se repetirá con CPU.", current.codec)
                continue
            os.replace(destination, output)
            return current.codec


def export(*, ffmpeg, source, size, fps, frame_count, crf, video_filter, decode_filter, output, render):
    """Select a tested local encoder. Only writer failures may replay the render callback."""
    try:
        device, bitrate = _select(ffmpeg, source, size, fps, frame_count, crf, video_filter, decode_filter)
    except PROBE_ERRORS as error:
        LOGGER.warning("No se pudo medir H.264 con FFmpeg (%s). Se usará CPU.", type(error).__name__)
        device, bitrate = CPU, 0
    return publish(device, bitrate, crf, video_filter, output, render)
