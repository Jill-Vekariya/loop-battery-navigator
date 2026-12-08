ALTER TABLE accounts ADD COLUMN navigator_only INTEGER NOT NULL DEFAULT 0 CHECK (navigator_only IN (0, 1));

CREATE TABLE nav_assets (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  parent_id TEXT,
  revision INTEGER NOT NULL CHECK (revision > 0),
  state TEXT NOT NULL CHECK (json_valid(state)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, asset_id),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites,
  FOREIGN KEY (organization_id, site_id, parent_id) REFERENCES nav_assets
) STRICT;
CREATE INDEX nav_children ON nav_assets (organization_id, site_id, parent_id);

CREATE TABLE nav_documents (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  document_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  normalized TEXT NOT NULL CHECK (json_valid(normalized)),
  observed_at TEXT NOT NULL,
  added_at TEXT NOT NULL,
  username TEXT NOT NULL REFERENCES accounts,
  supersedes TEXT,
  PRIMARY KEY (organization_id, site_id, asset_id, document_id),
  UNIQUE (organization_id, site_id, asset_id, supersedes),
  FOREIGN KEY (organization_id, site_id, asset_id) REFERENCES nav_assets,
  FOREIGN KEY (organization_id, site_id, asset_id, supersedes) REFERENCES nav_documents
) STRICT;

CREATE TABLE nav_imports (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  username TEXT NOT NULL REFERENCES accounts,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, batch_id),
  UNIQUE (organization_id, site_id, sha256),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites
) STRICT;

CREATE TABLE nav_procedures (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  version TEXT NOT NULL,
  rule TEXT NOT NULL CHECK (json_valid(rule)),
  username TEXT NOT NULL REFERENCES accounts,
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, site_id, version),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites
) STRICT;

CREATE TABLE nav_events (
  event_id INTEGER PRIMARY KEY,
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT,
  kind TEXT NOT NULL,
  username TEXT NOT NULL REFERENCES accounts,
  role TEXT NOT NULL,
  happened_at TEXT NOT NULL,
  details TEXT NOT NULL CHECK (json_valid(details)),
  FOREIGN KEY (organization_id, site_id) REFERENCES sites,
  FOREIGN KEY (organization_id, site_id, asset_id) REFERENCES nav_assets
) STRICT;
CREATE INDEX nav_events_by_kind ON nav_events (organization_id, site_id, kind, event_id DESC);
CREATE INDEX nav_asset_timeline ON nav_events (organization_id, site_id, asset_id, event_id DESC);

CREATE TABLE nav_assessments (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  assessment_id TEXT NOT NULL,
  event_id INTEGER NOT NULL UNIQUE REFERENCES nav_events,
  fingerprint TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  PRIMARY KEY (organization_id, site_id, asset_id, assessment_id),
  FOREIGN KEY (organization_id, site_id, asset_id) REFERENCES nav_assets
) STRICT;

CREATE TABLE nav_decisions (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  assessment_id TEXT NOT NULL,
  event_id INTEGER NOT NULL UNIQUE REFERENCES nav_events,
  decision TEXT NOT NULL CHECK (json_valid(decision)),
  PRIMARY KEY (organization_id, site_id, asset_id, assessment_id),
  FOREIGN KEY (organization_id, site_id, asset_id, assessment_id) REFERENCES nav_assessments
) STRICT;

CREATE TRIGGER nav_events_no_update BEFORE UPDATE ON nav_events BEGIN SELECT RAISE(ABORT, 'Navigator events are append-only'); END;
CREATE TRIGGER nav_events_no_delete BEFORE DELETE ON nav_events BEGIN SELECT RAISE(ABORT, 'Navigator events are append-only'); END;
CREATE TRIGGER nav_documents_no_update BEFORE UPDATE ON nav_documents BEGIN SELECT RAISE(ABORT, 'Navigator documents are immutable'); END;
CREATE TRIGGER nav_documents_no_delete BEFORE DELETE ON nav_documents BEGIN SELECT RAISE(ABORT, 'Navigator documents are immutable'); END;
CREATE TRIGGER nav_imports_no_update BEFORE UPDATE ON nav_imports BEGIN SELECT RAISE(ABORT, 'Navigator intake archives are immutable'); END;
CREATE TRIGGER nav_imports_no_delete BEFORE DELETE ON nav_imports BEGIN SELECT RAISE(ABORT, 'Navigator intake archives are immutable'); END;
CREATE TRIGGER nav_assessments_no_update BEFORE UPDATE ON nav_assessments BEGIN SELECT RAISE(ABORT, 'Navigator assessments are immutable'); END;
CREATE TRIGGER nav_assessments_no_delete BEFORE DELETE ON nav_assessments BEGIN SELECT RAISE(ABORT, 'Navigator assessments are immutable'); END;
CREATE TRIGGER nav_decisions_no_update BEFORE UPDATE ON nav_decisions BEGIN SELECT RAISE(ABORT, 'Navigator decisions are immutable'); END;
CREATE TRIGGER nav_decisions_no_delete BEFORE DELETE ON nav_decisions BEGIN SELECT RAISE(ABORT, 'Navigator decisions are immutable'); END;
CREATE TRIGGER nav_procedures_no_update BEFORE UPDATE ON nav_procedures BEGIN SELECT RAISE(ABORT, 'Navigator procedures are immutable'); END;
CREATE TRIGGER nav_procedures_no_delete BEFORE DELETE ON nav_procedures BEGIN SELECT RAISE(ABORT, 'Navigator procedures are immutable'); END;
