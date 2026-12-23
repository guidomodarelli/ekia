"""Animate measured editorial layers on one shared HyperFrames timeline."""
from base64 import b64encode
from html import escape
from io import BytesIO
from math import ceil, floor
from pathlib import Path

from PIL import Image

import ff
import hyperframes


def _caption(word, cfg, sprite):
    """Fit the same word inside the approved ink bounds, including its outline."""
    text = escape(word.replace("*", "").strip(".,;:"))
    width, height = sprite.size
    size = sprite.info["font_size"]
    baseline = sprite.info["text_baseline"]
    stroke = round(size / 14)
    return (
        f'<svg width="{width}" height="{height}" viewBox="0 0 {width} {height}">'
        f'<text x="{stroke}" y="{baseline}" '
        f'fill="white" stroke="black" stroke-width="{stroke * 2}" paint-order="stroke" '
        f'font-family="EkiaMedium" font-size="{size}" '
        f'letter-spacing="{float(cfg["sub_tracking"]) / 1000}em" '
        f'textLength="{width - stroke * 2}" lengthAdjust="spacingAndGlyphs">{text}</text></svg>'
    )


def _image(sprite):
    """Keep the precise boxed lettering and artwork exported by Pillow."""
    encoded = BytesIO()
    sprite.save(encoded, format="PNG")
    return '<img src="data:image/png;base64,' + b64encode(encoded.getvalue()).decode() + '">'


def poses(report, words, cfg, layers, enter, leave):
    """What each layer looks like in every frame it is visible: one {frame: RGBA image of its box} per layer.

    Between the entrance and the exit nothing moves, so all those frames share one image."""
    fps, cells, targets = report["fps"], [], []
    for number, (event, sprite, box) in enumerate(layers):
        caption = event["layer"] == "text"
        content = (_caption(words[event["word_index"]]["word"], cfg, sprite)
                   if caption and not cfg["sub_boxed"] else _image(sprite))
        duration = event["end"] - event["start"]
        cue = {"duration": duration, "caption": caption,
               "enter": min(enter, duration / 3), "leave": min(leave, duration / 3),
               "scale": 1 - (.65 if event["layer"] == "graphic" else .22) * event["strength"]}
        cue = {name: round(value, 6) if isinstance(value, float) else value for name, value in cue.items()}
        for index in range(floor(event["start"] * fps), ceil(report["duration"] * fps)):
            if index / fps >= event["end"]:
                break
            if index / fps >= event["start"]:
                time = round(index / fps - event["start"], 6)
                resting = cue["enter"] <= time <= cue["duration"] - cue["leave"]
                cells.append(hyperframes.Cell(box["width"], box["height"], f'<div class="ekia">{content}</div>',
                                              {**cue, "time": cue["enter"] if resting else time}))
                targets.append((number, index))
    if not cells:
        return []
    font = b64encode(Path(ff.font("Poppins-Medium")).read_bytes()).decode()
    css = ("@font-face{font-family:EkiaMedium;src:url(data:font/ttf;base64," + font + ")}"
           ".ekia{position:absolute;inset:0;overflow:hidden}.ekia>*{display:block}")
    pose = """
        const layer = node.querySelector('.ekia');
        const edge = {scale: state.scale, opacity: state.caption ? 1 : 0};
        gsap.set(layer, edge);  // a paused timeline does not draw its own first instant
        gsap.timeline({paused: true})
          .to(layer, {opacity: 1, scale: 1, duration: state.enter, ease: 'power2.out'}, 0)
          .to(layer, {...edge, duration: state.leave, ease: 'power2.in'}, state.duration - state.leave)
          .time(state.time);
    """
    images, frames = {}, [{} for _ in range(number + 1)]
    for (layer, index), png in zip(targets, hyperframes.render_cells(cells, css=css, pose=pose), strict=True):
        if png not in images:
            images[png] = Image.open(BytesIO(png)).convert("RGBA")
        frames[layer][index] = images[png]
    return frames
