import { DatabaseSync } from 'node:sqlite';

export default class Database {
  constructor(path) {
    this.db = new DatabaseSync(path);
  }
  pragma(source) {
    const stmt = this.db.prepare(`PRAGMA ${source}`);
    const trimmed = String(source).trim().toLowerCase();
    // Read pragmas (no =) or those returning rows
    const isRead = !trimmed.includes('=') || trimmed.startsWith('table_info');
    if (isRead) {
      try { return stmt.all(); } catch { return stmt.run(); }
    }
    return stmt.run();
  }
  exec(sql) { return this.db.exec(sql); }
  prepare(sql) { return this.db.prepare(sql); }
  close() { return this.db.close(); }
}
