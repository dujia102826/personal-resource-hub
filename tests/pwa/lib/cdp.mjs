// 共享的 Chrome CDP 小工具（PWA 测试专用，与 visual 脚本保持同一套做法）
export const CDP = process.env.PWA_CDP ?? 'http://127.0.0.1:9222'
export const ORIGIN = process.env.PWA_ORIGIN ?? 'http://localhost:4173'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function connect() {
  const list = await (await fetch(`${CDP}/json/list`)).json()
  let page = list.find((t) => t.type === 'page')
  if (!page) {
    await fetch(`${CDP}/json/new?about:blank`, { method: 'PUT' })
    await sleep(400)
    page = (await (await fetch(`${CDP}/json/list`)).json()).find((t) => t.type === 'page')
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  let seq = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const entry = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)))
      else entry.resolve(message.result)
    }
  }
  const send = (method, params = {}) => {
    const id = ++seq
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails.exception?.description ?? 'eval error'
      throw new Error(`${detail}  |  expr: ${expression.replace(/\s+/g, ' ').slice(0, 160)}`)
    }
    return result.result.value
  }
  const waitFor = async (expression, timeout = 12000, label = 'condition') => {
    const start = Date.now()
    while (Date.now() - start < timeout) {
      if (await evaluate(expression)) return true
      await sleep(150)
    }
    throw new Error(`timeout waiting for ${label}`)
  }
  const navigate = async (url, wait = 900) => {
    await send('Page.navigate', { url })
    await sleep(wait)
  }
  const close = () => ws.close()
  return { send, evaluate, waitFor, navigate, close }
}

export function makeChecker() {
  const results = []
  const check = (name, ok, detail = '') => {
    results.push({ name, ok, detail })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
    return ok
  }
  const summary = () => {
    const failed = results.filter((r) => !r.ok)
    console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
    return { results, failed: failed.length }
  }
  return { check, summary, results }
}