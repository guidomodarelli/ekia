// MP4 "terminado": Chrome graba MP4 en pedacitos (moov vacío + moof/mdat), sin duración ni índice.
// Esto lo reordena en un MP4 normal (índice al principio): duración desde el arranque, se adelanta al
// instante y se reproduce en iPhone. Solo se leen las cabeceras; los cuadros se copian tal cual.
(function (root) {
  const str = (u, o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  const bytes = async (blob, a, b) => new Uint8Array(await blob.slice(a, b).arrayBuffer());
  function kids(u, a, b) {   // cajas hijas entre a y b
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength), out = [];
    for (let o = a; o + 8 <= b;) {
      let size = dv.getUint32(o), hdr = 8; const type = str(u, o + 4);
      if (size === 1) { size = Number(dv.getBigUint64(o + 8)); hdr = 16; } else if (size === 0) size = b - o;
      if (size < hdr || o + size > b) break;
      out.push({ type, start: o, body: o + hdr, end: o + size }); o += size;
    }
    return out;
  }
  const kid = (u, box, type) => kids(u, box.body, box.end).find(k => k.type === type);
  async function topLevel(blob) {
    const out = [];
    for (let o = 0; o + 8 <= blob.size;) {
      const h = await bytes(blob, o, Math.min(o + 16, blob.size)), dv = new DataView(h.buffer);
      let size = dv.getUint32(0), hdr = 8; const type = str(h, 4);
      if (size === 1) { size = Number(dv.getBigUint64(8)); hdr = 16; } else if (size === 0) size = blob.size - o;
      if (size < hdr || o + size > blob.size) break;   // último pedazo incompleto: se descarta
      out.push({ type, start: o, size, hdr }); o += size;
    }
    return out;
  }
  // ---- escritura ----
  const cat = parts => { const n = parts.reduce((a, p) => a + p.length, 0), u = new Uint8Array(n); let o = 0; for (const p of parts) { u.set(p, o); o += p.length; } return u; };
  const box = (type, ...parts) => { const body = cat(parts), u = new Uint8Array(8 + body.length); new DataView(u.buffer).setUint32(0, u.length); for (let i = 0; i < 4; i++) u[4 + i] = type.charCodeAt(i); u.set(body, 8); return u; };
  const u32s = arr => { const u = new Uint8Array(arr.length * 4), dv = new DataView(u.buffer); arr.forEach((v, i) => dv.setUint32(i * 4, v >>> 0)); return u; };
  const i32s = arr => { const u = new Uint8Array(arr.length * 4), dv = new DataView(u.buffer); arr.forEach((v, i) => dv.setInt32(i * 4, v | 0)); return u; };
  const full = (type, version, flags, ...parts) => box(type, new Uint8Array([version, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);
  function setDur(u, b, ver, offV0, offV1, value) {   // escribe una duración en una caja copiada (versión 0: 32 bits, 1: 64 bits)
    const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
    if (ver === 1) dv.setBigUint64(b + offV1, BigInt(Math.round(value))); else dv.setUint32(b + offV0, Math.min(0xffffffff, Math.round(value)));
  }

  async function fmp4ToMp4(blob) {
    const top = await topLevel(blob), ftypB = top.find(b => b.type === "ftyp"), moovB = top.find(b => b.type === "moov");
    if (!ftypB || !moovB || !top.some(b => b.type === "moof")) return null;   // no es un MP4 fragmentado
    const ftyp = await bytes(blob, ftypB.start, ftypB.start + ftypB.size), mv = await bytes(blob, moovB.start, moovB.start + moovB.size), mdv = new DataView(mv.buffer);
    const moov = { body: moovB.hdr, end: mv.length }, mvhd = kid(mv, moov, "mvhd"); if (!mvhd) return null;
    const movieTs = mdv.getUint32(mvhd.body + (mv[mvhd.body] === 1 ? 20 : 12));
    const trex = {}, mvex = kid(mv, moov, "mvex");
    if (mvex) for (const t of kids(mv, mvex.body, mvex.end)) if (t.type === "trex") { const b = t.body; trex[mdv.getUint32(b + 4)] = { dur: mdv.getUint32(b + 12), size: mdv.getUint32(b + 16), flags: mdv.getUint32(b + 20) }; }
    const tracks = {}, order = [];
    for (const t of kids(mv, moov.body, moov.end).filter(k => k.type === "trak")) {
      const tkhd = kid(mv, t, "tkhd"), mdia = kid(mv, t, "mdia"); if (!tkhd || !mdia) return null;
      const mdhd = kid(mv, mdia, "mdhd"), hdlr = kid(mv, mdia, "hdlr"), minf = kid(mv, mdia, "minf"); if (!mdhd || !hdlr || !minf) return null;
      const stbl = kid(mv, minf, "stbl"), stsd = stbl && kid(mv, stbl, "stsd"); if (!stsd) return null;
      const id = mdv.getUint32(tkhd.body + (mv[tkhd.body] === 1 ? 20 : 12));
      tracks[id] = { id, t, tkhd, mdia, mdhd, hdlr, minf, stsd, ts: mdv.getUint32(mdhd.body + (mv[mdhd.body] === 1 ? 20 : 12)), handler: str(mv, hdlr.body + 8),
        sizes: [], durs: [], ctos: [], sync: [], chunks: [], time: 0, start: null, ...(trex[id] ? { trex: trex[id] } : { trex: { dur: 0, size: 0, flags: 0 } }) };
      order.push(id);
    }
    // ---- recorrer los fragmentos ----
    for (const m of top.filter(b => b.type === "moof")) {
      const u = await bytes(blob, m.start, m.start + m.size), dv = new DataView(u.buffer); let prevEnd = m.start;
      for (const traf of kids(u, m.hdr, u.length).filter(k => k.type === "traf")) {
        const tfhd = kid(u, traf, "tfhd"); if (!tfhd) continue;
        const fl = dv.getUint32(tfhd.body) & 0xffffff, tr = tracks[dv.getUint32(tfhd.body + 4)]; if (!tr) continue;
        let q = tfhd.body + 8, base = null; const d = { ...tr.trex };
        if (fl & 1) { base = Number(dv.getBigUint64(q)); q += 8; }
        if (fl & 2) q += 4;
        if (fl & 8) { d.dur = dv.getUint32(q); q += 4; }
        if (fl & 0x10) { d.size = dv.getUint32(q); q += 4; }
        if (fl & 0x20) { d.flags = dv.getUint32(q); q += 4; }
        if (base == null) base = fl & 0x20000 ? m.start : prevEnd;
        const tfdt = kid(u, traf, "tfdt");
        if (tfdt) {
          const bt = u[tfdt.body] === 1 ? Number(dv.getBigUint64(tfdt.body + 4)) : dv.getUint32(tfdt.body + 4);
          if (tr.start == null) { tr.start = bt; tr.time = bt; }
          else if (bt !== tr.time && tr.durs.length) { const fix = tr.durs[tr.durs.length - 1] + (bt - tr.time); if (fix > 0) { tr.durs[tr.durs.length - 1] = fix; tr.time = bt; } }   // huecos entre pedazos: se estira el último cuadro
        }
        let pos = base;
        for (const run of kids(u, traf.body, traf.end).filter(k => k.type === "trun")) {
          const vf = dv.getUint32(run.body), ver = vf >>> 24, tf = vf & 0xffffff, n = dv.getUint32(run.body + 4); let p = run.body + 8, first = null;
          if (tf & 1) { pos = base + dv.getInt32(p); p += 4; }
          if (tf & 4) { first = dv.getUint32(p); p += 4; }
          const chunk = { off: pos, size: 0, n, tr };
          for (let i = 0; i < n; i++) {
            let dur = d.dur, size = d.size, flags = d.flags, cto = 0;
            if (tf & 0x100) { dur = dv.getUint32(p); p += 4; }
            if (tf & 0x200) { size = dv.getUint32(p); p += 4; }
            if (tf & 0x400) { flags = dv.getUint32(p); p += 4; }
            if (tf & 0x800) { cto = ver ? dv.getInt32(p) : dv.getUint32(p); p += 4; }
            if (i === 0 && first != null) flags = first;
            tr.sizes.push(size); tr.durs.push(dur); tr.ctos.push(cto); tr.sync.push(!(flags & 0x10000)); tr.time += dur; chunk.size += size;
          }
          if (pos + chunk.size > blob.size) return null;
          if (n) tr.chunks.push(chunk); pos += chunk.size;
        }
        prevEnd = pos;
      }
    }
    const used = order.map(id => tracks[id]).filter(t => t.sizes.length); if (!used.length) return null;
    // ---- datos nuevos: los mismos bytes, en el orden en que estaban ----
    const chunks = used.flatMap(t => t.chunks).sort((a, b) => a.off - b.off);
    const payload = chunks.reduce((a, c) => a + c.size, 0), big = payload + 8 > 0xffffffff;
    // ---- índice (moov) ----
    const rle = arr => { const out = []; for (const v of arr) { const l = out[out.length - 1]; if (l && l[1] === v) l[0]++; else out.push([1, v]); } return out; };
    const movieDur = t => t.time * movieTs / t.ts;   // incluye el hueco inicial, si lo hay
    function trak(t) {
      const n = t.sizes.length, mediaDur = t.durs.reduce((a, b) => a + b, 0);
      const stts = rle(t.durs), cto = t.ctos.some(x => x !== 0) ? rle(t.ctos) : null, neg = t.ctos.some(x => x < 0);
      const allSync = t.sync.every(Boolean), syncN = t.sync.map((s, i) => s ? i + 1 : 0).filter(Boolean);
      const sameSize = t.sizes.every(s => s === t.sizes[0]);
      const stscE = []; t.chunks.forEach((c, i) => { const l = stscE[stscE.length - 1]; if (!l || l[1] !== c.n) stscE.push([i + 1, c.n, 1]); });
      const off64 = new Uint8Array(t.chunks.length * 8);
      const stbl = box("stbl", mv.slice(t.stsd.start, t.stsd.end),
        full("stts", 0, 0, u32s([stts.length, ...stts.flat()])),
        ...(cto ? [full("ctts", neg ? 1 : 0, 0, u32s([cto.length]), cat(cto.map(([c, o]) => cat([u32s([c]), neg ? i32s([o]) : u32s([o])]))))] : []),
        ...(allSync ? [] : [full("stss", 0, 0, u32s([syncN.length, ...syncN]))]),
        full("stsc", 0, 0, u32s([stscE.length, ...stscE.flat()])),
        full("stsz", 0, 0, u32s(sameSize ? [t.sizes[0], n] : [0, n, ...t.sizes])),
        full("co64", 0, 0, u32s([t.chunks.length]), off64));
      const minfKids = kids(mv, t.minf.body, t.minf.end).filter(k => k.type !== "stbl").map(k => mv.slice(k.start, k.end));
      const tkhd = mv.slice(t.tkhd.start, t.tkhd.end), mdhd = mv.slice(t.mdhd.start, t.mdhd.end);
      setDur(tkhd, 8, tkhd[8], 20, 28, movieDur(t)); setDur(mdhd, 8, mdhd[8], 16, 24, mediaDur);
      const edts = t.start ? [box("edts", full("elst", 1, 0, (() => { const u = new Uint8Array(4 + 40), dv = new DataView(u.buffer); dv.setUint32(0, 2);
        dv.setBigUint64(4, BigInt(Math.round(t.start * movieTs / t.ts))); dv.setBigInt64(12, -1n); dv.setUint32(20, 0x10000);   // hueco inicial
        dv.setBigUint64(24, BigInt(Math.round(mediaDur * movieTs / t.ts))); dv.setBigInt64(32, 0n); dv.setUint32(40, 0x10000); return u; })()))] : [];
      const others = kids(mv, t.t.body, t.t.end).filter(k => !["tkhd", "mdia", "edts"].includes(k.type)).map(k => mv.slice(k.start, k.end));
      const mdiaOthers = kids(mv, t.mdia.body, t.mdia.end).filter(k => !["mdhd", "minf"].includes(k.type)).map(k => mv.slice(k.start, k.end));
      return box("trak", tkhd, ...edts, box("mdia", mdhd, ...mdiaOthers, box("minf", ...minfKids, stbl)), ...others);
    }
    const mvhdB = mv.slice(mvhd.start, mvhd.end); setDur(mvhdB, 8, mvhdB[8], 16, 24, Math.max(...used.map(movieDur)));
    const rest = kids(mv, moov.body, moov.end).filter(k => !["mvhd", "trak", "mvex"].includes(k.type)).map(k => mv.slice(k.start, k.end));
    const traks = used.map(trak), moovOut = box("moov", mvhdB, ...traks, ...rest);
    const dataStart = ftyp.length + moovOut.length + (big ? 16 : 8);
    let cur = dataStart; for (const c of chunks) { c.newOff = cur; cur += c.size; }
    // offsets definitivos: se escriben en el co64 de cada pista, ya dentro del moov armado
    const mo = { body: 8, end: moovOut.length }, odv = new DataView(moovOut.buffer);
    kids(moovOut, mo.body, mo.end).filter(k => k.type === "trak").forEach((tk, i) => {
      const mi = kid(moovOut, kid(moovOut, tk, "mdia"), "minf"), co = kid(moovOut, kid(moovOut, mi, "stbl"), "co64");
      used[i].chunks.forEach((c, j) => odv.setBigUint64(co.body + 8 + j * 8, BigInt(c.newOff)));
    });
    const mdatH = big ? (() => { const u = new Uint8Array(16), dv = new DataView(u.buffer); dv.setUint32(0, 1); u.set([109, 100, 97, 116], 4); dv.setBigUint64(8, BigInt(payload + 16)); return u; })()
      : (() => { const u = new Uint8Array(8); new DataView(u.buffer).setUint32(0, payload + 8); u.set([109, 100, 97, 116], 4); return u; })();
    const parts = [ftyp, moovOut, mdatH]; let run = null;   // pedazos contiguos se copian juntos
    for (const c of chunks) { if (run && run.b === c.off) run.b += c.size; else { if (run) parts.push(blob.slice(run.a, run.b)); run = { a: c.off, b: c.off + c.size }; } }
    if (run) parts.push(blob.slice(run.a, run.b));
    return { blob: new (root.Blob || Blob)(parts, { type: blob.type || "video/mp4" }), duration: Math.max(...used.map(movieDur)) / movieTs, samples: used.map(t => [t.handler, t.sizes.length]) };
  }
  root.fmp4ToMp4 = fmp4ToMp4;
  if (typeof module !== "undefined") module.exports = { fmp4ToMp4 };
})(typeof window !== "undefined" ? window : globalThis);
