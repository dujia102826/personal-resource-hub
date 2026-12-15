import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createEdgeHandler } from './supabase/functions/prh-assistant/handler.mjs'

const me='fdd3bc90-8c10-470b-85ec-8b9ecceabac4'
const categoryId='27b1186b-7830-4c25-9ee0-73c9a87dba1a'
const item={title:'例子',url:'https://example.test/',categoryId,requestId:'51ec7618-f24d-4d68-b72b-81caeb864743'}
const token=(client,sub=me)=>'a.'+Buffer.from(JSON.stringify({sub,role:'authenticated',client_id:client})).toString('base64url')+'.b'
function fixture(result) {
 const calls=[]
 const api=createEdgeHandler({projectUrl:'https://fixture.example.test',publishableKey:'sb_publishable_fixture',
   oauthClientId:'prh-gpt',fetcher:async (url,opts)=>{
     calls.push({path:url.pathname,body:opts.body,auth:opts.headers.authorization})
     if(url.pathname==='/auth/v1/user')return Response.json({id:me,role:'authenticated'})
     if(url.pathname==='/rest/v1/categories')return Response.json([{id:categoryId,name:'开发'}])
     if(url.pathname==='/rest/v1/rpc/create_resource_v2')return result()
     throw Error('Unexpected upstream request')
   }})
 return {calls,save:(client='prh-gpt',sub=me)=>api(new Request('https://fixture.example.test/functions/v1/prh-assistant/v1/resources',{
   method:'POST',headers:{authorization:'Bearer '+token(client,sub),'content-type':'application/json'},body:JSON.stringify(item),
 }))}
}
test('forwards exactly one V2 write using the delegated user JWT and original request ID',async()=>{
 const {save,calls}=fixture(()=>Response.json({id:me,category_id:categoryId}))
 assert.equal((await save()).status,200)
 const call=calls.at(-1)
 assert.equal(call.path,'/rest/v1/rpc/create_resource_v2')
 assert.equal(call.auth,'Bearer '+token('prh-gpt'))
 assert.equal(JSON.parse(call.body).p_request_id,item.requestId)
})
test('rejects missing OAuth audience ownership and ordinary session/client mismatch before any database access',async()=>{
 const {save,calls}=fixture(()=>{throw Error('Must not write')})
 assert.equal((await save('unrelated')).status,403)
 assert.equal((await save('prh-gpt',categoryId)).status,403)
 assert.ok(calls.every(x=>x.path==='/auth/v1/user'))
})
test('missing V2 fails closed without legacy write',async()=>{
 const {save,calls}=fixture(()=>Response.json({code:'PGRST202'},{status:404}))
 const res=await save()
 assert.equal(res.status,503)
 assert.equal((await res.json()).error,'idempotent_rpc_unavailable')
 assert.deepEqual(calls.map(x=>x.path),['/auth/v1/user','/rest/v1/categories','/rest/v1/rpc/create_resource_v2'])
})
