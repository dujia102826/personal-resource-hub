import { DatabaseSync } from 'node:sqlite'

export function createAssistantRepository(path) {
  const db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS assistant_connection (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, name TEXT NOT NULL,
      scopes TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      fingerprint TEXT NOT NULL UNIQUE, revoked_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS assistant_connection_owner ON assistant_connection(owner_id, created_at);
  `)
  const insert = db.prepare('INSERT INTO assistant_connection VALUES (?, ?, ?, ?, ?, ?, ?, NULL)')
  const find = db.prepare('SELECT * FROM assistant_connection WHERE fingerprint = ?')
  const list = db.prepare('SELECT * FROM assistant_connection WHERE owner_id = ? ORDER BY created_at DESC')
  const revoke = db.prepare('UPDATE assistant_connection SET revoked_at = ? WHERE owner_id = ? AND id = ? AND revoked_at IS NULL')
  const decode = r => r && {
    id:r.id, ownerId:r.owner_id, name:r.name, scopes:JSON.parse(r.scopes),
    createdAt:r.created_at, expiresAt:r.expires_at, revokedAt:r.revoked_at,
  }
  return {
    async insert(r) { insert.run(r.id,r.ownerId,r.name,JSON.stringify(r.scopes),r.createdAt,r.expiresAt,r.fingerprint) },
    async findByFingerprint(hash) { return decode(find.get(hash)) },
    async listForOwner(ownerId) { return list.all(ownerId).map(decode) },
    async revokeForOwner(ownerId,id,at) { return revoke.run(at,ownerId,id).changes === 1 },
    close: () => db.close(),
  }
}
