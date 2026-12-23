"""Draws a segment of the reel: the take with its inserts, the zoom and the layers of the plan. The processes of
segments.py run it."""
from contextlib import closing
from dataclasses import dataclass
from functools import partial

from PIL import Image

import raster
import segments
from .b_roll import Planes
from .camera import SAMPLE_FRAMES as LOOK_AHEAD, corner_pivot
from .visual import draw


@dataclass(frozen=True)
class SegmentJob:
    """What defines the frames of a segment. It names the segment in the cache: see tools/segments.py."""
    plans: list
    placements: list
    source: segments.Source
    frame_count: int


class _Footage:
    """The frames of a segment with their inserts, and the neighbors needed to anchor the zoom."""

    def __init__(self, job, indexes, frames):
        self.job, self.stop, self.frames = job, indexes.stop, frames
        self.planes = Planes(job.placements, job.source.fps)
        self.table = raster.color_table()
        self.ready, self.position, self.pivots = {}, indexes.start, {}

    def _image(self, index, planar, planes):
        return planes.cover(index, raster.to_rgba(planar, self.job.source.size, self.table))

    def at(self, index):
        while self.position <= index:
            self.ready[self.position] = self._image(self.position, next(self.frames), self.planes)
            self.position += 1
        return self.ready[index]

    def take(self, index):
        self.at(index)
        return self.ready.pop(index)

    def pivot(self, support, current, pixels):
        """The anchor point of the camera gesture that started at frame support."""
        if support not in self.pivots:
            window = range(support, min(support + LOOK_AHEAD, self.job.frame_count))
            if support == current and window.stop <= self.stop:
                images = [pixels, *(self.at(index) for index in window[1:])]
            else:
                images = self._neighbors(window)
            self.pivots[support] = corner_pivot([Image.fromarray(image) for image in images])
        return self.pivots[support]

    def _neighbors(self, window):
        with closing(Planes(self.job.placements, self.job.source.fps)) as planes, \
                closing(segments.read_frames(self.job.source, window.start, window.stop)) as frames:
            return [self._image(index, planar, planes) for index, planar in zip(window, frames, strict=True)]


def paint(job, indexes, frames, emit):
    """One segment, for segments.render."""
    footage = _Footage(job, indexes, frames)
    with closing(footage.planes):
        for index, plan in zip(indexes, job.plans, strict=True):
            pixels = footage.take(index)
            emit(draw(pixels, plan, partial(footage.pivot, current=index, pixels=pixels)))
