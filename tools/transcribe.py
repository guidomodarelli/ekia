"""Transcribe un video o audio con Parakeet TDT v3 (sherpa-onnx), en tu compu y sin internet.

Uso: python transcribe.py archivo.mp4 [archivo2.mov ...] [--output CARPETA]
Genera archivo.txt (texto) y archivo.words.json (tiempos por palabra). Por defecto los deja al lado del
video; con --output los guarda en otra carpeta (así la carpeta de crudos queda limpia).
El video original no se toca.

Por qué Parakeet y no Whisper: da español preciso, con puntuación y con el tiempo de cada palabra
(resolución de 80 ms). Whisper no da tiempos por palabra confiables.
"""
import json, os, re, subprocess, sys, time
import numpy as np
import sherpa_onnx

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ff

SR = 16000
MAX_SEG = 12.0   # processed in voice chunks of up to 12 s, cut at silences
GLOSSARY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "glossary.txt")


def load_glossary():
    rules = []
    if not os.path.exists(GLOSSARY_FILE):
        return rules
    for line in open(GLOSSARY_FILE, encoding="utf-8"):
        line = line.strip()
        if not line or line.startswith("#") or "=>" not in line:
            continue
        wrong, right = line.split("=>", 1)
        for w in wrong.split("|"):
            w = w.strip()
            if w:
                rules.append((re.compile(r"(?<!\w)" + re.escape(w) + r"(?!\w)", re.I), right.strip()))
    return rules


def load_audio(path):
    raw = subprocess.run([ff.ffmpeg(), "-v", "quiet", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def segments(audio):
    """Splits at silences into chunks of up to MAX_SEG seconds."""
    hop = int(0.02 * SR)
    rms = np.sqrt(np.convolve(audio ** 2, np.ones(hop) / hop, mode="same")[::hop] + 1e-12)
    thr = max(np.percentile(rms, 20) * 2, 1e-3)
    silent = rms < thr
    segs, start, n = [], 0, len(audio)
    while start < n:
        end = min(start + int(MAX_SEG * SR), n)
        if end < n:   # look for the silence closest to the end of the chunk
            lo, hi = (start + int(3 * SR)) // hop, end // hop
            idx = np.where(silent[lo:hi])[0]
            if len(idx):
                end = (lo + idx[-1]) * hop
        segs.append((start, end))
        start = end
    return segs


def apply_glossary(words, rules):
    """Also replaces multi-word phrases ("uno a uno"), merging them into a single entry."""
    for rx, right in rules:
        n = len(rx.pattern.split(r"\ ")) if r"\ " in rx.pattern else 1
        i = 0
        while i < len(words):
            chunk = " ".join(w["word"] for w in words[i:i + n])
            core = chunk.rstrip(".,;:!?¿¡")
            if rx.fullmatch(core):
                words[i]["word"] = right + chunk[len(core):]
                del words[i + 1:i + n]
            elif n == 1:
                words[i]["word"] = rx.sub(right, words[i]["word"])
            i += 1
    return words


def main(paths, output_dir=None):
    if not os.path.exists(os.path.join(ff.MODEL_DIR, "tokens.txt")):
        sys.exit(f"Falta el modelo de transcripción en {ff.MODEL_DIR}. Pedile a Claude que corra el instalador del kit.")
    rec = sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=f"{ff.MODEL_DIR}/encoder.int8.onnx", decoder=f"{ff.MODEL_DIR}/decoder.int8.onnx",
        joiner=f"{ff.MODEL_DIR}/joiner.int8.onnx", tokens=f"{ff.MODEL_DIR}/tokens.txt",
        model_type="nemo_transducer", num_threads=max(2, min(8, os.cpu_count() or 4)))
    rules = load_glossary()
    for path in paths:
        t0 = time.time()
        audio = load_audio(path)
        words = []
        for s, e in segments(audio):
            st = rec.create_stream()
            st.accept_waveform(SR, audio[s:e])
            rec.decode_stream(st)
            r = st.result
            for tok, ts in zip(r.tokens, r.timestamps):
                t = s / SR + ts
                if tok[:1] in ("▁", " ") or not words:
                    words.append({"word": tok.lstrip("▁ "), "start": round(t, 2)})
                else:
                    words[-1]["word"] += tok
        words = apply_glossary([w for w in words if w["word"]], rules)
        for i, w in enumerate(words):   # each word lasts until the next one starts (at most 0.30 s if there is a pause)
            nxt = words[i + 1]["start"] if i + 1 < len(words) else w["start"] + 0.3
            w["end"] = round(min(nxt, w["start"] + 0.30) if nxt - w["start"] > 0.6 else nxt, 2)
        base = os.path.splitext(os.path.basename(path))[0]
        folder = output_dir or os.path.dirname(os.path.abspath(path))
        os.makedirs(folder, exist_ok=True)
        text = " ".join(w["word"] for w in words)
        open(os.path.join(folder, base + ".txt"), "w", encoding="utf-8").write(text + "\n")
        json.dump(words, open(os.path.join(folder, base + ".words.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        print(f"✔ {os.path.basename(path)}  ({len(audio) / SR:.0f} s de audio en {time.time() - t0:.1f} s) → {folder}\n{text}\n")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(prog="transcribe.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("paths", nargs="+", metavar="ARCHIVO", help="video o audio a transcribir")
    parser.add_argument("--output", default=None, metavar="CARPETA", help="dónde dejar el .txt y el .words.json (por defecto, al lado del video)")
    options = parser.parse_args()
    main(options.paths, options.output)
