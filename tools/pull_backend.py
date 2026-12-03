#!/usr/bin/env python3
# wow-completionist-data :: tools/pull_backend.py
# Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
# Code licence: PolyForm Noncommercial 1.0.0 + commercial rider (see LICENSE). Data licence: see LICENSE-DATA.
"""Archive what the contribution server holds into contributions/ (run on a maintainer's machine; no GitHub compute).

    CR_ADMIN_TOKEN=... python3 tools/pull_backend.py [--server URL]
    (the token is also read from server/.admin_token, which git ignores)

One raw file per contributor (all games together), then the same rebuild as an issue submission.  Review the diff
and commit.  The shipped guides pick the areas up at the next regeneration (docs in the add-on repository).
"""
import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import contrib  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SERVER = "https://completionist-contrib.wtr25jsbp7.workers.dev"


def token():
    if os.environ.get("CR_ADMIN_TOKEN"):
        return os.environ["CR_ADMIN_TOKEN"].strip()
    p = ROOT / "server" / ".admin_token"
    if p.exists():
        return p.read_text(encoding="utf-8").strip()
    raise SystemExit("no admin token: set CR_ADMIN_TOKEN or server/.admin_token")


def fetch(server, key):
    req = urllib.request.Request(server.rstrip("/") + "/v1/export",
                                 headers={"authorization": "Bearer " + key, "user-agent": "completionist-pull/1"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def merge(rows, out=print):
    """rows: [{contributor, flavor, body, trusted}] -> number of contributors taken in"""
    people = {}
    for r in rows:
        p = people.setdefault(r["contributor"], {"text": [], "trusted": False})
        p["text"].append(r["body"])
        p["trusted"] = p["trusted"] or bool(r.get("trusted"))
    n = 0
    for who, p in sorted(people.items()):
        if contrib.add("\n".join(p["text"]), who, p["trusted"], out=lambda *_: None):
            n += 1
    if n:
        contrib.rebuild(out=out)
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--server", default=SERVER)
    a = ap.parse_args()
    rows = fetch(a.server, token())
    n = merge(rows)
    print(f"{len(rows)} submissions, {n} contributors merged")
    return 0


if __name__ == "__main__":
    sys.exit(main())
