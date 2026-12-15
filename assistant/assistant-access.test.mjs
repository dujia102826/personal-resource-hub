import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAssistantAccess } from './assistant-access.mjs'

function setup() {
  let clock = 12
  const rows = []
  const access = createAssistantAccess({
    insert: async row => { rows.push(row) },
    listForOwner: async owner => rows.filter(row => row.ownerId === owner),
    findByFingerprint: async fingerprint => rows.find(row => row.fingerprint === fingerprint),
    revokeForOwner: async (owner, id, at) => {
      const row = rows.find(candidate => candidate.ownerId === owner && candidate.id === id)
      if (!row || row.revokedAt != null) return false
      row.revokedAt = at
      return true
    },
  }, () => clock)
  return { rows, access, expire: () => { clock += 31 * 86400000 } }
}

const input = { name: '我的助手', scopes: ['resources:create'] }
const request = token => new Request('http://localhost/v1/resources', { headers: { authorization: 'Bearer ' + token } })

test('separate account grants, one-time token display and owner-only revocation', async () => {
  const { rows, access } = setup()
  const a = await access.issue('A', input)
  const b = await access.issue('B', input)
  assert.notEqual(a.token, b.token)
  assert.notEqual(rows[0].fingerprint, a.token)
  assert.deepEqual(await access.authorize(request(a.token)), { userId: 'A', scopes: ['resources:create'] })
  assert.equal((await access.list('A')).length, 1)
  assert.equal((await access.list('A'))[0].token, undefined)
  assert.equal((await access.list('A'))[0].fingerprint, undefined)
  assert.equal(await access.revoke('B', a.id), false)
  assert.equal(await access.revoke('A', a.id), true)
  assert.equal(await access.authorize(request(a.token)), null)
  assert.equal((await access.authorize(request(b.token))).userId, 'B')
})

test('expired credentials and undeclared write scopes are rejected', async () => {
  const { access, expire } = setup()
  await assert.rejects(access.issue('A', { ...input, scopes: ['resources:delete'] }), TypeError)
  const a = await access.issue('A', input)
  expire()
  assert.equal(await access.authorize(request(a.token)), null)
})
