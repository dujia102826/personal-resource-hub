import { createEdgeHandler } from './handler.mjs'

// This entry point is deliberately bound to the isolated project.
const sandbox = 'https://bidfsctpnhyfmeugnjfe.supabase.co'
const project = Deno.env.get('SUPABASE_URL')
const oauthClientId = Deno.env.get('PRH_GPT_OAUTH_CLIENT_ID')
const publishableKey = Deno.env.get('PRH_PUBLISHABLE_KEY')
const handler = project === sandbox && oauthClientId && publishableKey
  ? createEdgeHandler({ projectUrl: sandbox, publishableKey, oauthClientId })
  : null

Deno.serve(request => handler ? handler(request) : Response.json(
  { error: 'sandbox_oauth_not_configured' },
  { status: 503, headers: { 'cache-control': 'no-store' } },
))
