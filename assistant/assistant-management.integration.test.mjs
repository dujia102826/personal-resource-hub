import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createAssistantAccess } from './assistant-access.mjs'
import { createAssistantRepository } from './assistant-repository.mjs'
import { createAssistantManagementApi, verifySupabaseUser } from './assistant-management.mjs'
import { createPrhGptApi } from './api.mjs'
import { createSupabaseResourceStore } from './supabase-resource-store.mjs'

const path='/v1/account/assistant-connections'
test('real local Auth A/B session, scoped credentials, restart persistence and revocation', async () => {
  const {env} = JSON.parse(readFileSync('/home/prhstorage/prh-gpt-auth-test/start-private.json','utf8'))
  const upstream = new URL(env.API_URL)
  assert.equal(upstream.protocol,'http:')
  assert.equal(upstream.hostname,'127.0.0.1')
  const key = env.PUBLISHABLE_KEY || env.ANON_KEY
  const password = 'Fixture-' + randomUUID()
  const emails = ['a','b'].map(label=>'prh-gpt-'+label+'-'+randomUUID()+'@example.test')
  const sessions = []
  for (const email of emails) {
    execFileSync('python3',[fileURLToPath(new URL('./android-auth-fixture.py',import.meta.url))],{
      input:JSON.stringify({kind:'signup',email,password}), stdio:['pipe','ignore','ignore'],timeout:20000,
    })
    const res = await fetch(new URL('/auth/v1/token?grant_type=password',upstream),{
      method:'POST',headers:{apikey:key,'content-type':'application/json'},
      body:JSON.stringify({email,password}),
    })
    assert.equal(res.status,200,'real fixture login')
    sessions.push(await res.json())
  }
  assert.notEqual(sessions[0].user.id,sessions[1].user.id)
  const baseDir='/home/prhstorage/prh-gpt-auth-test'
  mkdirSync(baseDir,{recursive:true,mode:0o700})
  const stateDir=mkdtempSync(baseDir+'/assistant-')
  const db=stateDir+'/connections.sqlite'
  let repo = createAssistantRepository(db)
  let access = createAssistantAccess(repo)
  const uiOrigin='http://127.0.0.1:5173'
  const verifySession=verifySupabaseUser({projectUrl:upstream.href,publishableKey:key})
  const build=()=>createAssistantManagementApi({verifySession,access,allowedOrigins:new Set([uiOrigin])})
  let api=build()
  const request=(token,method='GET',suffix='',body,origin=uiOrigin)=>new Request('http://127.0.0.1'+path+suffix,{
    method,headers:{authorization:'Bearer '+token,origin,'content-type':'application/json'},
    body:body===undefined?undefined:JSON.stringify(body),
  })
  const [a,b]=sessions.map(s=>s.access_token)
  const store=createSupabaseResourceStore({projectUrl:upstream.href,publishableKey:key,
    receiptPath:stateDir+'/receipts.sqlite',
    userAccessToken:async id=>sessions.find(s=>s.user.id===id)?.access_token})
  const rest=(session, resource, body)=>fetch(new URL('/rest/v1/'+resource,upstream),{
    method:body?'POST':'GET',headers:{apikey:key,authorization:'Bearer '+session,
      'content-type':'application/json',prefer:'return=representation'},
    body:body ? JSON.stringify(body) : undefined,
  })
  try {
    const create=await api(request(a,'POST','',{name:'测试助手',scopes:['categories:read','resources:create']}))
    assert.equal(create.status,201)
    assert.equal(create.headers.get('cache-control'),'no-store')
    const grant=await create.json()
    assert.equal((await api(request(a,'POST','',{name:'x',scopes:['resources:create'],userId:sessions[1].user.id}))).status,400)
    assert.deepEqual((await (await api(request(b))).json()).connections,[])
    assert.equal((await api(request(b,'DELETE','/'+grant.id))).status,404)
    assert.equal((await api(request(grant.token))).status,401)
    assert.equal((await api(request(a,'GET','',undefined,'https://foreign.example'))).status,403)
    repo.close()
    repo=createAssistantRepository(db)
    access=createAssistantAccess(repo)
    api=build()
    const listed=(await (await api(request(a))).json()).connections
    assert.equal(listed.length,1)
    assert.equal(listed[0].id,grant.id)
    assert.equal(listed[0].token,undefined)
    assert.equal(listed[0].fingerprint,undefined)
    assert.equal((await access.authorize(request(grant.token))).userId,sessions[0].user.id)
    const categoryA = await rest(a,'categories',{name:'助手测试 A'})
    const categoryB = await rest(b,'categories',{name:'助手测试 B'})
    assert.equal(categoryA.status,201)
    assert.equal(categoryB.status,201)
    const [{id:categoryId}] = await categoryA.json()
    const [{id:foreignId}] = await categoryB.json()
    const assistant=createPrhGptApi({authorize:access.authorize,store})
    const save=body=>assistant(new Request('http://127.0.0.1/v1/resources',{
      method:'POST',headers:{authorization:'Bearer '+grant.token,'content-type':'application/json'},
      body:JSON.stringify(body),
    }))
    const item={requestId:randomUUID(),title:'隔离助手保存',url:'https://example.test/prh-gpt',categoryId,tags:['归档']}
    assert.equal((await save({...item,categoryId:foreignId})).status,422)
    const saved=await save(item)
    assert.equal(saved.status,201)
    const { id:resourceId }=await saved.json()
    assert.equal((await save(item)).status,200)
    const query='resources?id=eq.'+resourceId+'&select=id,category_id,resource_tags(tags(name))'
    const ownerRows=await (await rest(a,query)).json()
    assert.equal(ownerRows.length,1)
    assert.equal(ownerRows[0].category_id,categoryId)
    assert.equal(ownerRows[0].resource_tags[0].tags.name,'归档')
    assert.deepEqual(await (await rest(b,query)).json(),[])
    console.log('PASS real legacy RPC save, deduplication, category and tag retained, B cannot read A resource')
    assert.equal((await api(request(a,'DELETE','/'+grant.id))).status,204)
    assert.equal(await access.authorize(request(grant.token)),null)
    assert.equal((await save({...item,requestId:randomUUID()})).status,401)
    console.log('PASS real A/B Auth, no cross-account read/revoke, persistent grant, and immediate revoke')
  } finally { store.close(); repo.close() }
})
