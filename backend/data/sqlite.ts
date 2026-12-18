import { DatabaseSync } from "node:sqlite";
import { Memory, type Trip } from "./store.ts";

// Single local server. Only live socket bindings and one-use tickets are ephemeral.
export class Database extends Memory {
  readonly sql: DatabaseSync;
  constructor(path: string) {
    super();
    this.sql = new DatabaseSync(path);
    this.sql.exec(`PRAGMA journal_mode=WAL;
 PRAGMA secure_delete=ON;
 PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS rides(
 id TEXT PRIMARY KEY, version INTEGER NOT NULL, expires INTEGER NOT NULL,
 document TEXT NOT NULL CHECK(json_valid(document)));
 CREATE INDEX IF NOT EXISTS expiry ON rides(expires);`);
    this.cleanup();
    for (const row of this.sql.prepare("SELECT document FROM rides").all()) {
      const t: Trip = JSON.parse(String(row.document));
      this.trips.set(t.tripId, t);
    }
  }
  override async commit(before: Trip | undefined, after: Trip) {
    const args = [
      after.version,
      after.expiresAt,
      JSON.stringify(after),
      after.tripId,
    ] as const;
    const result = before
      ? this.sql
          .prepare(
            "UPDATE rides SET version=?,expires=?,document=? WHERE id=? AND version=?",
          )
          .run(...args, before.version)
      : this.sql
          .prepare(
            "INSERT INTO rides(version,expires,document,id) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
          )
          .run(...args);
    if (!result.changes) return false;
    this.trips.set(after.tripId, structuredClone(after));
    return true;
  }
  override cleanup() {
    this.sql
      .prepare("DELETE FROM rides WHERE expires<=?")
      .run(Math.floor(Date.now() / 1000));
    super.cleanup();
  }
}
