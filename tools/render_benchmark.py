"""Mide cuánto tarda un reel de prueba: la primera vez, al repetirlo y al corregir una palabra.

  python tools/render_benchmark.py              12 s de video sintético, con reel.py
  python tools/render_benchmark.py --seconds 30

Usa una toma inventada y una caché propia en una carpeta temporal: no lee ni escribe ningún proyecto. Las metas y los
resultados anteriores están en tools/render_goal.md.
"""
import argparse
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time

import ff
import render_cache

FPS = 25
CORRECTED = "corregida"
PHRASES = ("No sos desorganizado. El problema es que nadie te enseñó un sistema. Hoy te muestro tres pasos simples. "
           "Primero anotá todo lo pendiente. Después elegí tres cosas importantes. ").split()


def make_take(folder, seconds):
    """1080×1920 a 30 cuadros por segundo con grano, movimiento y sonido, y su transcripción."""
    take = Path(folder) / "take.mp4"
    subprocess.run([
        ff.ffmpeg(), "-v", "error", "-f", "lavfi", "-i", f"gradients=s=1080x1920:r=30:n=6:speed=0.01:seed=4:d={seconds}",
        "-f", "lavfi", "-i", f"testsrc2=s=540x540:r=30:d={seconds}", "-f", "lavfi", "-i",
        f"aevalsrc=0.25*sin(2*PI*180*t)*(0.55+0.45*sin(2*PI*3.1*t)):s=48000:d={seconds}",
        "-filter_complex", "[0][1]overlay=x='270+20*sin(t)':y='500+20*cos(t)',noise=alls=3:allf=t,format=yuv420p,"
                           "setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709[v]",
        "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-preset", "veryfast", "-b:v", "20M", "-g", "30",
        "-c:a", "aac", take], check=True)
    words, at = [], 0.1
    while at < seconds - 1:
        text = PHRASES[len(words) % len(PHRASES)]
        length = 0.12 + 0.035 * len(text)
        words.append({"word": text, "start": round(at, 2), "end": round(at + length, 2)})
        at += length + (0.32 if text.endswith(".") else 0.04)
    write_words(take, words)
    return take, words


def write_words(take, words):
    take.with_suffix(".words.json").write_text(json.dumps(words, ensure_ascii=False), encoding="utf-8")


def measure(render, seconds):
    """render(toma, palabras, salida) hace el reel entero. Devuelve los segundos de cada caso."""
    results = {}
    previous = os.environ.get(render_cache.VARIABLE)
    with tempfile.TemporaryDirectory(prefix="ekia-benchmark-") as folder:
        os.environ[render_cache.VARIABLE] = str(Path(folder) / "cache")
        try:
            take, words = make_take(folder, seconds)
            for case in ("la primera vez", "repetir igual", "corregir una palabra"):
                if case == "corregir una palabra":
                    words[len(words) // 2]["word"] = CORRECTED
                    write_words(take, words)
                began = time.perf_counter()
                with contextlib.redirect_stdout(io.StringIO()):
                    render(take, words, Path(folder) / "reel.mp4")
                results[case] = time.perf_counter() - began
        finally:
            if previous is None:
                del os.environ[render_cache.VARIABLE]
            else:
                os.environ[render_cache.VARIABLE] = previous
    return results


def report(engine, results, seconds):
    print(f"{engine}: {seconds} s de video ({seconds * FPS} cuadros), {os.cpu_count()} hilos")
    for case, elapsed in results.items():
        print(f"  {case:<22} {elapsed:6.1f} s   {seconds * FPS / elapsed:6.1f} cuadros por segundo")


def _render_reel(take, words, output):
    config = output.with_suffix(".json")
    config.write_text(json.dumps({
        "input": str(take), "words": str(take.with_suffix(".words.json")), "output": str(output),
        "hook": ["No sos", "*desorganizado*"]}, ensure_ascii=False), encoding="utf-8")
    result = subprocess.run([sys.executable, Path(__file__).with_name("reel.py"), config], capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(f"reel.py no pudo renderizar la toma de prueba: {result.stdout[-600:]}{result.stderr[-600:]}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--seconds", type=int, default=12)
    seconds = parser.parse_args().seconds
    report("reel.py", measure(_render_reel, seconds), seconds)


if __name__ == "__main__":
    main()
