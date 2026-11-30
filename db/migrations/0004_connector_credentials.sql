-- TBL-174 connector_credentials (CTX-043) ← SPEC-057 | terms: TERM-227
CREATE TABLE connector_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  secret_digest TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  revoked_at TEXT
);
