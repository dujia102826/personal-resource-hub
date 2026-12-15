import { createHash, randomBytes, randomUUID } from 'node:crypto'

const PREFIX = 'prh_ai_'
const SCOPES = new Set(['categories:read', 'resources:create', 'resources:organize:preview'])
const digest = token => createHash('sha256').update(token, 'utf8').digest('hex')

/** The management adapter must derive the owner from the verified PRH session.
 * The repository must enforce ownership independently and never expose token hashes.
 */
export function createAssistantAccess(repository, now = Date.now) {
  return {
    async issue(ownerId, { name, scopes }) {
      const label = typeof name === 'string' ? name.trim() : ''
      if (!ownerId || !label || label.length > 60 || !Array.isArray(scopes) ||
          !scopes.length || new Set(scopes).size !== scopes.length ||
          scopes.some(scope => !SCOPES.has(scope))) throw new TypeError('Invalid assistant authorization')
      const token = PREFIX + randomBytes(32).toString('base64url')
      const issuedAt = now()
      const record = {
        id: randomUUID(), ownerId, name: label, scopes: [...scopes], createdAt: issuedAt,
        expiresAt: issuedAt + 30 * 24 * 60 * 60 * 1000,
        fingerprint: digest(token),
      }
      await repository.insert(record)
      return { id: record.id, name: record.name, scopes: record.scopes, expiresAt: record.expiresAt, token }
    },
    async list(ownerId) {
      if (!ownerId) throw new TypeError('Missing authenticated owner')
      return (await repository.listForOwner(ownerId)).map(({ id, name, scopes, createdAt, expiresAt, revokedAt }) =>
        ({ id, name, scopes, createdAt, expiresAt, revokedAt }))
    },
    async revoke(ownerId, connectionId) {
      if (!ownerId || !connectionId) throw new TypeError('Invalid assistant authorization')
      return repository.revokeForOwner(ownerId, connectionId, now())
    },
    async authorize(request) {
      const value = request.headers.get('authorization') ?? ''
      const match = /^Bearer (prh_ai_[A-Za-z0-9_-]{43})$/i.exec(value)
      if (!match || !match[1].startsWith(PREFIX)) return null
      const record = await repository.findByFingerprint(digest(match[1]))
      if (!record || record.revokedAt != null || record.expiresAt <= now()) return null
      return { userId: record.ownerId, scopes: record.scopes }
    },
  }
}
