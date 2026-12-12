-- Read-only preflight. Counts conflicting projected unique keys; no row content is returned.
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
