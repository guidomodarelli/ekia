"""Lee cualquier proyecto .prproj de Premiere (solo lectura). Uso: PRPROJ=/ruta/proyecto.prproj python3 dump.py "<secuencia>" 0 <desde_s> <hasta_s>"""
import xml.etree.ElementTree as ET, gzip, os
root=ET.fromstring(gzip.open(os.environ['PRPROJ']).read())
byid={e.attrib['ObjectID']:e for e in root if 'ObjectID' in e.attrib}; byuid={e.attrib['ObjectUID']:e for e in root if 'ObjectUID' in e.attrib}
def ref(e):
    if e is None: return None
    if 'ObjectRef' in e.attrib: return byid.get(e.attrib['ObjectRef'])
    if 'ObjectURef' in e.attrib: return byuid.get(e.attrib['ObjectURef'])
    return e
TPS=254016000000
def tracks(name, idx=-1):
    seq=[e for e in root if e.tag=='Sequence' and e.findtext('Name')==name][idx]
    out=[]
    for tg in seq.find('TrackGroups'):
        g=ref(tg.find('Second'))
        for tr in g.iter('Track'):
            t=ref(tr); ti=t.find('ClipTrack/ClipItems/TrackItems')
            out.append((t.tag, t.findtext('.//ClipTrack/Track/Index'), [ref(i) for i in ti] if ti is not None else []))
    return out
def item_info(it):
    tiv=it.find('ClipTrackItem/TrackItem'); st=int(tiv.findtext('Start') or 0)/TPS; en=int(tiv.findtext('End'))/TPS
    sub=ref(it.find('ClipTrackItem/SubClip')); name=sub.findtext('Name') if sub is not None else '?'
    return st,en,name
def params(it):
    """devuelve {efecto:{param:valor}} siguiendo Components"""
    res={}
    co=it.find('.//ComponentOwner/Components')
    chain=ref(co) if co is not None else None
    if chain is None: return res
    for c in chain.iter('Component'):
        comp=ref(c)
        if comp is None: continue
        dn=comp.findtext('.//DisplayName') or comp.findtext('.//MatchName') or comp.tag
        d={}
        for p in comp.iter('Param'):
            pe=ref(p)
            if pe is None: continue
            nm=pe.findtext('Name'); v=pe.findtext('CurrentValue') or pe.findtext('StartKeyframeValue')
            kf=pe.findtext('Keyframes')
            if nm: d[nm]=(v, (kf[:120] if kf else None))
        res[dn]=d
    return res
