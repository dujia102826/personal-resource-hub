import { createServer } from 'node:https'
import { Readable } from 'node:stream'

export function createAssistantHttpsServer({ key, cert, management, assistant }) {
  return createServer({ key, cert, minVersion: 'TLSv1.2', requestTimeout: 15_000 }, async (req, res) => {
    try {
      const path = new URL(req.url, 'https://prh.internal')
      if (path.origin !== 'https://prh.internal') {
        res.writeHead(400).end()
        return
      }
      const isManagement = path.pathname === '/v1/account/assistant-connections' ||
        path.pathname.startsWith('/v1/account/assistant-connections/')
      const hasBody = !['GET', 'HEAD'].includes(req.method)
      const request = new Request(path, {
        method: req.method, headers: req.headers,
        ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}),
      })
      const response = await (isManagement ? management : assistant)(request)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (!response.body) res.end()
      else Readable.fromWeb(response.body).on('error', () => res.destroy()).pipe(res)
    } catch {
      if (res.headersSent) res.destroy()
      else res.writeHead(500, { 'content-type':'application/json', 'cache-control':'no-store' })
        .end(JSON.stringify({error:'request_failed'}))
    }
  })
}
