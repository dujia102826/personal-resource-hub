import { DatabaseSync } from 'node:sqlite'

export function createSupabaseResourceStore({ projectUrl, publishableKey, userAccessToken, receiptPath, fetcher = fetch }) {
  const origin = new URL(projectUrl)
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1')) {
    throw Error('Invalid PRH backend URL')
  }
  const receipts = new DatabaseSync(receiptPath)
  receipts.exec(`CREATE TABLE IF NOT EXISTS intake_receipt (
    owner TEXT NOT NULL, request_id TEXT NOT NULL, body TEXT NOT NULL, resource_id TEXT,
    PRIMARY KEY(owner, request_id)
  )`)
  const reserve = receipts.prepare('INSERT OR IGNORE INTO intake_receipt VALUES (?, ?, ?, NULL)')
  const read = receipts.prepare('SELECT body, resource_id FROM intake_receipt WHERE owner=? AND request_id=?')
  const finish = receipts.prepare('UPDATE intake_receipt SET resource_id=? WHERE owner=? AND request_id=?')

  async function client(owner) {
    const token = await userAccessToken(owner)
    if (!token) throw Error('PRH session unavailable')
    const headers = { apikey:publishableKey, authorization:'Bearer '+token }
    const verify = await fetcher(new URL('/auth/v1/user',origin), {headers,redirect:'error'})
    if (!verify.ok || (await verify.json()).id !== owner) throw Error('PRH session does not match owner')
    return (path, params, body) => {
      const url = new URL('/rest/v1/' + path, origin)
      url.search = new URLSearchParams(params)
      return fetcher(url, { headers:{...headers, 'content-type':'application/json'}, redirect:'error',
        method:body ? 'POST' : 'GET', body:body ? JSON.stringify(body) : undefined })
    }
  }

  async function rows(owner, table, params) {
    const request = await client(owner)
    const response = await request(table,params)
    if (!response.ok) throw Error('PRH data unavailable')
    return response.json()
  }

  return {
    listCategories: owner => rows(owner,'categories',{select:'id,name',order:'name.asc',limit:'200'}),
    listUncategorized: (owner,limit) => rows(owner,'resources',{
      select:'id,title,url,type',category_id:'is.null',order:'created_at.desc',limit:String(limit),
    }),
    async ownsCategory(owner,id) {
      return (await rows(owner,'categories',{select:'id',id:'eq.'+id,limit:'1'})).length === 1
    },
    async previewOrganization(owner,suggestions) {
      const owned = await rows(owner,'resources',{select:'id,title,category_id',
        id:'in.('+suggestions.map(x=>x.resourceId).join(',')+')'})
      const categories = await rows(owner,'categories',{select:'id,name',
        id:'in.('+suggestions.map(x=>x.categoryId).join(',')+')'})
      const byResource = new Map(owned.map(x=>[x.id,x]))
      const byCategory = new Map(categories.map(x=>[x.id,x]))
      if (suggestions.some(x=>!byResource.has(x.resourceId)||!byCategory.has(x.categoryId))) return null
      return suggestions.map(x=>({...x,title:byResource.get(x.resourceId).title,
        fromCategoryId:byResource.get(x.resourceId).category_id, categoryName:byCategory.get(x.categoryId).name}))
    },
    async createOnce(owner,input) {
      const request = await client(owner)
      const encoded = JSON.stringify(input)
      if (!reserve.run(owner,input.requestId,encoded).changes) {
        const prior=read.get(owner,input.requestId)
        if(prior.body!==encoded)return {status:'conflict'}
        return prior.resource_id ? {status:'existing',id:prior.resource_id,categoryId:input.categoryId} : {status:'pending'}
      }
      const args={p_title:input.title,p_url:input.url,p_type:input.type,p_description:'',
        p_note:input.note,p_category_id:input.categoryId,p_tags:input.tags}
      const response=await request('rpc/create_resource_v2',{}, {...args,p_request_id:input.requestId})
      let saved
      if(response.ok) saved=(await response.json())?.id
      else if(response.status===404 && (await response.json()).code==='PGRST202'){
        const legacy=await request('rpc/create_resource',{},args)
        if(legacy.ok)saved=await legacy.json()
      }
      if (typeof saved!=='string' || !saved) return {status:'pending'}
      finish.run(saved,owner,input.requestId)
      return {status:'created',id:saved,categoryId:input.categoryId}
    },
    close: () => receipts.close(),
  }
}
