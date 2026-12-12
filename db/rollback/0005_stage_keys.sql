-- Run only with the rollback command, stopped writer and a verified backup.
-- Refuse data which an old server cannot represent. Do not discard new approvals.
CREATE TEMP TABLE stage_keys_rollback_guard (unsupported INTEGER CHECK (unsupported = 0));
INSERT INTO stage_keys_rollback_guard
SELECT
  (SELECT count(*) FROM snapshots WHERE format_version = 'corthex-hub/0.4') +
  (SELECT count(*) FROM diagrams WHERE kind IN ('wireframe_page', 'integration_document') OR (stage IN ('domain', 'requirements', 'user-flow', 'service-flow', 'functional-spec', 'erd', 'api', 'wireframe', 'mockup', 'wbs', 'development', 'qa', 'presentation', 'brief', 'integration') AND legacy_stage IS NULL)) +
  (SELECT count(*) FROM snapshot_files WHERE stage IN ('domain', 'requirements', 'user-flow', 'service-flow', 'functional-spec', 'erd', 'api', 'wireframe', 'mockup', 'wbs', 'development', 'qa', 'presentation', 'brief', 'integration') AND legacy_stage IS NULL) +
  (SELECT count(*) FROM stage_passes WHERE stage IN ('domain', 'requirements', 'user-flow', 'service-flow', 'functional-spec', 'erd', 'api', 'wireframe', 'mockup', 'wbs', 'development', 'qa', 'presentation', 'brief', 'integration') AND legacy_stage IS NULL) +
  (SELECT count(*) FROM tool_links WHERE scope IN ('domain', 'requirements', 'user-flow', 'service-flow', 'functional-spec', 'erd', 'api', 'wireframe', 'mockup', 'wbs', 'development', 'qa', 'presentation', 'brief', 'integration') AND legacy_stage IS NULL);
DROP TABLE stage_keys_rollback_guard;

UPDATE snapshot_files SET stage = legacy_stage, path = coalesce(legacy_path, path) WHERE legacy_stage IS NOT NULL;
UPDATE stage_passes SET stage = legacy_stage WHERE legacy_stage IS NOT NULL;
UPDATE tool_links SET scope = legacy_stage WHERE legacy_stage IS NOT NULL;
ALTER TABLE snapshot_files DROP COLUMN legacy_path;
ALTER TABLE snapshot_files DROP COLUMN legacy_stage;
ALTER TABLE stage_passes DROP COLUMN legacy_stage;
ALTER TABLE tool_links DROP COLUMN legacy_stage;

CREATE TEMP TABLE stage_keys_sequence AS SELECT seq FROM sqlite_sequence WHERE name = 'diagrams';
CREATE TABLE diagrams_rekeyed (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES project_spaces (id) ON DELETE CASCADE,
  stage       TEXT    NOT NULL,
  source_key  TEXT    NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('ddd_board', 'erd', 'user_flow', 'sitemap', 'screen_states', 'mockup', 'item_table')),
  name        TEXT    NOT NULL,
  created_at  TEXT    NOT NULL,
  removed_at  TEXT,
  UNIQUE (project_id, stage, source_key),
  UNIQUE (id, project_id)
);
INSERT INTO diagrams_rekeyed (id, project_id, stage, source_key, kind, name, created_at, removed_at)
SELECT id, project_id, coalesce(legacy_stage, stage), coalesce(legacy_source_key, source_key), kind, name, created_at, removed_at FROM diagrams;
DROP TABLE diagrams;
ALTER TABLE diagrams_rekeyed RENAME TO diagrams;
DELETE FROM sqlite_sequence WHERE name = 'diagrams';
INSERT INTO sqlite_sequence(name, seq) SELECT 'diagrams', seq FROM stage_keys_sequence;
DROP TABLE stage_keys_sequence;
