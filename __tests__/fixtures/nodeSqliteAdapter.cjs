const {DatabaseSync} = require('node:sqlite');
const {mkdtempSync, readFileSync, rmSync, writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');

// Exercise the actual SQLite format while replacing Expo's native bridge in Jest.
function open(serialized) {
  const dir = mkdtempSync(join(tmpdir(), 'vega-snapshot-'));
  const path = join(dir, 'snapshot.sqlite');
  if (serialized) writeFileSync(path, serialized);
  const db = new DatabaseSync(path);
  return {
    execAsync: async sql => db.exec(sql),
    withTransactionAsync: async action => {
      db.exec('BEGIN');
      try {
        await action();
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    runAsync: async (sql, ...params) => db.prepare(sql).run(...params),
    prepareAsync: async sql => {
      const statement = db.prepare(sql);
      return {
        executeAsync: async (...params) => statement.run(...params),
        finalizeAsync: async () => {},
      };
    },
    getFirstAsync: async sql => db.prepare(sql).get(),
    getEachAsync: sql => db.prepare(sql).iterate(),
    serializeAsync: async () => readFileSync(path),
    closeAsync: async () => {
      db.close();
      rmSync(dir, {recursive: true, force: true});
    },
  };
}

module.exports = {
  openDatabaseAsync: async () => open(),
  deserializeDatabaseAsync: async bytes => open(bytes),
};
