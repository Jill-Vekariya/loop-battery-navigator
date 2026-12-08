CREATE TABLE nav_evidence_resolutions (
  organization_id TEXT NOT NULL,
  site_id TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  excluded_id TEXT NOT NULL,
  retained_id TEXT NOT NULL,
  event_id INTEGER NOT NULL REFERENCES nav_events,
  CHECK (excluded_id <> retained_id),
  PRIMARY KEY (organization_id, site_id, asset_id, excluded_id),
  FOREIGN KEY (organization_id, site_id, asset_id, excluded_id) REFERENCES nav_documents,
  FOREIGN KEY (organization_id, site_id, asset_id, retained_id) REFERENCES nav_documents
) STRICT;

CREATE TRIGGER nav_reconciliations_no_update BEFORE UPDATE ON nav_evidence_resolutions
BEGIN SELECT RAISE(ABORT, 'Evidence reconciliations are immutable'); END;

CREATE TRIGGER nav_reconciliations_no_delete BEFORE DELETE ON nav_evidence_resolutions
BEGIN SELECT RAISE(ABORT, 'Evidence reconciliations are immutable'); END;

CREATE TABLE nav_assessment_migration (
  previous_event_id INTEGER PRIMARY KEY
) STRICT;
INSERT INTO nav_assessment_migration
  SELECT coalesce(max(event_id), 0) FROM nav_events;
