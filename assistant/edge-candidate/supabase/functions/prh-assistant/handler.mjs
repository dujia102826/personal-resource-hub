import { createPrhGptApi } from './api.mjs'

const scopes = ['categories:read', 'resources:create', 'resources:organize:preview']
const json = (body, status) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export function createEdgeHandler({ projectUrl, publishableKey, oauthClientId, fetcher = fetch }) {
  const project = new URL(projectUrl)
  if (project.protocol !== 'https:' || project.username || project.password ||
      !oauthClientId || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
    throw Error('Invalid PRH Edge configuration')
  }
  return async incoming => {
    const url = new URL(incoming.url)
    const prefix = url.pathname.startsWith('/functions/v1/') ? '/functions/v1/prh-assistant' : '/prh-assistant'
    if (!url.pathname.startsWith(prefix + '/v1/')) return json({error:'not_found'},404)
    const header = incoming.headers.get('authorization') ?? ''
    const match = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header)
    if (!match) return json({error:'unauthorized'},401)
    const headers = {apikey:publishableKey, authorization:header}
    let owner
    try {
      const authentication = await fetcher(new URL('/auth/v1/user',project), {
        headers,redirect:'error',signal:AbortSignal.timeout(8000),
      })
      if (authentication.status===401 || authentication.status===403) return json({error:'unauthorized'},401)
      if (!authentication.ok) return json({error:'auth_unavailable'},503)
      const user = await authentication.json()
      const encoded = match[1].split('.')[1].replaceAll('-','+').replaceAll('_','/')
      const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length/4)*4,'=')))
      if (!user.id || user.is_anonymous || user.role!=='authenticated' || claims.sub!==user.id ||
          claims.client_id!==oauthClientId || claims.role!=='authenticated') return json({error:'forbidden'},403)
      owner=user.id
    } catch { return json({error:'auth_unavailable'},503) }

    const rest=(path,params={},payload)=> {
      const target = new URL('/rest/v1/'+path,project)
      target.search = new URLSearchParams(params)
      return fetcher(target,{
        method:payload?'POST':'GET', headers:{...headers,'content-type':'application/json'},
        body:payload?JSON.stringify(payload):undefined, redirect:'error', signal:AbortSignal.timeout(10000),
      })
    }
    async function rows(table,params) {
      const response=await rest(table,params)
      if (!response.ok) throw Error('PRH read failed')
      return response.json()
    }
    const handler=createPrhGptApi({
      authorize:async()=>({userId:owner,scopes}),
      store:{
        listCategories:()=>rows('categories',{select:'id,name',order:'name.asc',limit:'200'}),
        listUncategorized:(_owner,limit)=>rows('resources',{select:'id,title,url,type',category_id:'is.null',limit:String(limit)}),
        ownsCategory:async (_owner,id)=>(await rows('categories',{select:'id',id:'eq.'+id,limit:'1'})).length===1,
        previewOrganization:async (_owner,suggestions)=>{
          const own=await rows('resources',{select:'id,title,category_id',id:'in.('+suggestions.map(i=>i.resourceId).join(',')+')'})
          const cats=await rows('categories',{select:'id,name',id:'in.('+suggestions.map(i=>i.categoryId).join(',')+')'})
          const byResource=new Map(own.map(i=>[i.id,i]))
          const byCategory=new Map(cats.map(i=>[i.id,i]))
          if(suggestions.some(i=>!byResource.has(i.resourceId)||!byCategory.has(i.categoryId)))return null
          return suggestions.map(i=>({...i,title:byResource.get(i.resourceId).title,categoryName:byCategory.get(i.categoryId).name}))
        },
        async createOnce(_owner,input) {
          const result=await rest('rpc/create_resource_v2',{},{
            p_title:input.title,p_url:input.url,p_type:input.type,p_category_id:input.categoryId,
            p_tags:input.tags,p_note:input.note,p_description:'',p_request_id:input.requestId,
          })
          if(!result.ok){
            const error=await result.json().catch(()=>({}))
            if(error.code==='PT409')return {status:'conflict'}
            if(result.status===404 && error.code==='PGRST202')return {status:'unavailable'}
            return {status:'pending'}
          }
          const resource=await result.json()
          return {status:'saved',id:resource.id,categoryId:resource.category_id}
        },
      },
    })
    const path = url.pathname.slice(prefix.length)
    return handler(new Request(new URL(path,url),incoming))
  }
}
