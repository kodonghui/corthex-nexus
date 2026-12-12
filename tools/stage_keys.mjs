// Offline migration tools. --check opens SQLite read-only and returns counts
// only; --rollback is for a stopped, backed-up v3 store. The server's ordinary
// openStore applies the forward migration and guards it by user_version.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { APPLICATION_ID } from '../server/src/store.js';

export const conflictsSql = readFileSync(new URL('../db/checks/stage_keys.sql', import.meta.url), 'utf8');
const rollbackSql = readFileSync(new URL('../db/rollback/0005_stage_keys.sql', import.meta.url), 'utf8');

const version = (db) => Number(db.prepare('PRAGMA user_version').get().user_version);
function checkStore(db) {
  if (Number(db.prepare('PRAGMA application_id').get().application_id) !== APPLICATION_ID
      || ![4, 5].includes(version(db))) throw new Error('expected a version 4 or 5 NEXUS store');
}

export function stageKeyConflicts(db) {
  checkStore(db);
  return db.prepare(conflictsSql).get();
}

export function rollbackStageKeys(db) {
  checkStore(db);
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (version(db) === 4) {
        db.exec('ROLLBACK');
        return false;
      }
      db.exec(rollbackSql);
      if (db.prepare('PRAGMA foreign_key_check').get() !== undefined) throw new Error('foreign key check failed');
      db.exec('PRAGMA user_version = 4; COMMIT');
      return true;
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

if (import.meta.main) {
  const [mode, file, ...extra] = process.argv.slice(2);
  if (!file || extra.length || !['--check', '--rollback'].includes(mode)) {
    console.error('Usage: node tools/stage_keys.mjs --check|--rollback STORE');
    process.exitCode = 2;
  } else {
    let db;
    try {
      // Refuse a missing file even in rollback mode.
      const read = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
      try { checkStore(read); } finally { read.close(); }
      db = new DatabaseSync(file, { readOnly: mode === '--check', timeout: 5000 });
      if (mode === '--check') {
        db.exec('PRAGMA query_only = ON');
        const conflicts = stageKeyConflicts(db);
        console.log(JSON.stringify(conflicts));
        if (Object.values(conflicts).some(Boolean)) process.exitCode = 1;
      } else {
        console.log(JSON.stringify({ rolled_back: rollbackStageKeys(db), version: version(db) }));
      }
    } catch {
      // Do not expose the file location or any stored data in an error.
      console.error('Stage-key operation refused or failed; no changes committed.');
      process.exitCode = 1;
    } finally {
      db?.close();
    }
  }
}
