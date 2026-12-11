// Shared stage identity for the HTTP receivers and the browser. The array is the
// display order; numbering is never derived from the spelling of a key.
export const STAGE_KEYS = Object.freeze([
  'brief', 'domain', 'requirements', 'user-flow', 'service-flow', 'wireframe', 'functional-spec',
  'erd', 'api', 'integration', 'wbs', 'mockup', 'development', 'qa', 'presentation',
]);
export const LEGACY_STAGES = Object.freeze({
  '01-domain': 'domain',
  '02-prd': 'requirements',
  '03-user-flow': 'user-flow',
  '04-functional-spec': 'functional-spec',
  '05-erd': 'erd',
  '06-api': 'api',
  '07-sitemap': 'wireframe',
  '08-screen-states': 'wireframe',
  '09-mockup': 'mockup',
  '10-wbs': 'wbs',
  '11-development': 'development',
  '12-qa': 'qa',
  '13-presentation': 'presentation',
});

export const isFlowMapPath = (path) => /(?:^|\/)map\.md$/i.test(path ?? '');

export const canonicalStage = (key) => typeof key !== 'string' ? null
  : Object.hasOwn(LEGACY_STAGES, key) ? LEGACY_STAGES[key] : STAGE_KEYS.includes(key) ? key : null;

// Old screen-definition and navigation item tables were separate documents.
// Preserve their distinct identities; never rewrite a repository file path.
// The migration mirrors this mapping for existing server-generated paths.
export function canonicalSourceKey(stage, path) {
  const current = canonicalStage(stage);
  if (!current || current === stage) return path;
  if (path === stage) return stage === '08-screen-states' ? 'wireframe:screens' : current;
  if (path === `/items/${stage}`) return stage === '08-screen-states' ? '/items/wireframe/screens' : `/items/${current}`;
  const prefix = `/pictures/${stage}`;
  if (path === prefix || path.startsWith(prefix + '/')) return `/pictures/${current}${path.slice(prefix.length)}`;
  return path;
}

// A merged stage has two former scopes. Requests that explicitly name one of
// them must still select the right drawing rather than the first of both.
export function oldScreenScope(stage) {
  if (stage === '07-sitemap') return 'sitemap';
  if (stage === '08-screen-states') return 'screens';
  return null;
}

export function matchesScreenScope(diagram, scope) {
  if (!scope) return true;
  if (scope === 'sitemap') return diagram.kind === 'sitemap';
  return diagram.kind === 'screen_states' || diagram.kind === 'wireframe_page'
    || (diagram.kind === 'item_table' && (diagram.source_key === '/items/wireframe/screens' || diagram.legacy_stage === '08-screen-states'));
}
