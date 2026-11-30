import { createHash, randomBytes } from 'node:crypto';
import { idOf, keyOf } from './ids.js';
import { invalidRequest, Problem } from './problem.js';

const digest = (value) => createHash('sha256').update(value).digest('hex');
const show = (row) => ({ id: idOf('ac', Number(row.id)), name: row.name, issued_at: row.issued_at, revoked_at: row.revoked_at, last_used_at: null });

export function checkConnector(store, authorization) {
  const match = typeof authorization === 'string' && /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization);
  if (!match) return null;
  const row = store.prepare('SELECT id, name, issued_at, revoked_at FROM connector_credentials WHERE secret_digest = ?').get(digest(match[1]));
  return row && row.revoked_at === null ? show(row) : null;
}

function list({ store }) {
  return { body: { credentials: store.prepare('SELECT id, name, issued_at, revoked_at FROM connector_credentials ORDER BY revoked_at IS NOT NULL, id DESC LIMIT 500').all().map(show) } };
}
function issue({ store, body, now }) {
  const name = body.name;
  if (Object.keys(body).length !== 1 || typeof name !== 'string' || !name.isWellFormed() || !name.trim() || [...name].length > 64) throw invalidRequest('name', 'name must be between 1 and 64 characters');
  if (store.prepare('SELECT id FROM connector_credentials WHERE name = ?').get(name)) throw new Problem('name_taken');
  const secret = randomBytes(32).toString('base64url');
  const issued_at = new Date(now()).toISOString();
  const id = store.prepare('INSERT INTO connector_credentials (name, secret_digest, issued_at) VALUES (?, ?, ?)').run(name, digest(secret), issued_at).lastInsertRowid;
  return { status: 201, body: { credential: show({ id, name, issued_at, revoked_at: null }), secret } };
}
function revoke({ store, params, body, now }) {
  if (Object.keys(body).length) throw invalidRequest('body', 'body must be empty');
  const id = keyOf('ac', params.credential);
  const row = store.prepare('SELECT id, name, issued_at, revoked_at FROM connector_credentials WHERE id = ?').get(id);
  if (!row) throw new Problem('credential_not_found');
  const at = row.revoked_at ?? new Date(now()).toISOString();
  if (row.revoked_at === null) store.prepare('UPDATE connector_credentials SET revoked_at = ? WHERE id = ?').run(at, id);
  return { body: { credential: show({ ...row, revoked_at: at }), changed: row.revoked_at === null, claims_released: 0 } };
}

export const CONNECTOR_CREDENTIAL_ROUTES = Object.freeze([
  { method: 'GET', path: '/api/connector-credentials', action: 'listConnectorCredentials', handle: list },
  { method: 'POST', path: '/api/connector-credentials', action: 'issueConnectorCredential', body: 'json', requestKey: true, handle: issue,
    repeat: ({ body }) => ({ body: { ...body, secret: null } }) },
  { method: 'POST', path: '/api/connector-credentials/{credential}/revoke', action: 'revokeConnectorCredential', params: { credential: 'credential_not_found' }, body: 'json', requestKey: true, handle: revoke },
]);
