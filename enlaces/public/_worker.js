// Enlaces del curso Editar con IA: links cortos que sacan a la persona del navegador de Instagram.
// Corre en tu cuenta de Cloudflare (gratis). Los links y sus clics se guardan en D1. Se administran desde tu Felia.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 10);
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const sha = async t => hex(await crypto.subtle.digest("SHA-256", enc.encode(t)));

// misma forma de uso que un bucket de R2, pero sobre D1 (D1 no pide tarjeta)
const recientePrimero = (a, b) => { const x = String(a.created), y = String(b.created); return x < y ? 1 : x > y ? -1 : 0; };

const almacen = db => ({
  async get(k) {
    const r = await db.prepare("SELECT body, type FROM obj WHERE key = ?").bind(k).first(); if (!r) return null;
    const b = new Uint8Array(r.body || []);
    return { body: b, httpMetadata: { contentType: r.type }, json: async () => JSON.parse(new TextDecoder().decode(b)) };
  },
  head: k => db.prepare("SELECT 1 AS x FROM obj WHERE key = ?").bind(k).first(),
  async put(k, v, o = {}) {
    const buf = typeof v === "string" ? enc.encode(v) : new Uint8Array(v);
    await db.prepare("INSERT OR REPLACE INTO obj (key, body, type, meta) VALUES (?, ?, ?, ?)").bind(k, buf.length ? buf : null, o.httpMetadata?.contentType || null, o.customMetadata ? JSON.stringify(o.customMetadata) : null).run();
  },
  async delete(k) { const ks = [].concat(k); if (ks.length) await db.batch(ks.map(x => db.prepare("DELETE FROM obj WHERE key = ?").bind(x))); },
  async list({ prefix = "", cursor } = {}) {
    const r = await db.prepare(`SELECT key, meta FROM obj WHERE key ${cursor ? ">" : ">="} ? AND key < ? ORDER BY key LIMIT 1000`).bind(cursor || prefix, prefix + "\uffff").all();
    const objects = r.results.map(x => ({ key: x.key, customMetadata: x.meta ? JSON.parse(x.meta) : undefined }));
    return { objects, truncated: objects.length === 1000, cursor: objects.length ? objects[objects.length - 1].key : undefined };
  },
});

// ---- Enlaces: links cortos que sacan a la persona del navegador de Instagram (reemplazo de u2l) ----
// Lo mismo que hacen u2l y similares: si el click viene de un navegador interno (Instagram, Facebook, TikTok…),
// en vez de redirigir directo se sirve una página mínima que salta a la app (YouTube) o al navegador del teléfono.
const SLUG = s => /^[a-z0-9][a-z0-9-]{1,40}$/.test(s || "");
const INAPP = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Threads|Barcelona|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Snapchat|Twitter/i;
const BOT = /bot\b|crawl|spider|facebookexternalhit|Facebot|meta-externalagent|WhatsApp|TelegramBot|Slackbot|Discordbot|Twitterbot|LinkedInBot|Google-|curl\/|wget/i;
const esc = t => String(t || "").replace(/[<>&"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
function ytId(u) {
  try {
    const x = new URL(u), h = x.hostname.replace(/^www\.|^m\./, "");
    if (h === "youtu.be") return x.pathname.slice(1).split("/")[0] || null;
    if (h === "youtube.com") return x.searchParams.get("v") || (x.pathname.match(/^\/(shorts|live|embed)\/([\w-]+)/) || [])[2] || null;
  } catch {}
  return null;
}
function exitTargets(dest) {
  const u = new URL(dest), sch = u.protocol.slice(0, -1), rest = u.host + u.pathname + u.search, back = encodeURIComponent(dest), id = ytId(dest);
  if (id || /(^|\.)youtube\.com$|^youtu\.be$/.test(u.hostname)) {
    const path = id ? `www.youtube.com/watch?v=${id}` : rest;
    return { app: "YouTube", ios: `youtube://${path}`, android: `intent://${path}#Intent;package=com.google.android.youtube;scheme=https;S.browser_fallback_url=${back};end` };
  }
  return { app: null, ios: `x-safari-${sch}://${rest}`, android: `intent://${rest}#Intent;scheme=${sch};action=android.intent.action.VIEW;S.browser_fallback_url=${back};end` };
}
// imagen de la vista previa (WhatsApp, Instagram…): miniatura de YouTube o la placa del enlace
function previewImage(dest, L, origin) {
  const id = ytId(dest); if (id) return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  if (L && L.placa) return `${origin}/lp/${L.slug}?v=${L.placa}`;
  return null;
}
function exitPage(dest, title, beacon, img) {   // beacon: aviso de que la app (o el navegador) se abrió y esta página quedó atrás
  const t = exitTargets(dest);
  const label = t.app ? `Abrir en ${t.app}` : "Abrir en el navegador", J = JSON.stringify;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title || label)}</title>
<meta property="og:title" content="${esc(title || (t.app ? "Ver en " + t.app : "Abrir enlace"))}">${img ? `<meta property="og:image" content="${esc(img)}"><meta name="twitter:card" content="summary_large_image">` : ""}<meta property="og:type" content="website"><meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:#0f0f0f;color:#fff;font-family:system-ui,-apple-system,sans-serif;text-align:center;padding:24px;box-sizing:border-box}img{width:100%;max-width:420px;border-radius:14px}a.b{background:${t.app ? "#ff0033" : "#fff"};color:${t.app ? "#fff" : "#111"};text-decoration:none;font-weight:600;padding:14px 28px;border-radius:999px}p{color:#aaa;font-size:14px;max-width:340px;line-height:1.45;margin:0}#h{display:none}</style></head>
<body>${img ? `<img src="${esc(img)}" alt="">` : ""}<a class="b" id="go" href="${esc(dest)}">${label}</a>
<p id="h">Si no se abre, tocá <b>···</b> arriba a la derecha y elegí <b>“Abrir en el navegador externo”</b>.</p>
<script>var ua=navigator.userAgent,go=document.getElementById("go"),dest=${J(dest)},T=${J(t)},B=${J(beacon || null)},t0=Date.now(),to;
document.addEventListener("visibilitychange",function(){if(document.hidden&&B&&Date.now()-t0<8000){try{navigator.sendBeacon(B)}catch(e){}B=null}});
function jump(u){go.href=u;location.href=u;}
if(/android/i.test(ua))jump(T.android);else if(/iphone|ipad|ipod/i.test(ua))jump(T.ios);else{B=null;location.replace(dest);}
setTimeout(function(){document.getElementById("h").style.display="block";if(T.app&&!document.hidden){B=null;location.href=dest;}},1800);</script></body></html>`;
}
const putLink = (env, L) => env.VIDEOS.put(`l/${L.slug}.json`, JSON.stringify(L), { httpMetadata: { contentType: "application/json" } });
const getLink = async (env, slug) => { const o = await env.VIDEOS.get(`l/${slug}.json`); return o ? o.json() : null; };
function cleanUrl(v) { try { const u = new URL(String(v || "").trim()); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } }
// métricas: un objeto vacío por clic en lc/<slug>/<id> con los datos en customMetadata (se leen todos con list, sin abrir cada uno);
// lo/<slug>/<id> = la página de salida avisó que se abrió la app o el navegador. No se guarda la IP: "u" es un hash para contar personas.
const APPS = [[/Barcelona|Threads/i, "Threads"], [/Instagram/i, "Instagram"], [/FBAN|FBAV|FB_IAB|FBIOS/i, "Facebook"], [/TikTok|musical_ly|BytedanceWebview/i, "TikTok"], [/LinkedInApp/i, "LinkedIn"], [/Snapchat/i, "Snapchat"], [/Twitter/i, "X"]];
function clickInfo(req, ua, mode) {
  const cf = req.cf || {}, app = APPS.find(a => a[0].test(ua)), ref = req.headers.get("referer") || "", cut = v => String(v || "").slice(0, 60);
  const d = /iphone|ipad|ipod/i.test(ua) ? "ios" : /android/i.test(ua) ? "android" : /windows|macintosh|cros|linux/i.test(ua) ? "pc" : "otro";
  const b = app ? app[1] : /Edg(e|A|iOS)?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Otro";
  let s = app ? app[1] : ""; if (!s && ref) try { s = new URL(ref).hostname.replace(/^(www|m|l|lm)\./, ""); } catch {}
  return { c: cut(cf.country), r: cut(cf.region), ci: cut(cf.city), d, b, s: cut(s || "Directo"), m: mode };
}
const evId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function dropPrefix(env, prefix) { let cur; do { const l = await env.VIDEOS.list({ prefix, cursor: cur }); if (l.objects.length) await env.VIDEOS.delete(l.objects.map(o => o.key)); cur = l.truncated ? l.cursor : null; } while (cur); }
// clics = los de antes de las métricas (base, queda fija) + un objeto lc/ por clic: sin contador que se pise cuando entran dos clics juntos
async function withCounts(env, L) {
  let n = 0, nIn = 0, cur;
  do { const l = await env.VIDEOS.list({ prefix: `lc/${L.slug}/`, cursor: cur, include: ["customMetadata"] }); for (const o of l.objects) { n++; if ((o.customMetadata?.m || "directo") !== "directo") nIn++; } cur = l.truncated ? l.cursor : null; } while (cur);
  if (L.base == null) { L.base = Math.max(0, (L.clicks || 0) - n); L.baseIn = Math.max(0, (L.inapp || 0) - nIn); await putLink(env, L); }
  return { ...L, clicks: L.base + n, inapp: L.baseIn + nIn };
}

export default {
  async fetch(req, cf, ctx) {
    const env = { VIDEOS: almacen(cf.DB), SESSION_SECRET: cf.ENLACES_TOKEN || "" };
    const url = new URL(req.url), p = url.pathname, seg = p.split("/");
    // ---- aviso de la página de salida: se abrió la app (o el navegador) ----
    if (seg[1] === "l" && seg[3] === "abrio" && SLUG(seg[2] || "") && req.method === "POST") {
      const e = url.searchParams.get("e") || "";
      if (/^[a-z0-9]{8,16}$/.test(e)) await env.VIDEOS.put(`lo/${seg[2]}/${e}`, "");
      return new Response(null, { status: 204 });
    }
    // ---- placa con QR de un enlace: imagen pública para mostrarla a pantalla completa en una llamada ----
    if (seg[1] === "lp" && SLUG((seg[2] || "").toLowerCase()) && req.method === "GET") {
      const o = await env.VIDEOS.get(`lp/${seg[2].toLowerCase()}`); if (!o) return new Response("Esta placa no existe.", { status: 404 });
      return new Response(o.body, { headers: { "content-type": o.httpMetadata?.contentType || "image/png", "cache-control": "public, max-age=300" } });
    }
    // ---- enlaces públicos: /l/<nombre> y /yt/<id de YouTube> ----
    if ((seg[1] === "l" && SLUG((seg[2] || "").toLowerCase())) || (seg[1] === "yt" && /^[\w-]{6,20}$/.test(seg[2] || ""))) {
      const ua = req.headers.get("user-agent") || "", bot = BOT.test(ua);
      let dest, title = "", ev = null, L = null;
      if (seg[1] === "yt") dest = `https://www.youtube.com/watch?v=${seg[2]}`;
      else {
        L = await getLink(env, seg[2].toLowerCase()); if (!L) return new Response("Este enlace no existe.", { status: 404 });
        dest = L.url; title = L.title;
        if (!bot) {
          ev = evId();
          const phone = /iphone|ipad|ipod|android/i.test(ua), mode = !INAPP.test(ua) ? "directo" : phone && exitTargets(dest).app ? "app" : "navegador";
          const info = clickInfo(req, ua, mode), ip = req.headers.get("cf-connecting-ip") || "";
          ctx.waitUntil((async () => {
            info.u = (await sha(`${env.SESSION_SECRET || ""}|${ip}|${ua}`)).slice(0, 12); info.t = new Date().toISOString();
            await env.VIDEOS.put(`lc/${L.slug}/${ev}`, "", { customMetadata: info });
          })());
        }
      }
      if (!INAPP.test(ua) && !bot) return new Response(null, { status: 302, headers: { location: dest, "cache-control": "no-store" } });
      return new Response(exitPage(dest, title, ev && `/l/${seg[2].toLowerCase()}/abrio?e=${ev}`, previewImage(dest, L, url.origin)), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
    }
    if (p === "/salud") return json({ ok: true });
    // administración: solo con la clave que quedó guardada en tu compu
    const t = (req.headers.get("authorization") || "").replace("Bearer ", "");
    const user = cf.ENLACES_TOKEN && t && await sha(t) === await sha(cf.ENLACES_TOKEN) ? { name: "Vos" } : null, authed = !!user;
    const need = () => json({ error: "clave incorrecta" }, 401);
    // ---- enlaces (solo con sesión) ----
    if (p === "/api/links" && req.method === "GET") {
      if (!authed) return need();
      const l = await env.VIDEOS.list({ prefix: "l/" });
      const out = await Promise.all(l.objects.map(async o => { const L = await (await env.VIDEOS.get(o.key))?.json(); return L && withCounts(env, L); }));
      return json(out.filter(Boolean).sort(recientePrimero));
    }
    if (p === "/api/links" && req.method === "POST") {
      if (!authed) return need();
      const b = await req.json().catch(() => ({})), dest = cleanUrl(b.url); if (!dest) return json({ error: "Pegá un link válido (que empiece con https://)" }, 400);
      let slug = String(b.slug || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
      if (slug && !SLUG(slug)) return json({ error: "El nombre corto tiene que tener entre 2 y 41 letras, números o guiones" }, 400);
      if (!slug) do slug = newId().slice(0, 6); while (await env.VIDEOS.head(`l/${slug}.json`));
      else if (await env.VIDEOS.head(`l/${slug}.json`)) return json({ error: `"${slug}" ya existe, elegí otro nombre` }, 409);
      const L = { slug, url: dest, title: String(b.title || "").trim().slice(0, 120), created: new Date().toISOString(), author: user.name, clicks: 0, inapp: 0, base: 0, baseIn: 0 };
      await putLink(env, L); return json(L);
    }
    if (seg[1] === "api" && seg[2] === "links" && SLUG(seg[3]) && seg[4] === "placa") {   // placa con QR (PNG, JPG o WEBP) en lp/<slug>
      if (!authed) return need();
      const L = await getLink(env, seg[3]); if (!L) return json({ error: "no existe" }, 404);
      if (req.method === "DELETE") { await env.VIDEOS.delete(`lp/${L.slug}`); delete L.placa; await putLink(env, L); return json(await withCounts(env, L)); }
      if (req.method === "PUT") {
        const type = (req.headers.get("content-type") || "").split(";")[0].trim();
        if (!/^image\/(png|jpeg|webp)$/.test(type)) return json({ error: "La placa tiene que ser una imagen PNG, JPG o WEBP" }, 400);
        const buf = await req.arrayBuffer(); if (!buf.byteLength || buf.byteLength > 1900000) return json({ error: "La imagen tiene que pesar menos de 1,9 MB" }, 400);
        await env.VIDEOS.put(`lp/${L.slug}`, buf, { httpMetadata: { contentType: type } });
        L.placa = Date.now(); await putLink(env, L); return json(await withCounts(env, L));
      }
    }
    if (seg[1] === "api" && seg[2] === "links" && SLUG(seg[3]) && seg[4] === "stats") {   // clics con país, provincia, ciudad, dispositivo, app y origen
      if (!authed) return need();
      const events = [], opened = new Set(); let cur;
      do { const l = await env.VIDEOS.list({ prefix: `lc/${seg[3]}/`, cursor: cur, include: ["customMetadata"] }); for (const o of l.objects) events.push({ id: o.key.slice(o.key.lastIndexOf("/") + 1), ...(o.customMetadata || {}) }); cur = l.truncated ? l.cursor : null; } while (cur && events.length < 50000);
      cur = undefined;
      do { const l = await env.VIDEOS.list({ prefix: `lo/${seg[3]}/`, cursor: cur }); for (const o of l.objects) opened.add(o.key.slice(o.key.lastIndexOf("/") + 1)); cur = l.truncated ? l.cursor : null; } while (cur);
      for (const e of events) if (opened.has(e.id)) e.ok = 1;
      return json({ events });
    }
    if (seg[1] === "api" && seg[2] === "links" && SLUG(seg[3])) {
      if (!authed) return need();
      const L = await getLink(env, seg[3]); if (!L) return json({ error: "no existe" }, 404);
      if (req.method === "DELETE") { await env.VIDEOS.delete(`l/${L.slug}.json`); await env.VIDEOS.delete(`lp/${L.slug}`); await dropPrefix(env, `lc/${L.slug}/`); await dropPrefix(env, `lo/${L.slug}/`); return json({ ok: true }); }
      if (req.method === "PATCH") {
        const b = await req.json().catch(() => ({}));
        if ("url" in b) { const d = cleanUrl(b.url); if (!d) return json({ error: "Pegá un link válido (que empiece con https://)" }, 400); L.url = d; }
        if ("title" in b) L.title = String(b.title || "").trim().slice(0, 120);
        await putLink(env, L); return json(await withCounts(env, L));
      }
    }

    return new Response("Este enlace no existe.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  },
};
