import assert from 'node:assert/strict'
import { test } from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { randomBytes, randomUUID } from 'node:crypto'
import { request as httpsRequest } from 'node:https'
import { fileURLToPath } from 'node:url'
import { createAssistantAccess } from './assistant-access.mjs'
import { createAssistantRepository } from './assistant-repository.mjs'
import { createAssistantManagementApi, verifySupabaseUser } from './assistant-management.mjs'
import { createSupabaseResourceStore } from './supabase-resource-store.mjs'
import { createPrhGptApi } from './api.mjs'
import { createDelegationBroker } from './delegation-broker.mjs'
import { createAssistantHttpsServer } from './https-server.mjs'

test('HTTPS assistant saves after application session is discarded, then revocation denies another write',async()=>{
  const home='/home/prhstorage/prh-gpt-https-test'
  const {env}=JSON.parse(readFileSync(home+'/start-private.json','utf8'))
  const upstream=new URL(env.API_URL)
  assert.equal(upstream.origin, 'http://127.0.0.1:'+upstream.port)
  const publishableKey=env.PUBLISHABLE_KEY || env.ANON_KEY
  const baseHeaders={apikey:publishableKey,'content-type':'application/json'}
  const password='Prh-Test-'+randomUUID()
  const email='https-'+randomUUID()+'@example.test'
  execFileSync('python3',[fileURLToPath(new URL('./https-auth-fixture.py',import.meta.url))],{
    input:JSON.stringify({kind:'signup',email,password}),stdio:['pipe','ignore','ignore'],timeout:20000,
  })
  const goTrue=async (grant,body)=>{
    const response=await fetch(new URL('/auth/v1/token?grant_type='+grant,upstream),{
      method:'POST',headers:baseHeaders,body:JSON.stringify(body),
    })
    assert.equal(response.status,200)
    return response.json()
  }
  let app=await goTrue('password',{email,password})
  const delegated=await goTrue('password',{email,password})
  assert.equal(app.user.id,delegated.user.id)
  assert.notEqual(app.refresh_token,delegated.refresh_token)
  const owner=app.user.id
  const dir=mkdtempSync(home+'/https-')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1',
    '-keyout',dir+'/key.pem','-out',dir+'/cert.pem'],{stdio:'ignore'})
  const cert=readFileSync(dir+'/cert.pem')
  const verifySession=verifySupabaseUser({projectUrl:upstream.href,publishableKey})
  let ticks=Date.now()
  let rotations=0
  const brokerConfig={
    path:dir+'/delegation.sqlite',key:randomBytes(32),now:()=>ticks,
    // Test-only verifier accepts the independently signed local password session.
    // Production must additionally require the dedicated OAuth client claim.
    verifyGrant:token=>verifySession(new Request('https://prh.internal',{headers:{authorization:'Bearer '+token}})),
    refreshGrant:async refresh_token=>{
      rotations++
      const fresh=await goTrue('refresh_token',{refresh_token})
      return {accessToken:fresh.access_token,refreshToken:fresh.refresh_token,expiresAt:fresh.expires_at*1000}
    },
  }
  let broker=createDelegationBroker(brokerConfig)
  await broker.bind(owner,{accessToken:delegated.access_token,refreshToken:delegated.refresh_token,expiresAt:ticks+60_000})
  assert.equal(readFileSync(brokerConfig.path).includes(Buffer.from(delegated.refresh_token)),false)
  broker.close()
  broker=createDelegationBroker(brokerConfig)
  const repo=createAssistantRepository(dir+'/connections.sqlite')
  const access=createAssistantAccess(repo)
  const store=createSupabaseResourceStore({projectUrl:upstream.href,publishableKey,receiptPath:dir+'/receipts.sqlite',
    userAccessToken:broker.userAccessToken})
  const server=createAssistantHttpsServer({key:readFileSync(dir+'/key.pem'),cert,
    management:createAssistantManagementApi({verifySession,access,allowedOrigins:new Set()}),
    assistant:createPrhGptApi({authorize:access.authorize,store})})
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
  const port=server.address().port
  const call=(path, token, method='GET',body)=>new Promise((resolve,reject)=>{
    const req=httpsRequest({hostname:'127.0.0.1',port,path,method,ca:cert,
      headers:{'content-type':'application/json',authorization:'Bearer '+token}},res=>{
        let text='';res.setEncoding('utf8');res.on('data',value=>{text+=value})
        res.on('end',()=>resolve({status:res.statusCode,body:text?JSON.parse(text):null}))
      })
    req.on('error',reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
  const path='/v1/account/assistant-connections'
  try {
    const category=await fetch(new URL('/rest/v1/categories',upstream),{
      method:'POST',headers:{...baseHeaders,authorization:'Bearer '+app.access_token,prefer:'return=representation'},
      body:JSON.stringify({name:'HTTPS 测试分类'}),
    })
    assert.equal(category.status,201)
    const [{id:categoryId}]=await category.json()
    const response=await call(path,app.access_token,'POST',{name:'HTTPS 测试助手',scopes:['resources:create','categories:read']})
    assert.equal(response.status,201)
    const {id,token}=response.body
    const appJwt=app.access_token
    app=null
    ticks+=51_000
    const input={requestId:randomUUID(),url:'https://example.test/https-prh',title:'HTTPS 隔离资源',categoryId}
    const first=await call('/v1/resources',token,'POST',input)
    assert.equal(first.status,201)
    const again=await call('/v1/resources',token,'POST',input)
    assert.equal(again.status,200)
    assert.equal(again.body.id,first.body.id)
    assert.equal(rotations,1)
    assert.equal((await call(path+'/'+id,appJwt,'DELETE')).status,204)
    assert.equal((await call('/v1/resources',token,'POST',{...input,requestId:randomUUID()})).status,401)
    console.log('PASS trusted loopback TLS, real separate Auth session refresh after broker restart, save once, revoke')
  } finally {
    await new Promise(resolve=>server.close(resolve))
    store.close();repo.close();broker.close()
  }
})
