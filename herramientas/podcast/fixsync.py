"""Mide el desfase de cada clip de A2 (invitados) contra A1 (cámara general) en una secuencia de un .prproj
y escribe una COPIA del proyecto con los in-points de audio de A2 corregidos (precisión sub-cuadro).
Uso: python3 fixsync.py <proyecto.prproj> "<secuencia>" <salida.prproj> [--dry]"""
import sys, re, json, gzip, subprocess, collections, numpy as np, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
F = __import__('imageio_ffmpeg').get_ffmpeg_exe(); TPS = 254016000000; SR = 16000
SRC, SEQ, OUT = sys.argv[1], sys.argv[2], sys.argv[3]; DRY = '--dry' in sys.argv
raw = gzip.open(SRC).read().decode('utf-8'); root = ET.fromstring(raw)
byid = {e.attrib['ObjectID']: e for e in root if 'ObjectID' in e.attrib}; byuid = {e.attrib['ObjectUID']: e for e in root if 'ObjectUID' in e.attrib}
ref = lambda e: None if e is None else byid.get(e.attrib['ObjectRef']) if 'ObjectRef' in e.attrib else byuid.get(e.attrib['ObjectURef']) if 'ObjectURef' in e.attrib else e
seq = [e for e in root if e.tag == 'Sequence' and e.findtext('Name') == SEQ][-1]
def items(kind, idx):
    for tg in seq.find('TrackGroups'):
        for tr in ref(tg.find('Second')).iter('Track'):
            t = ref(tr)
            if t.tag != kind or t.findtext('ClipTrack/Track/Index') != str(idx): continue
            out = []
            for it in t.find('ClipTrack/ClipItems/TrackItems'):
                ti = ref(it); cti = ti.find('ClipTrackItem'); tv = cti.find('TrackItem')
                sub = ref(cti.find('SubClip')); cid = sub.find('Clip').attrib.get('ObjectRef'); clip = ref(sub.find('Clip')); cl = clip.find('Clip')
                src = ref(cl.find('Source')); ms = src.find('.//MediaSource'); med = ref(ms.find('Media')) if ms is not None else None
                out.append(dict(start=int(tv.findtext('Start') or 0) / TPS, end=int(tv.findtext('End')) / TPS, inp=int(cl.findtext('InPoint') or 0) / TPS,
                                path=med.findtext('FilePath') if med is not None else None, cid=cid, name=sub.findtext('Name'),
                                rate=float(cl.findtext('PlaybackSpeed') or 1)))
            return out
    return []
A1, A2 = items('AudioClipTrack', 0), items('AudioClipTrack', 1)
def load(path, t, d):
    r = subprocess.run([F, '-v', 'error', '-ss', f'{max(0, t):.4f}', '-t', f'{d:.4f}', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(r, np.float32)
def env(x, h=16):
    n = len(x) // h; e = np.sqrt((x[:n * h].reshape(n, h) ** 2).mean(1) + 1e-10); e = np.convolve(e, np.ones(8) / 8, 'same'); e = np.log(e); return e - e.mean()
def lag(a, b, m=400):   # ms; >0 = b (A2) llega tarde respecto de a (A1)
    ea, eb = env(a), env(b); n = min(len(ea), len(eb)); best = (-2, 0)
    for k in range(-m, m + 1):
        x = ea[max(0, -k):n - max(0, k)]; y = eb[max(0, k):n + min(0, k)]
        if len(x) < 2000: continue
        c = float(np.corrcoef(x, y)[0, 1]); best = max(best, (c, k))
    return best[1], best[0]
def measure(b):
    if not b['path'] or b['rate'] != 1: return None
    # tramo común con A1 (hasta 30 s)
    for a in A1:
        s, e = max(a['start'], b['start']), min(a['end'], b['end'])
        if e - s < 1.5 or not a['path']: continue
        mid = (s + e) / 2; d = min(30, e - s); s0 = mid - d / 2
        xa = load(a['path'], a['inp'] + (s0 - a['start']), d); xb = load(b['path'], b['inp'] + (s0 - b['start']), d)
        if len(xa) < SR or len(xb) < SR: continue
        k, c = lag(xa, xb); return dict(start=b['start'], cid=b['cid'], lag_ms=k, corr=c, dur=d)
    return None
with ThreadPoolExecutor(8) as ex: res = [r for r in ex.map(measure, A2) if r]
json.dump(res, open(OUT + '.medicion.json', 'w'), indent=0)
good = [r for r in res if r['corr'] >= 0.6]
print('A2 clips', len(A2), 'medidos', len(res), 'confiables', len(good))
lags = np.array([r['lag_ms'] for r in good]); print('desfase ms: mediana %.0f  min %d  max %d' % (np.median(lags), lags.min(), lags.max()))
for r in sorted(res, key=lambda r: r['start'])[::max(1, len(res) // 25)]: print('  %7.1f s  %4d ms  corr %.2f' % (r['start'], r['lag_ms'], r['corr']))
if DRY: sys.exit()
# corregir: los poco confiables toman la mediana de sus vecinos confiables
gs = sorted(good, key=lambda r: r['start'])
def fix_for(r):
    if r['corr'] >= 0.6: return r['lag_ms']
    near = sorted(gs, key=lambda g: abs(g['start'] - r['start']))[:5]; return float(np.median([g['lag_ms'] for g in near]))
uses = collections.Counter(m.group(1) for m in re.finditer(r'<Clip ObjectRef="(\d+)"', raw))
shifts = {}
for r in res:
    if r['cid'] in shifts: continue
    shifts[r['cid']] = fix_for(r)
shared = [c for c in shifts if uses[c] > 1]; print('clips compartidos', len(shared))
out = raw; n = 0
for cid, ms in shifts.items():
    if abs(ms) < 1: continue
    dt = round(ms / 1000 * TPS)   # A2 llega tarde -> adelantar su in-point
    m = re.search(r'<(\w+) ObjectID="%s"[^>]*>' % cid, out); a = m.start(); b = out.index('</%s>' % m.group(1), a)
    blk = out[a:b]
    nb = re.sub(r'(<InPoint>)(-?\d+)(</InPoint>)', lambda q: q.group(1) + str(int(q.group(2)) + dt) + q.group(3), blk, count=1)
    nb = re.sub(r'(<OutPoint>)(-?\d+)(</OutPoint>)', lambda q: q.group(1) + str(int(q.group(2)) + dt) + q.group(3), nb, count=1)
    if nb != blk: out = out[:a] + nb + out[b:]; n += 1
gzip.open(OUT, 'wb').write(out.encode('utf-8')); print('corregidos', n, '->', OUT)
