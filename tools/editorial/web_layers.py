"""Animate measured editorial layers on one shared HyperFrames timeline."""
from base64 import b64encode
from html import escape
from io import BytesIO
import json
from math import ceil
from pathlib import Path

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


def render(folder, report, words, cfg, layers, enter, leave):
    markup, cues = [], []
    for event, sprite, box in layers:
        x, y, width, height = (box[key] for key in ("x", "y", "width", "height"))
        caption = event["layer"] == "text"
        content = (_caption(words[event["word_index"]]["word"], cfg, sprite)
                   if caption and not cfg["sub_boxed"] else _image(sprite))
        markup.append(f'<div class="ekia" style="left:{x}px;top:{y}px;width:{width}px;height:{height}px">'
                      f'{content}</div>')
        duration = event["end"] - event["start"]
        cues.append({"start": event["start"], "end": event["end"], "caption": caption,
                     "enter": min(enter, duration / 3), "leave": min(leave, duration / 3),
                     "scale": 1 - (.65 if event["layer"] == "graphic" else .22) * event["strength"]})
    font = b64encode(Path(ff.font("Poppins-Medium")).read_bytes()).decode()
    css = ("@font-face{font-family:EkiaMedium;src:url(data:font/ttf;base64," + font + ")}"
           ".ekia{position:absolute;visibility:hidden;overflow:hidden}.ekia>*{display:block}")
    script = "const cues=" + json.dumps(cues, allow_nan=False) + ";" + """
    root.querySelectorAll('.ekia').forEach((layer, index) => {
        const cue = cues[index];
        const edge = {scale: cue.scale, opacity: cue.caption ? 1 : 0};
        timeline.set(layer, {...edge, visibility:'visible'}, cue.start)
          .to(layer, {opacity:1, scale:1, duration:cue.enter, ease:'power2.out'}, cue.start)
          .to(layer, {...edge, duration:cue.leave, ease:'power2.in'}, cue.end-cue.leave)
          .set(layer, {visibility:'hidden'}, cue.end);
    });
    """
    return hyperframes.render_frames(folder, width=report["width"], height=report["height"], fps=report["fps"],
                                     frames=ceil(report["duration"] * report["fps"]),
                                     markup="".join(markup), css=css, script=script)
