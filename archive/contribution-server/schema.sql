-- wow-completionist-data :: server/schema.sql  (D1)
-- Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.  https://batesai.org  help@batesai.org
CREATE TABLE IF NOT EXISTS submissions (
  contributor TEXT NOT NULL,   -- sha-256 of the app's random install id
  flavor      TEXT NOT NULL,
  net         TEXT NOT NULL,   -- salted sha-256 of the sender's address: tells two sources from one, nothing more
  body        TEXT NOT NULL,   -- the newest export lines (replaces the older)
  created     INTEGER NOT NULL,
  updated     INTEGER NOT NULL,
  PRIMARY KEY (contributor, flavor)
);
CREATE INDEX IF NOT EXISTS submissions_flavor ON submissions (flavor);
CREATE INDEX IF NOT EXISTS submissions_net ON submissions (net, created);
CREATE TABLE IF NOT EXISTS trusted (contributor TEXT PRIMARY KEY);
