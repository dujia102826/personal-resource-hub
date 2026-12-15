import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { createDelegationBroker } from './delegation-broker.mjs'

test('rejects a mismatched owner and never restores a revoked in-flight refresh', async () => {
  let release
  let refreshes=0
  let time=100
  const broker=createDelegationBroker({
    path:':memory:',key:randomBytes(32),now:()=>time,
    verifyGrant:async accessToken=>accessToken==='foreign'?'B':'A',
    refreshGrant:async ()=>{refreshes++;return new Promise(resolve=>{release=resolve})},
  })
  try {
    const grant={accessToken:'initial',refreshToken:'fixture-secret',expiresAt:40000}
    await assert.rejects(broker.bind('B',grant),/owner mismatch/)
    await broker.bind('A',grant)
    time=20000
    const first=broker.userAccessToken('A')
    const second=broker.userAccessToken('A')
    assert.equal(refreshes,1)
    broker.revoke('A')
    release({...grant,accessToken:'rotated',expiresAt:90000})
    assert.deepEqual(await Promise.all([first,second]),[null,null])
    assert.equal(await broker.userAccessToken('A'),null)
  } finally { broker.close() }
})
