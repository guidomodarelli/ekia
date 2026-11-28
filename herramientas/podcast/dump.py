import os
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'lib.py'),encoding='utf-8').read())
import json, math, sys
name=sys.argv[1]; occ=int(sys.argv[2]); t0=float(sys.argv[3]); t1=float(sys.argv[4])
T=tracks(name,occ)
def db(v):
    try: return round(20*math.log10(float(v)),1)
    except: return v
for tag,idx,its in T:
    its=sorted(its,key=lambda i:item_info(i)[0])
    sel=[i for i in its if item_info(i)[1]>t0 and item_info(i)[0]<t1]
    if not sel: continue
    print(f'--- {tag[:5]} {int(idx)+1}')
    for it in sel:
        st,en,nm=item_info(it); p=params(it); extra=''
        if 'Motion' in p: extra+=' scale='+str(p['Motion'].get('Scale',[None])[0])+' pos='+str(p['Motion'].get('Position',[None])[0])
        if tag=='VideoClipTrack': extra+=''.join(f' |{k}' for k in p if k!='Motion')
        else:
            for k,v in p.items():
                for pn,(val,kf) in v.items():
                    if pn in ('Level','Left','Right','Volume'): extra+=f' {pn}={db(val)}dB'+(' KF' if kf else '')
        print(f'{st:7.2f}-{en:7.2f} {nm[:40]:40s}{extra}')
