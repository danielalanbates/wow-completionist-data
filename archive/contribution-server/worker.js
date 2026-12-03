// wow-completionist-data :: server/worker.js
// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Licensed under PolyForm Noncommercial 1.0.0 + 10% commercial-revenue rider (see ../LICENSE). https://batesai.org help@batesai.org
//
// The contribution backend: Completionist's Guide's companion app posts a player's recorded positions here and reads
// back the places several players agree on.  Cloudflare Worker + D1.  What is stored per submission: a hash of the
// app's random install id, a salted hash of the sender's network address (only to tell two sources from one), the
// game flavor and the export lines (quest ids, map ids, positions, weights).  No names, no raw addresses, no times
// of play.  Data is published under CC BY-SA 4.0 (the app asks before it sends anything).  server/README.md.
//
// The merge rule is tools/contrib.py's (and the add-on's Contribute.Areas): grid of 0.2 map %, one contributor at
// most 3 per cell, densest cluster within 1.5 %.

export const FLAVORS = ["era", "tbc", "mop", "retail", "forever"];
const KEY_RE = /^(?:[AT]:\d{1,7}|C:\d{1,7}:\d{1,2})$/;
const ID_RE = /^[0-9a-f]{32}$/;
export const LIMITS = { bodyBytes: 300000, lines: 5000, cells: 80, minSeconds: 30, newPerNetPerDay: 10 };
const CELL = 0.2, CAP = 3, RADIUS = 1.5;

// "flavor|build|key|map,x,y,w;..." -> Map key -> Map "map,xq,yq" -> weight.  Anything that does not fit is dropped.
export function parseExport(text, flavor) {
  const out = new Map();
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length && i < LIMITS.lines; i++) {
    const parts = lines[i].trim().split("|");
    if (parts.length !== 4 || parts[0] !== flavor || !KEY_RE.test(parts[2])) continue;
    const cells = out.get(parts[2]) || new Map();
    for (const cell of parts[3].split(";")) {
      const f = cell.split(",");
      if (f.length !== 4) continue;
      const [m, x, y, w] = f.map(Number);
      if (!Number.isInteger(m) || m < 1 || m > 99999 || !(x > 0 && x < 100) || !(y > 0 && y < 100)) continue;
      if (!Number.isInteger(w) || w < 1 || w > 100000) continue;
      const k = `${m},${Math.round(x / CELL)},${Math.round(y / CELL)}`;
      if (!cells.has(k) && cells.size >= LIMITS.cells) continue;
      cells.set(k, Math.min(CAP, (cells.get(k) || 0) + w));
    }
    if (cells.size) out.set(parts[2], cells);
  }
  return out;
}

export function normalText(rows, flavor) {
  const out = [];
  for (const key of [...rows.keys()].sort()) {
    const cells = [...rows.get(key).entries()].map(([k, w]) => {
      const [m, xq, yq] = k.split(",").map(Number);
      return `${m},${(xq * CELL).toFixed(1)},${(yq * CELL).toFixed(1)},${w}`;
    }).sort();
    out.push(`${flavor}||${key}|${cells.join(";")}`);
  }
  return out.join("\n");
}

// The heaviest area of one key.  cells: [{m, x, y, w, who, net}]
export function topArea(cells) {
  let best = null, bw = -1;
  const near = (m, x, y) => cells.filter(c => c.m === m && (c.x - x) ** 2 + (c.y - y) ** 2 <= RADIUS * RADIUS);
  const sorted = [...cells].sort((a, b) => a.m - b.m || a.x - b.x || a.y - b.y);
  for (const p of sorted) {
    const w = near(p.m, p.x, p.y).reduce((s, c) => s + c.w, 0);
    if (w > bw) { best = p; bw = w; }
  }
  if (!best) return null;
  let cx = best.x, cy = best.y, mine = [];
  for (let pass = 0; pass < 2; pass++) {
    mine = near(best.m, cx, cy);
    if (!mine.length) { mine = near(best.m, best.x, best.y); }
    const total = mine.reduce((s, c) => s + c.w, 0);
    cx = mine.reduce((s, c) => s + c.x * c.w, 0) / total;
    cy = mine.reduce((s, c) => s + c.y * c.w, 0) / total;
  }
  return { m: best.m, x: cx, y: cy, who: new Set(mine.map(c => c.who)), nets: new Set(mine.map(c => c.net)) };
}

// subs: [{contributor, net, body, trusted}] -> {key: [map, x, y, players]} of the places that may be shared
export function mergeAreas(subs, flavor) {
  const byKey = new Map();
  for (const s of subs) {
    for (const [key, cells] of parseExport(s.body, flavor)) {
      let list = byKey.get(key);
      if (!list) byKey.set(key, list = []);
      for (const [k, w] of cells) {
        const [m, xq, yq] = k.split(",").map(Number);
        list.push({ m, x: xq * CELL, y: yq * CELL, w, who: s.contributor, net: s.net, trusted: !!s.trusted });
      }
    }
  }
  const out = {};
  for (const [key, cells] of byKey) {
    // a maintainer's own play decides alone; otherwise the places two players on two networks agree on
    const trusted = cells.filter(c => c.trusted);
    const a = topArea(trusted.length ? trusted : cells);
    if (!a) continue;
    if (!trusted.length && (a.who.size < 2 || a.nets.size < 2)) continue;
    const round = v => Math.round(v * 10) / 10;
    out[key] = [a.m, round(a.x), round(a.y), a.who.size];
  }
  return out;
}

async function sha256(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}

const json = (obj, status = 200, extra = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", ...extra } });

async function readJson(request) {
  const text = await request.text();
  if (text.length > LIMITS.bodyBytes) return { tooLarge: true };
  try { return { body: JSON.parse(text) }; } catch { return {}; }
}

function isAdmin(request, env) {
  const h = request.headers.get("authorization") || "";
  return !!env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

async function contribute(request, env, now) {
  const { body, tooLarge } = await readJson(request);
  if (tooLarge) return json({ error: "too large" }, 413);
  if (!body || !ID_RE.test(body.id || "") || !FLAVORS.includes(body.flavor) || typeof body.text !== "string")
    return json({ error: "bad request" }, 400);
  if (body.licence !== "CC-BY-SA-4.0") return json({ error: "licence not accepted" }, 400);
  const rows = parseExport(body.text, body.flavor);
  if (!rows.size) return json({ error: "nothing usable" }, 400);
  const who = await sha256("who:" + body.id);
  const net = await sha256(`net:${env.NET_SALT || ""}:${request.headers.get("cf-connecting-ip") || "?"}`);
  const prev = await env.DB.prepare("SELECT updated FROM submissions WHERE contributor = ? AND flavor = ?")
    .bind(who, body.flavor).first();
  if (prev && now - prev.updated < LIMITS.minSeconds) return json({ error: "too soon" }, 429);
  const known = await env.DB.prepare("SELECT 1 AS n FROM submissions WHERE contributor = ? LIMIT 1").bind(who).first();
  if (!known) {
    const fresh = await env.DB.prepare("SELECT COUNT(DISTINCT contributor) AS n FROM submissions WHERE net = ? AND created > ?")
      .bind(net, now - 86400).first();
    if (fresh && fresh.n >= LIMITS.newPerNetPerDay) return json({ error: "too many new contributors" }, 429);
  }
  await env.DB.prepare(
    "INSERT INTO submissions (contributor, flavor, net, body, created, updated) VALUES (?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT (contributor, flavor) DO UPDATE SET net = excluded.net, body = excluded.body, updated = excluded.updated")
    .bind(who, body.flavor, net, normalText(rows, body.flavor), now, now).run();
  return json({ ok: true, steps: rows.size });
}

async function forget(request, env) {
  const { body } = await readJson(request);
  if (!body || !ID_RE.test(body.id || "")) return json({ error: "bad request" }, 400);
  const who = await sha256("who:" + body.id);
  await env.DB.prepare("DELETE FROM submissions WHERE contributor = ?").bind(who).run();
  await env.DB.prepare("DELETE FROM trusted WHERE contributor = ?").bind(who).run();
  return json({ ok: true });
}

async function allSubmissions(env, flavor) {
  const q = "SELECT s.contributor, s.flavor, s.net, s.body, (t.contributor IS NOT NULL) AS trusted " +
    "FROM submissions s LEFT JOIN trusted t ON t.contributor = s.contributor";
  const st = flavor ? env.DB.prepare(q + " WHERE s.flavor = ?").bind(flavor) : env.DB.prepare(q);
  return (await st.all()).results || [];
}

export async function handle(request, env, now = Math.floor(Date.now() / 1000)) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const m = request.method;
  if (m === "GET" && path === "/v1/health") return json({ ok: true });
  if (m === "POST" && path === "/v1/contributions") return contribute(request, env, now);
  if (m === "DELETE" && path === "/v1/contributions") return forget(request, env);
  const area = path.match(/^\/v1\/areas\/([a-z]+)$/);
  if (m === "GET" && area) {
    if (!FLAVORS.includes(area[1])) return json({ error: "unknown game" }, 404);
    const areas = mergeAreas(await allSubmissions(env, area[1]), area[1]);
    return json({ flavor: area[1], licence: "CC BY-SA 4.0", areas }, 200, { "cache-control": "public, max-age=300" });
  }
  if (m === "GET" && path === "/v1/export") {
    if (!isAdmin(request, env)) return json({ error: "forbidden" }, 403);
    const rows = await allSubmissions(env);
    return json(rows.map(r => ({ contributor: r.contributor, flavor: r.flavor, body: r.body, trusted: !!r.trusted })));
  }
  if (m === "POST" && path === "/v1/trust") {
    if (!isAdmin(request, env)) return json({ error: "forbidden" }, 403);
    const { body } = await readJson(request);
    if (!body || !ID_RE.test(body.id || "")) return json({ error: "bad request" }, 400);
    await env.DB.prepare("INSERT OR IGNORE INTO trusted (contributor) VALUES (?)").bind(await sha256("who:" + body.id)).run();
    return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (e) {
      console.log("error", e && e.message);
      return json({ error: "server error" }, 500);
    }
  },
};
