-- Migration 5: canonical stage indexes, without rewriting any document bytes,
-- approvals, drawing ids, comments or links. Run via store.migrate, which
-- fences this with user_version, a write transaction and foreign_key_check.
-- The guard is inside that transaction as well as the separate read-only preflight.
CREATE TEMP TABLE stage_keys_guard (
  diagrams INTEGER CHECK (diagrams = 0),
  snapshot_files INTEGER CHECK (snapshot_files = 0),
  tool_links INTEGER CHECK (tool_links = 0)
);
INSERT INTO stage_keys_guard
WITH aliases(old, current) AS (VALUES
  ('01-domain', 'domain'),
  ('02-prd', 'requirements'),
  ('03-user-flow', 'user-flow'),
  ('04-functional-spec', 'functional-spec'),
  ('05-erd', 'erd'),
  ('06-api', 'api'),
  ('07-sitemap', 'wireframe'),
  ('08-screen-states', 'wireframe'),
  ('09-mockup', 'mockup'),
  ('10-wbs', 'wbs'),
  ('11-development', 'development'),
  ('12-qa', 'qa'),
  ('13-presentation', 'presentation')
),
diagram_keys AS (
  SELECT project_id, coalesce(current, stage) AS stage,
    CASE WHEN current IS NULL THEN source_key
    WHEN source_key = stage AND kind IN ('ddd_board','erd','sitemap','item_table') THEN CASE WHEN stage = '08-screen-states' THEN 'wireframe:screens' ELSE current END
    WHEN source_key = '/items/' || stage THEN CASE WHEN stage = '08-screen-states' THEN '/items/wireframe/screens' ELSE '/items/' || current END
    WHEN source_key = '/pictures/' || stage OR substr(source_key,1,length(stage)+11) = '/pictures/' || stage || '/' THEN '/pictures/' || current || substr(source_key,length(stage)+11)
    ELSE source_key END AS source_key
  FROM diagrams LEFT JOIN aliases ON old = stage
),
file_keys AS (
  SELECT snapshot_id,
    CASE WHEN current IS NULL THEN path
    WHEN path = '/items/' || stage THEN CASE WHEN stage = '08-screen-states' THEN '/items/wireframe/screens' ELSE '/items/' || current END
    WHEN path = '/pictures/' || stage OR substr(path,1,length(stage)+11) = '/pictures/' || stage || '/' THEN '/pictures/' || current || substr(path,length(stage)+11)
    ELSE path END AS path
  FROM snapshot_files LEFT JOIN aliases ON old = stage
),
link_keys AS (
  SELECT project_id, coalesce(current, scope) AS scope, url
  FROM tool_links LEFT JOIN aliases ON old = scope WHERE removed_at IS NULL
)
SELECT
  (SELECT count(*) FROM (SELECT 1 FROM diagram_keys GROUP BY project_id, stage, source_key HAVING count(*) > 1)) AS diagrams,
  (SELECT count(*) FROM (SELECT 1 FROM file_keys GROUP BY snapshot_id, path HAVING count(*) > 1)) AS snapshot_files,
  (SELECT count(*) FROM (SELECT 1 FROM link_keys GROUP BY project_id, scope, url HAVING count(*) > 1)) AS tool_links;
DROP TABLE stage_keys_guard;

ALTER TABLE snapshot_files ADD COLUMN legacy_stage TEXT;
ALTER TABLE snapshot_files ADD COLUMN legacy_path TEXT;
ALTER TABLE stage_passes ADD COLUMN legacy_stage TEXT;
ALTER TABLE tool_links ADD COLUMN legacy_stage TEXT;
WITH aliases(old, current) AS (VALUES
  ('01-domain', 'domain'),
  ('02-prd', 'requirements'),
  ('03-user-flow', 'user-flow'),
  ('04-functional-spec', 'functional-spec'),
  ('05-erd', 'erd'),
  ('06-api', 'api'),
  ('07-sitemap', 'wireframe'),
  ('08-screen-states', 'wireframe'),
  ('09-mockup', 'mockup'),
  ('10-wbs', 'wbs'),
  ('11-development', 'development'),
  ('12-qa', 'qa'),
  ('13-presentation', 'presentation')
)
UPDATE snapshot_files
SET legacy_stage = stage, legacy_path = path,
    path = (SELECT CASE WHEN current IS NULL THEN path
    WHEN path = '/items/' || stage THEN CASE WHEN stage = '08-screen-states' THEN '/items/wireframe/screens' ELSE '/items/' || current END
    WHEN path = '/pictures/' || stage OR substr(path,1,length(stage)+11) = '/pictures/' || stage || '/' THEN '/pictures/' || current || substr(path,length(stage)+11)
    ELSE path END FROM aliases WHERE old = stage),
    stage = (SELECT current FROM aliases WHERE old = stage)
WHERE stage IN (SELECT old FROM aliases);
WITH aliases(old, current) AS (VALUES
  ('01-domain', 'domain'),
  ('02-prd', 'requirements'),
  ('03-user-flow', 'user-flow'),
  ('04-functional-spec', 'functional-spec'),
  ('05-erd', 'erd'),
  ('06-api', 'api'),
  ('07-sitemap', 'wireframe'),
  ('08-screen-states', 'wireframe'),
  ('09-mockup', 'mockup'),
  ('10-wbs', 'wbs'),
  ('11-development', 'development'),
  ('12-qa', 'qa'),
  ('13-presentation', 'presentation')
)
UPDATE stage_passes
SET legacy_stage = stage, stage = (SELECT current FROM aliases WHERE old = stage)
WHERE stage IN (SELECT old FROM aliases);
WITH aliases(old, current) AS (VALUES
  ('01-domain', 'domain'),
  ('02-prd', 'requirements'),
  ('03-user-flow', 'user-flow'),
  ('04-functional-spec', 'functional-spec'),
  ('05-erd', 'erd'),
  ('06-api', 'api'),
  ('07-sitemap', 'wireframe'),
  ('08-screen-states', 'wireframe'),
  ('09-mockup', 'mockup'),
  ('10-wbs', 'wbs'),
  ('11-development', 'development'),
  ('12-qa', 'qa'),
  ('13-presentation', 'presentation')
)
UPDATE tool_links
SET legacy_stage = scope, scope = (SELECT current FROM aliases WHERE old = scope)
WHERE scope IN (SELECT old FROM aliases);

CREATE TEMP TABLE stage_keys_sequence AS SELECT seq FROM sqlite_sequence WHERE name = 'diagrams';
CREATE TABLE diagrams_rekeyed (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id  INTEGER NOT NULL REFERENCES project_spaces (id) ON DELETE CASCADE,
  stage       TEXT    NOT NULL,
  source_key  TEXT    NOT NULL,
  kind        TEXT    NOT NULL CHECK (kind IN ('ddd_board', 'erd', 'user_flow', 'sitemap', 'screen_states', 'mockup', 'item_table', 'wireframe_page', 'integration_document')),
  name        TEXT    NOT NULL,
  created_at  TEXT    NOT NULL,
  removed_at  TEXT,
  legacy_stage TEXT,
  legacy_source_key TEXT,
  UNIQUE (project_id, stage, source_key),
  UNIQUE (id, project_id)
);
INSERT INTO diagrams_rekeyed (id, project_id, stage, source_key, kind, name, created_at, removed_at, legacy_stage, legacy_source_key)
WITH aliases(old, current) AS (VALUES
  ('01-domain', 'domain'),
  ('02-prd', 'requirements'),
  ('03-user-flow', 'user-flow'),
  ('04-functional-spec', 'functional-spec'),
  ('05-erd', 'erd'),
  ('06-api', 'api'),
  ('07-sitemap', 'wireframe'),
  ('08-screen-states', 'wireframe'),
  ('09-mockup', 'mockup'),
  ('10-wbs', 'wbs'),
  ('11-development', 'development'),
  ('12-qa', 'qa'),
  ('13-presentation', 'presentation')
)
SELECT id, project_id, coalesce(current, stage), CASE WHEN current IS NULL THEN source_key
    WHEN source_key = stage AND kind IN ('ddd_board','erd','sitemap','item_table') THEN CASE WHEN stage = '08-screen-states' THEN 'wireframe:screens' ELSE current END
    WHEN source_key = '/items/' || stage THEN CASE WHEN stage = '08-screen-states' THEN '/items/wireframe/screens' ELSE '/items/' || current END
    WHEN source_key = '/pictures/' || stage OR substr(source_key,1,length(stage)+11) = '/pictures/' || stage || '/' THEN '/pictures/' || current || substr(source_key,length(stage)+11)
    ELSE source_key END, kind, name, created_at, removed_at,
       CASE WHEN current IS NOT NULL THEN stage END,
       CASE WHEN current IS NOT NULL THEN source_key END
FROM diagrams LEFT JOIN aliases ON old = stage;
DROP TABLE diagrams;
ALTER TABLE diagrams_rekeyed RENAME TO diagrams;
DELETE FROM sqlite_sequence WHERE name = 'diagrams';
INSERT INTO sqlite_sequence(name, seq) SELECT 'diagrams', seq FROM stage_keys_sequence;
DROP TABLE stage_keys_sequence;
