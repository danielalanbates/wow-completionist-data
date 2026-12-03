# Contribution server

> **Shut down 2026-12-03** (owner). The Worker and its database are deleted (no submissions had been stored). Contributions
> come in through the issue form only. Kept here for history; nothing below runs.


Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org · help@batesai.org

Live at `https://completionist-contrib.wtr25jsbp7.workers.dev` (Cloudflare Worker + D1, free tier).

```
Completionist's Guide add-on  --(SavedVariables on /reload or logout)-->  companion app
companion app  --POST /v1/contributions-->  server  --GET /v1/areas/<game>-->  companion app
companion app  --writes Data/Community.lua-->  add-on  (used at the next /reload)
maintainer     --tools/pull_backend.py-->  contributions/  (archive in this repository)
```

| Call | Who | Does |
|---|---|---|
| `GET /v1/health` | anyone | alive check |
| `POST /v1/contributions` `{id, flavor, licence:"CC-BY-SA-4.0", text}` | app | stores the newest export for this install id and game |
| `DELETE /v1/contributions` `{id}` | app | deletes everything that install sent |
| `GET /v1/areas/<game>` | anyone | places that are agreed: `{key: [map, x, y, players]}` |
| `GET /v1/export` | maintainer (bearer token) | raw submissions |
| `POST /v1/trust` `{id}` | maintainer | that install's own spots are shared without a second player |

## What is stored (privacy)

| Stored | Not stored |
|---|---|
| SHA-256 of the app's random install id | the id itself, names, accounts, realms, characters |
| salted SHA-256 of the network address (to tell two senders apart) | the address |
| quest ids, map ids, positions, weights, game | when or how long anyone played |

Sharing is off until the player ticks it in the app, which states the CC BY-SA 4.0 licence. The app can delete the
player's data.

## Abuse limits

* A place is shared only when two installs on two networks agree, or a maintainer trusts the sender.
* Only quest accept / turn-in / objective keys with numbers are taken; everything else is dropped.
* 300 KB per request, one update per 30 s, 10 new install ids per network per day.
* The app turns the answer into data itself; nothing from the server is ever run as code.

Weak point: two networks and two ids are enough to agree on a wrong point. The add-on only uses shared places where
its own point is missing or approximate, never over an exact wiki point.

## Run and deploy

```
node server/test_worker.mjs        # 19 checks, no network
cd server && wrangler deploy       # secrets: ADMIN_TOKEN, NET_SALT; schema.sql once
wrangler delete                    # takes the service down
```
