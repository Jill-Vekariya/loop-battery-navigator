CREATE TABLE sites (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  name TEXT NOT NULL,
  policy TEXT NOT NULL CHECK (json_valid(policy)),
  PRIMARY KEY (organization_id, site_id)
) STRICT;

CREATE TABLE accounts (
  username TEXT PRIMARY KEY COLLATE NOCASE,
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('intake', 'engineer', 'ehs', 'reviewer', 'dispatch', 'processing', 'finance', 'audit', 'admin')),
  password_hash TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  username TEXT NOT NULL REFERENCES accounts,
  csrf TEXT NOT NULL,
  expires_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX session_expiry ON sessions (expires_ms);

CREATE TABLE lots (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  stage TEXT NOT NULL,
  state TEXT NOT NULL CHECK (json_valid(state)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, lot_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites
) STRICT;
CREATE INDEX lots_by_stage ON lots (organization_id, site_id, stage, lot_id);

CREATE TABLE pack_claims (
  organization_id TEXT NOT NULL,
  normalized_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  PRIMARY KEY (organization_id, normalized_id),
  FOREIGN KEY (organization_id, site_id, lot_id) REFERENCES lots
) STRICT;

CREATE TABLE lot_events (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  happened_at TEXT NOT NULL,
  username TEXT NOT NULL REFERENCES accounts,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  before_stage TEXT,
  after_stage TEXT NOT NULL,
  reason TEXT NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details)),
  rule_version TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, lot_id, revision),
  FOREIGN KEY (organization_id, site_id, lot_id) REFERENCES lots
) STRICT;

CREATE TABLE evidence (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  evidence_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, lot_id, evidence_id),
  FOREIGN KEY (organization_id, site_id, lot_id) REFERENCES lots
) STRICT;

CREATE TABLE import_batches (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  username TEXT NOT NULL REFERENCES accounts,
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, batch_id),
  UNIQUE (organization_id, site_id, sha256),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites
) STRICT;

CREATE TABLE commands (
  username TEXT NOT NULL REFERENCES accounts,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response TEXT NOT NULL CHECK (json_valid(response)),
  PRIMARY KEY (username, idempotency_key)
) STRICT;

CREATE TRIGGER prohibit_event_update BEFORE UPDATE ON lot_events
BEGIN
  SELECT RAISE(ABORT, 'Audit events are append-only');
END;
CREATE TRIGGER prohibit_event_delete BEFORE DELETE ON lot_events
BEGIN
  SELECT RAISE(ABORT, 'Audit events are append-only');
END;
CREATE TRIGGER prohibit_evidence_update BEFORE UPDATE ON evidence
BEGIN
  SELECT RAISE(ABORT, 'Evidence versions are immutable');
END;
CREATE TRIGGER prohibit_evidence_delete BEFORE DELETE ON evidence
BEGIN
  SELECT RAISE(ABORT, 'Evidence versions are immutable');
END;
