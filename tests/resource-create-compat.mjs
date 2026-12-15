import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
registerHooks({resolve(spec, ctx, next) {
  if (ctx.parentURL?.includes('/src/') && spec === '../lib/supabase') return next('data:text/javascript,export const requireSupabase=()=>globalThis.fixtureClient',ctx)
  if (ctx.parentURL?.includes('/src/') && spec.startsWith('.') && !spec.endsWith('.ts')) return next(spec+'.ts',ctx)
  return next(spec,ctx)
}})
const values=new Map()
Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},configurable:true})
const row={id:'b4ec9f91-85ff-4008-be26-00afcd83a8d7',title:'测试',url:'https://example.test/',type:'website',description:'',note:'',is_favorite:false,created_at:'2026-12-08T00:00:00Z',category_id:'synthetic-category',resource_tags:[{tag_id:'tag-id',tags:{id:'tag-id',name:'标签'}}]}
let rpc, readFails=false
const requests=[]
globalThis.fixtureClient={
  rpc:(name,args)=>{requests.push([name,args]);return rpc(name,args)},
  from:()=>({select:()=>({eq:(_key,id)=>({maybeSingle:async()=>{assert.equal(id,row.id);return readFails?{error:{message:'read unavailable'}}:{data:row,error:null}}})})})
}
const {createResource}=await import('../src/services/resourcesService.ts')
const input=id=>({requestId:id,title:row.title,url:row.url,type:row.type,description:'',note:'',categoryId:row.category_id,tags:['标签']})
const missing={status:404,error:{code:'PGRST202',message:'Missing v2'}}
rpc=(name)=>name==='create_resource_v2'?missing:{status:200,data:row.id,error:null}
const resource=await createResource(input('legacy-success'))
assert.deepEqual(resource.tags,['标签'])
assert.equal(resource.categoryId,row.category_id)
assert.equal(requests[0][1].p_request_id,'legacy-success')
assert.equal('p_request_id' in requests[1][1],false)
assert.deepEqual(requests[1][1].p_tags,['标签'])
assert.equal((await createResource(input('legacy-success'))).id,row.id)
assert.equal(requests.length,2)
console.log('PASS missing V2 falls back once, preserves tags/category, and replay only reads')
readFails=true
await assert.rejects(createResource(input('read-failure')), /资源已提交/)
readFails=false
assert.equal((await createResource(input('read-failure'))).id,row.id)
assert.equal(requests.length,4)
console.log('PASS committed legacy write survives read failure without sending another write')
rpc=name=>{if(name==='create_resource_v2')return missing;throw Error('transport interrupted')}
await assert.rejects(createResource(input('legacy-unknown')), /旧版接口/)
await assert.rejects(createResource(input('legacy-unknown')), /旧版接口/)
assert.equal(requests.length,6)
console.log('PASS legacy ambiguous failure prevents retransmission')
rpc=()=>({status:500,error:{code:'PGRST000',message:'unavailable'}})
await assert.rejects(createResource(input('v2-uncertain')))
assert.equal(requests.length,7)
assert.equal(requests.at(-1)[0],'create_resource_v2')
console.log('PASS uncertain V2 response never falls back')
