import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPrhGptApi } from './api.mjs'

const mine='9c1c8213-28c0-4d95-8dc5-a74d53da30c2'
const other='69a71421-6175-4583-8f16-b1ffc558a06f'
const myResource='e53d87ea-e0e6-4d4f-be65-68123cacc372'
const requestId='9edf3c0e-8941-4137-81ed-55a7615686eb'

function fixture() {
  const allScopes=['categories:read','resources:create','resources:organize:preview']
  const receipts=new Map()
  const api=createPrhGptApi({
    authorize(request) {
      const token=request.headers.get('authorization')
      if(token==='Bearer synthetic-save')return {userId:'A',scopes:allScopes}
      if(token==='Bearer synthetic-read')return {userId:'A',scopes:['categories:read']}
      return null
    },
    store:{
      listCategories:async user => [{id:user==='A'?mine:other,name:'开发',private:'hidden'}],
      listUncategorized:async () => [{id:myResource,title:'示例',url:'https://example.test',type:'website',note:'private'}],
      ownsCategory:async (user,id) => user==='A'&&id===mine,
      previewOrganization:async (user,rows)=>user==='A'&&rows.every(x=>x.resourceId===myResource&&x.categoryId===mine)?rows:null,
      async createOnce(user,input) {
        const key=user+input.requestId
        const data=JSON.stringify(input)
        const prior=receipts.get(key)
        if(prior && prior!==data)return {status:'conflict'}
        receipts.set(key,data)
        return {id:myResource,categoryId:input.categoryId,status:prior?'existing':'created'}
      },
    },
  })
  const send=(path,body,token='synthetic-save')=>api(new Request('http://localhost'+path,{
    method:body?'POST':'GET',
    headers:{'content-type':'application/json',authorization:'Bearer '+token},
    body:body?JSON.stringify(body):undefined,
  }))
  return {send,receipts}
}
const item={requestId,url:'https://example.test/guide',title:'开发资料',categoryId:mine}
test('requires authenticated, scoped integration access',async()=>{
  const {send,receipts}=fixture()
  assert.equal((await send('/v1/resources',item,'wrong')).status,401)
  assert.equal((await send('/v1/resources',item,'synthetic-read')).status,403)
  assert.equal(receipts.size,0)
})
test('saves under an owned category, deduplicates identical retries, and rejects conflicting retries',async()=>{
  const {send,receipts}=fixture()
  const responses=await Promise.all([send('/v1/resources',item),send('/v1/resources',item)])
  assert.deepEqual(responses.map(x=>x.status).sort(),[200,201])
  assert.equal((await send('/v1/resources',{...item,title:'changed'})).status,409)
  assert.equal(receipts.size,1)
})
test('rejects foreign categories, forged user IDs, and unsafe protocols',async()=>{
  const {send,receipts}=fixture()
  assert.equal((await send('/v1/resources',{...item,categoryId:other})).status,422)
  assert.equal((await send('/v1/resources',{...item,userId:'B'})).status,400)
  assert.equal((await send('/v1/resources',{...item,url:'javascript:alert(1)'})).status,400)
  assert.equal(receipts.size,0)
})
test('returns only the exposed fields and previews owned changes without writes',async()=>{
  const {send,receipts}=fixture()
  assert.deepEqual(await (await send('/v1/categories')).json(),{categories:[{id:mine,name:'开发'}]})
  const data=await (await send('/v1/resources/uncategorized')).json()
  assert.ok(!('note' in data.resources[0]))
  assert.equal((await send('/v1/organization/preview',{suggestions:[{resourceId:myResource,categoryId:mine}]})).status,200)
  assert.equal((await send('/v1/organization/preview',{suggestions:[{resourceId:myResource,categoryId:other}]})).status,422)
  assert.equal(receipts.size,0)
})
