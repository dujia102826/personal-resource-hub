import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'

/** verifyGrant validates issuer, dedicated OAuth client, and owner.
 *  refreshGrant performs a server-side refresh with that same OAuth client.
 *  Use one active broker instance per SQLite store.
 */
export function createDelegationBroker({ path, key, verifyGrant, refreshGrant, now = Date.now }) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw Error('Expected a 32-byte encryption key')
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS delegated_session (owner TEXT PRIMARY KEY, sealed TEXT NOT NULL)')
  const get = db.prepare('SELECT sealed FROM delegated_session WHERE owner = ?')
  const save = db.prepare('INSERT INTO delegated_session VALUES (?, ?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed')
  const swap = db.prepare('UPDATE delegated_session SET sealed=? WHERE owner=? AND sealed=?')
  const drop = db.prepare('DELETE FROM delegated_session WHERE owner=?')
  const refreshing = new Map()
  function seal(owner, session) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    cipher.setAAD(Buffer.from(owner))
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(session)), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
  }
  function unseal(owner, blob) {
    const data = Buffer.from(blob, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12))
    cipher.setAAD(Buffer.from(owner))
    cipher.setAuthTag(data.subarray(12, 28))
    return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString())
  }
  function validate(grant) {
    if (typeof grant?.accessToken !== 'string' || !grant.accessToken ||
        typeof grant.refreshToken !== 'string' || !grant.refreshToken ||
        !Number.isFinite(grant.expiresAt) || grant.expiresAt <= now()) throw Error('Invalid delegated session')
  }
  return {
    async bind(owner, grant) {
      validate(grant)
      if (!owner || await verifyGrant(grant.accessToken) !== owner) throw Error('Delegated session owner mismatch')
      save.run(owner, seal(owner, grant))
    },
    revoke(owner) { drop.run(owner) },
    async userAccessToken(owner) {
      const row = get.get(owner)
      if (!row) return null
      const grant = unseal(owner, row.sealed)
      if (grant.expiresAt - now() > 30_000) return grant.accessToken
      if (refreshing.has(owner)) return refreshing.get(owner)
      const work = (async () => {
        const rotated = await refreshGrant(grant.refreshToken)
        validate(rotated)
        if (await verifyGrant(rotated.accessToken) !== owner) throw Error('Rotated session owner mismatch')
        // Do not restore a revoked or replaced delegation after a refresh.
        return swap.run(seal(owner, rotated), owner, row.sealed).changes ? rotated.accessToken : null
      })()
      refreshing.set(owner, work)
      try { return await work } finally { refreshing.delete(owner) }
    },
    close() { db.close() },
  }
}
