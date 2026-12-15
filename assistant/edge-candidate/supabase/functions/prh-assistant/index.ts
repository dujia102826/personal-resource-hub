import { createEdgeHandler } from './handler.mjs'

Deno.serve(createEdgeHandler({
  projectUrl: Deno.env.get('SUPABASE_URL'),
  publishableKey: Deno.env.get('PRH_PUBLISHABLE_KEY'),
  oauthClientId: Deno.env.get('PRH_GPT_OAUTH_CLIENT_ID'),
}))
