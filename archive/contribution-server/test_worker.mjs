// wow-completionist-data :: server/test_worker.mjs
// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.  https://batesai.org  help@batesai.org
// The whole API against an in-memory SQLite standing in for D1.  Run: node server/test_worker.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { handle, parseExport, LIMITS } from "./worker.js";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
const DB = {
  prepare(sql) {
    let args = [];
    const st = {
      bind(...a) { args = a; return st; },
      async first() { return db.prepare(sql).get(...args) ?? null; },
      async all() { return { results: db.prepare(sql).all(...args) }; },
      async run() { db.prepare(sql).run(...args); return {}; },
    };
    return st;
  },
};
const key = "t".repeat(12);       // a made-up value for this test only
const env = { DB, ADMIN_TOKEN: key, NET_SALT: "salt" };
let passed = 0, failed = 0;
const t = (name, ok, detail) => { if (ok) { passed++; console.log("ok   " + name); } else { failed++; console.log("FAIL " + name + (detail !== undefined ? " :: " + JSON.stringify(detail) : "")); } };
const id = n => String(n).padStart(32, "0");
let now = 1000000;
async function call(method, path, body, headers = {}) {
  const res = await handle(new Request("https://x" + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, now);
  return { status: res.status, body: await res.json() };
}
const send = (who, ip, text, extra = {}) =>
  call("POST", "/v1/contributions", { id: id(who), flavor: "forever", licence: "CC-BY-SA-4.0", text, ...extra }, { "cf-connecting-ip": ip });
const areas = async () => (await call("GET", "/v1/areas/forever")).body.areas;

t("health", (await call("GET", "/v1/health")).body.ok === true);
const mull = "forever|1.60.1|A:754|1412,47.4,62.6,3;1412,47.6,62.8,3\nforever|1.60.1|C:756:1|1412,33.8,48.0,2";
t("a contribution is accepted", (await send(1, "10.0.0.1", mull)).body.steps === 2);
t("one player alone is not shared", Object.keys(await areas()).length === 0);
now += 100;
await send(2, "10.0.0.1", "forever|1.60.1|A:754|1412,47.5,62.7,3");
t("two ids on one network are not agreement", !(await areas())["A:754"]);
now += 100;
await send(3, "10.0.0.3", "forever|1.60.1|A:754|1412,47.5,62.7,3");
const a = (await areas())["A:754"];
t("two players on two networks agree", a && a[0] === 1412 && Math.abs(a[1] - 47.5) < 0.3 && a[3] === 3, a);
t("an objective only one player saw stays out", !(await areas())["C:756:1"]);
t("the maintainer endpoint needs the token", (await call("POST", "/v1/trust", { id: id(1) })).status === 403);
await call("POST", "/v1/trust", { id: id(1) }, { authorization: `Bearer ${key}` });
t("a trusted player's own spot is shared", !!(await areas())["C:756:1"]);
t("too soon is refused", (await send(1, "10.0.0.1", mull)).status === 200 && (await send(1, "10.0.0.1", mull)).status === 429);
now += 100;
t("no licence, no data", (await send(4, "10.0.0.4", mull, { licence: "" })).status === 400);
t("a bad id is refused", (await call("POST", "/v1/contributions", { id: "abc", flavor: "forever", licence: "CC-BY-SA-4.0", text: mull })).status === 400);
t("junk is refused", (await send(4, "10.0.0.4", "forever|x|A:1|]];os.exit()--\nforever|x|G:foo#1|1,2,3,4")).status === 400);
const parsed = parseExport("forever|x|A:5|1412,200,5,3;1412,5,5,-1;abc;1412,5.0,5.0,99", "forever");
t("out-of-range cells are dropped and the weight capped", parsed.get("A:5").size === 1 && [...parsed.get("A:5").values()][0] === 3);
t("another flavor's lines are not taken", parseExport(mull, "era").size === 0);
t("an oversized body is refused", (await send(5, "10.0.0.5", "x".repeat(LIMITS.bodyBytes + 1))).status === 413);
for (let i = 20; i < 20 + LIMITS.newPerNetPerDay; i++) await send(i, "10.9.9.9", mull);
t("one network cannot mint contributors without end", (await send(99, "10.9.9.9", mull)).status === 429);
const exp = await call("GET", "/v1/export", null, { authorization: `Bearer ${key}` });
t("export needs the token and holds no raw id", (await call("GET", "/v1/export")).status === 403 && exp.body.length >= 3 && !JSON.stringify(exp.body).includes(id(3)));
await call("DELETE", "/v1/contributions", { id: id(1) });
t("a player can delete their data", !(await areas())["C:756:1"]);
t("unknown paths", (await call("GET", "/nope")).status === 404);
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
