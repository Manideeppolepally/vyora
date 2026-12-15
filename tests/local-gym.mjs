// Isolated SQLite fixture with the subset of D1 used by the Worker.
import { DatabaseSync } from "node:sqlite"
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"
export function localGym(setup) {
  const db = new DatabaseSync(":memory:")
  db.exec(readFileSync(new URL("../drizzle/0000_gym.sql", import.meta.url), "utf8"))
  db.exec(readFileSync(new URL("../drizzle/0001_google.sql", import.meta.url), "utf8"))
  db.exec(readFileSync(new URL("../drizzle/0002_mail.sql", import.meta.url), "utf8"))
  db.exec(readFileSync(new URL("../drizzle/0003_sender.sql", import.meta.url), "utf8"))
  return {
    VYORA_SETUP_DIGEST: createHash("sha256").update(setup).digest("hex"),
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql)
        let args = []
        return {
          bind(...v) {
            args = v
            return this
          },
          first: () => stmt.get(...args),
          all: () => ({ results: stmt.all(...args) }),
          run: () => ({ meta: stmt.run(...args) }),
        }
      },
      batch(items) {
        db.exec("BEGIN")
        try {
          const out = items.map((i) => i.run())
          db.exec("COMMIT")
          return out
        } catch (e) {
          db.exec("ROLLBACK")
          throw e
        }
      },
    },
  }
}
