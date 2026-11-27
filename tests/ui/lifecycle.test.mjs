const BASE = 'http://127.0.0.1:9222'
const APP = 'http://127.0.0.1:5174/tests/ui/harness.html'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const waitFor = async (predicate, timeout = 3000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await predicate()) return true
    await sleep(25)
  }
  return false
}
const results = []
const errors = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const list = await (await fetch(`${BASE}/json/list`)).json()
const page = list.find((t) => t.type === 'page')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((r) => (ws.onopen = r))
let seq = 0
const pending = new Map()
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data)
  if (msg.id && pending.has(msg.id)) {
    const p = pending.get(msg.id)
    pending.delete(msg.id)
    if (msg.error) p.reject(new Error(JSON.stringify(msg.error)))
    else p.resolve(msg.result)
    return
  }
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(msg.params.type)) {
    errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception')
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
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description)
  return r.result.value
}
const clickText = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button, a')].find(
      (node) => node.offsetParent !== null && node.textContent.trim() === ${JSON.stringify(label)},
    );
    if (!el) return false;
    el.click();
    return true;
  })()`)
const clickAria = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button[aria-label]')].find(
      (node) => node.getAttribute('aria-label') === ${JSON.stringify(label)},
    );
    if (!el) return false;
    el.click();
    return true;
  })()`)
const setInput = (selector, value) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
const setMode = (mode) => evaluate(`window.__harness.setMode(${JSON.stringify(mode)})`)
const getCalls = () => evaluate('window.__harness.calls')
const storageKeys = () => evaluate('Object.keys(sessionStorage)')

async function reload(url = APP) {
  await send('Page.navigate', { url })
  for (let i = 0; i < 40; i++) {
    await sleep(100)
    if (await evaluate("Boolean(document.querySelector('[role=dialog]'))")) return
  }
}

async function fillAndSubmit(title = 'Lifecycle Resource') {
  await setInput('#resource-title', title)
  await setInput('#resource-url', 'https://example.test/lifecycle')
  await clickText('保存资源')
  await sleep(150)
}

await send('Runtime.enable')
await send('Page.enable')
// headless 页面默认没有焦点，focus() 不派发 focus 事件；开启焦点模拟贴近真实浏览器，
// 这样弹窗的 focusin / focusout 焦点收口逻辑才能被真实覆盖
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await reload()

// 1-4: submit hold, all close entries blocked.
let dialogOpen = await evaluate("Boolean(document.querySelector('[role=dialog]'))")
check('提交前弹窗打开', dialogOpen)
await fillAndSubmit()
check('提交中取消按钮禁用', await evaluate("document.querySelector('button[type=button]')?.disabled === true || [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '取消' && b.disabled)"))
await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
await sleep(100)
check('提交中 Esc 不关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))
await evaluate("document.querySelector('[role=presentation]')?.click()")
await sleep(100)
check('提交中遮罩不关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))
await clickAria('关闭弹窗')
await sleep(100)
check('提交中 X 不关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))
await evaluate('window.__harness.resolve()')
await sleep(200)
check('提交成功后关闭', await evaluate("!document.querySelector('[role=dialog]')"))

// 5-6: ambiguous error, confirm close, uncertain state.
await reload()
await evaluate("sessionStorage.clear(); window.confirm = () => false")
await setMode('ambiguous')
await fillAndSubmit('Pending Original')
await sleep(200)
check('不确定状态显示提示', (await evaluate("document.body.innerText")).includes('上次提交结果尚未确认'))
check('不确定状态表单冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
const pendingKeys = await storageKeys()
check('不确定状态保存 sessionStorage', pendingKeys.some((key) => key.startsWith('prh:pending-resource-create:v1:')))
await clickAria('关闭弹窗')
await sleep(150)
check('confirm=false 时不关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))
await evaluate('window.confirm = () => true')
await clickAria('关闭弹窗')
await sleep(200)
check('confirm=true 时关闭并清理', await evaluate("!document.querySelector('[role=dialog]') && Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

// 7-9: restore, exact requestId/payload, success clears.
await reload()
await evaluate('sessionStorage.clear()')
await setMode('ambiguous')
await fillAndSubmit('Restore Original')
await sleep(200)
const stored = await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()")
await reload()
check('刷新后恢复待确认记录', (await evaluate("document.body.innerText")).includes('上次提交结果尚未确认'))
check('刷新后恢复原始标题', await evaluate("document.querySelector('#resource-title')?.value === 'Restore Original'"))
await setMode('resolve')
await clickText('保存资源')
await sleep(250)
const calls = await getCalls()
check('重试复用原 requestId', calls.length === 1 && calls[0].requestId === stored?.requestId, JSON.stringify(calls))
check('重试复用原始 payload', calls[0]?.payload?.title === 'Restore Original')
check('成功后清理 sessionStorage', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

// 10: corrupt record blocks new request.
await reload()
await evaluate("sessionStorage.clear(); sessionStorage.setItem('prh:pending-resource-create:v1:user-a', '{broken')")
await reload()
check('损坏记录显示提示', (await evaluate('document.body.innerText')).includes('损坏'))
check('损坏记录阻止提交', await evaluate("document.querySelector('button[type=submit]')?.disabled === true"))
check('损坏记录下无新请求', (await getCalls()).length === 0)

// 11: expired record is retained, can be retried with original id/payload.
await reload()
await evaluate("sessionStorage.clear(); const k='prh:pending-resource-create:v1:user-a'; sessionStorage.setItem(k, JSON.stringify({version:1,userId:'user-a',requestId:'11111111-1111-4111-8111-111111111111',payload:{title:'Expired Original',url:'https://example.test/old',type:'article',description:'',categoryId:null,tags:[],note:''},createdAt:Date.now()-25*60*60*1000}))")
await reload()
check('过期记录显示保留提示', (await evaluate('document.body.innerText')).includes('仍保留原请求'))
check('过期记录仍冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
check('过期记录未被自动删除', await evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('prh:pending-resource-create:v1:user-a'))"))
await setMode('resolve')
await clickText('保存资源')
await sleep(250)
const expiredCalls = await getCalls()
check('过期记录重试使用原 requestId', expiredCalls.at(-1)?.requestId === '11111111-1111-4111-8111-111111111111')
check('过期记录重试使用原 payload', expiredCalls.at(-1)?.payload?.title === 'Expired Original')
check('过期记录成功后清理', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

// M-1: once uncertain, a later 42501 / 23503 / PT409 must keep pending/frozen.
await reload()
await evaluate('sessionStorage.clear()')
await setMode('ambiguous')
await fillAndSubmit('M1 Retry')
await sleep(200)
const m1Before = await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()")
const m1CallsBefore = await getCalls()
for (const [mode, expected] of [['def-42501', '没有权限'], ['def-23503', '分类不存在'], ['pt409', '不同内容']]) {
  await setMode(mode)
  await clickText('保存资源')
  await sleep(200)
  const text = await evaluate('document.body.innerText')
  check(`M-1 ${mode} 显示错误`, text.includes(expected))
  check(`M-1 ${mode} 保持冻结`, await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
  check(`M-1 ${mode} 保留 sessionStorage`, await evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('prh:pending-resource-create:v1:'))"))
  const callsAfter = await getCalls()
  check(`M-1 ${mode} 复用原 requestId`, callsAfter.at(-1)?.requestId === m1CallsBefore[0]?.requestId)
  check(`M-1 ${mode} 保留原 payload`, callsAfter.at(-1)?.payload?.title === 'M1 Retry')
}
const m1After = await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()")
check('M-1 pending requestId 不变', m1After?.requestId === m1Before?.requestId)
await reload()
check('M-1 刷新后仍恢复待确认请求', (await evaluate('document.body.innerText')).includes('上次提交结果尚未确认'))
check('M-1 刷新后仍恢复原 payload', await evaluate("document.querySelector('#resource-title')?.value === 'M1 Retry'"))
check('M-1 刷新后仍冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))

// F3: switch A -> B during the same page/mount, then A resumes its own pending request.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('ambiguous')
await fillAndSubmit('A Isolated')
await sleep(200)
const aCalls = await getCalls()
const aStored = await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:user-a')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()")
await evaluate("window.__harness.setUser('user-b')")
await sleep(100)
check('F3 B 表单不显示 A 标题', await evaluate("document.querySelector('#resource-title')?.value !== 'A Isolated'"))
check('F3 B 表单不冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === false"))
await setMode('resolve')
await fillAndSubmit('B Isolated')
await sleep(200)
const bCalls = await getCalls()
check('F3 B 使用 B 的 userId', bCalls.at(-1)?.userId === 'user-b')
check('F3 B 使用独立 requestId', bCalls.at(-1)?.requestId !== aCalls[0]?.requestId)
await evaluate("window.__harness.setUser('user-a')")
await sleep(100)
await clickText('reopen')
await sleep(200)
check('F3 A 重新登录恢复原 pending', (await evaluate('document.body.innerText')).includes('上次提交结果尚未确认'))
check('F3 A 恢复原标题', await evaluate("document.querySelector('#resource-title')?.value === 'A Isolated'"), await evaluate("document.querySelector('#resource-title')?.value ?? 'NO_INPUT'"))
check('F3 A pending requestId 未变', (await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:user-a')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()"))?.requestId === aStored?.requestId)

// F3: old A request resolving after B is active must not close B.
await reload()
await evaluate('sessionStorage.clear()')
await setMode('hold')
await fillAndSubmit('Old A Request')
await sleep(100)
await evaluate("window.__harness.setUser('user-b')")
await sleep(100)
await evaluate('window.__harness.resolve()')
await sleep(200)
check('F3 A 旧请求返回不关闭 B', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))

// F4: unavailable secure crypto shows an error and sends no request.
await evaluate('sessionStorage.clear()')
await reload()
await evaluate("document.querySelector('#disable-crypto').click()")
await setMode('resolve')
await fillAndSubmit('No Crypto')
await sleep(150)
check('F4 安全 API 不可用显示错误', (await evaluate('document.body.innerText')).includes('安全随机数'))
check('F4 安全 API 不可用不发送请求', (await getCalls()).length === 0)
check('F4 安全 API 不可用弹窗仍打开', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))

// 12: A pending record is not restored for B.
await reload()
await evaluate("sessionStorage.clear()")
await setMode('ambiguous')
await fillAndSubmit('A Pending')
await sleep(200)
await reload(APP + '?user=user-b')
check('B 不恢复 A 的待确认请求', !(await evaluate('document.body.innerText')).includes('上次提交结果尚未确认'))
check('B 表单未被 A 的记录冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === false"))
await evaluate('sessionStorage.clear()')

// Storage unavailable: initial read failure must block creation, and recheck must work after recovery.
const storageScript = await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__origStorageGet = Storage.prototype.getItem;
    Storage.prototype.getItem = function (...args) {
      if (this === window.sessionStorage) throw new Error('storage blocked');
      return window.__origStorageGet.apply(this, args);
    };`,
})
await reload()
check('存储不可用显示提示', (await evaluate('document.body.innerText')).includes('浏览器存储不可用'))
check('存储不可用阻止提交', await evaluate("document.querySelector('button[type=submit]')?.disabled === true"))
check('存储不可用不发起请求', (await getCalls()).length === 0)
await clickText('重新检查存储')
await sleep(150)
check('存储仍不可用时保持阻止', (await evaluate('document.body.innerText')).includes('浏览器存储不可用'))
await evaluate('Storage.prototype.getItem = window.__origStorageGet')
await clickText('重新检查存储')
await sleep(150)
check('存储恢复后可重新检查并允许创建', await evaluate("document.querySelector('button[type=submit]')?.disabled === false"))
await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: storageScript.identifier })

// Clear failure: abandon must retain protection and report failure.
await reload()
await evaluate('sessionStorage.clear()')
await setMode('ambiguous')
await fillAndSubmit('Clear Failure')
await sleep(200)
await evaluate("window.__origStorageRemove = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('remove blocked') }; window.confirm = () => true")
await clickAria('关闭弹窗')
await sleep(150)
check('清理失败时弹窗不关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))
check('清理失败时显示提示', (await evaluate('document.body.innerText')).includes('清理失败'))
check('清理失败时记录仍保留', await evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('prh:pending-resource-create:v1:'))"))
await evaluate('Storage.prototype.removeItem = window.__origStorageRemove')
await clickAria('关闭弹窗')
await sleep(150)
check('清理恢复后可以关闭', await evaluate("!document.querySelector('[role=dialog]')"))

// 3H: preflight persistence must complete before onSubmit.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('resolve')
await evaluate("window.__origSetItem = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new Error('set blocked') }")
await fillAndSubmit('Preflight Set Fail')
await sleep(150)
check('3H setItem 失败不调用 onSubmit', (await getCalls()).length === 0)
check('3H setItem 失败显示错误', (await evaluate('document.body.innerText')).includes('保存失败'))
await evaluate('Storage.prototype.setItem = window.__origSetItem')
await clickText('保存资源')
await sleep(200)
check('3H 存储恢复后重试成功', (await getCalls()).length === 1)
check('3H 预检成功后清理记录', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

// 3H: setItem succeeds but readback fails; must not call onSubmit.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('resolve')
await evaluate("window.__origGetItem = Storage.prototype.getItem; Storage.prototype.getItem = function (key) { if (String(key).startsWith('prh:pending-resource-create')) return 'tampered'; return window.__origGetItem.call(this, key) }")
await fillAndSubmit('Preflight Readback Fail')
await sleep(150)
check('3H 读回校验失败不调用 onSubmit', (await getCalls()).length === 0)
await evaluate('Storage.prototype.getItem = window.__origGetItem')
await clickText('保存资源')
await sleep(200)
check('3H 读回恢复后重试成功', (await getCalls()).length === 1)

// 3H: definite failure + cleanup failure must keep frozen and offer safe cleanup.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('definitive')
await evaluate("window.__origRemoveItem = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('remove blocked') }; window.confirm = () => true")
await fillAndSubmit('Cleanup Guard')
await sleep(200)
check('3H 确定失败清理失败保持冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
check('3H 确定失败清理失败显示提示', (await evaluate('document.body.innerText')).includes('清理失败'))
check('3H 确定失败清理失败不发起第二次请求', (await getCalls()).length === 1)
check('3H 清理失败记录仍在', await evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('prh:pending-resource-create:v1:'))"))
await evaluate('Storage.prototype.removeItem = window.__origRemoveItem')
await clickText('重新清理待确认记录')
await sleep(150)
check('3H 重新清理成功后解冻', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === false"))
check('3H 重新清理成功后记录清理', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

// 3I: cleanup success resets requestId for the next create.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('definitive')
await fillAndSubmit('First Definite')
await sleep(200)
const firstDefiniteCalls = await getCalls()
check('3I 确定失败清理成功后解冻', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === false"))
check('3I 确定失败清理成功后 pending 清理', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))
await setMode('resolve')
await clickText('保存资源')
await sleep(250)
const secondDefiniteCalls = await getCalls()
check('3I 下一次创建使用新 requestId', secondDefiniteCalls.at(-1)?.requestId !== firstDefiniteCalls[0]?.requestId)

// 3I: abandon cleanup success then new create uses a new requestId.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('ambiguous')
await fillAndSubmit('Abandon Me')
await sleep(200)
const abandonId = (await getCalls())[0]?.requestId
await evaluate('window.confirm = () => true')
await clickAria('关闭弹窗')
await sleep(150)
await clickText('reopen')
await sleep(150)
await setMode('resolve')
await fillAndSubmit('After Abandon')
await sleep(250)
const afterAbandonCalls = await getCalls()
check('3I 放弃成功后新 requestId 不同', afterAbandonCalls.at(-1)?.requestId !== abandonId)

// 3I: success + cleanup failure freezes and does not submit again.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('resolve')
await evaluate("window.__origRemoveItem2 = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('remove blocked') }; window.confirm = () => true")
await fillAndSubmit('Success Cleanup Fail')
await sleep(200)
const successCalls = await getCalls()
check('3I 成功 + 清理失败不误报失败', (await evaluate('document.body.innerText')).includes('资源已成功创建'))
check('3I 成功 + 清理失败保持冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
check('3I 成功 + 清理失败禁用提交', await evaluate("document.querySelector('button[type=submit]')?.disabled === true"))
check('3I 成功 + 清理失败只调用一次 onSubmit', successCalls.length === 1)
check('3I 成功 + 清理失败保留本地记录', await evaluate("Object.keys(sessionStorage).some((k) => k.startsWith('prh:pending-resource-create:v1:'))"))
await evaluate('Storage.prototype.removeItem = window.__origRemoveItem2')
await clickText('重新清理本地记录')
await sleep(150)
check('3I 成功 + 重新清理成功关闭', await evaluate("!document.querySelector('[role=dialog]')"))
check('3I 成功 + 重新清理成功不重复提交', (await getCalls()).length === 1)

// 3J closed loop: success -> cleanup failure -> refresh -> same id retry -> cleanup.
await evaluate('sessionStorage.clear()')
await reload()
await setMode('resolve')
await evaluate("window.__origRemoveForLoop = Storage.prototype.removeItem; Storage.prototype.removeItem = function () { throw new Error('remove blocked') }; window.confirm = () => true")
await fillAndSubmit('Loop Original')
await waitFor(() => evaluate("document.body.innerText.includes('资源已成功创建')"))
const loopFirstCalls = await getCalls()
const loopFirstId = loopFirstCalls[0]?.requestId
check('3J 闭环首次成功创建', loopFirstCalls.length === 1)
check('3J 闭环清理失败保持冻结', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
check('3J 闭环清理失败禁止提交', await evaluate("document.querySelector('button[type=submit]')?.disabled === true"))
await reload()
await waitFor(() => evaluate("document.body.innerText.includes('上次提交结果尚未确认')"))
check('3J 刷新恢复 pending', (await evaluate('document.body.innerText')).includes('上次提交结果尚未确认'))
check('3J 刷新恢复原 payload', await evaluate("document.querySelector('#resource-title')?.value === 'Loop Original'"))
const loopRestored = await evaluate("(() => { const k=Object.keys(sessionStorage).find(k=>k.startsWith('prh:pending-resource-create:v1:user-a')); return k ? JSON.parse(sessionStorage.getItem(k)) : null })()")
check('3J 刷新恢复原 requestId', loopRestored?.requestId === loopFirstId)
await setMode('resolve')
await clickText('保存资源')
await waitFor(() => evaluate("!document.querySelector('[role=dialog]')"))
const loopRetryCalls = await getCalls()
check('3J 重试使用原 requestId', loopRetryCalls.length === 1 && loopRetryCalls[0]?.requestId === loopFirstId)
check('3J 重试使用原 payload', loopRetryCalls[0]?.payload?.title === 'Loop Original')
check('3J 最终清理成功', await evaluate("Object.keys(sessionStorage).every((k) => !k.startsWith('prh:pending-resource-create:v1:'))"))

await evaluate('sessionStorage.clear()')
await reload()
await setMode('ambiguous')
await fillAndSubmit('Pending Focus')
await waitFor(() => evaluate("document.body.innerText.includes('上次提交结果尚未确认')"))
await sleep(120)

check('3M 待确认状态冻结表单', await evaluate("document.querySelector('#resource-title')?.matches(':disabled') === true"))
check(
  '3M 待确认状态表单控件全部禁用（disabled fieldset）',
  await evaluate(`(() => {
    const fieldset = document.querySelector('#add-resource-form fieldset');
    if (!fieldset) return false;
    const controls = [...fieldset.querySelectorAll('input, select, textarea, button')];
    return controls.length > 0 && controls.every((node) => node.matches(':disabled'));
  })()`),
)

const pendingFocus = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  const active = document.activeElement;
  return {
    inside: dialog ? dialog.contains(active) : false,
    tag: active?.tagName ?? null,
    label: active?.getAttribute('aria-label') ?? (active?.textContent ?? '').trim().slice(0, 12),
    disabled: active && typeof active.matches === 'function' ? active.matches(':disabled') : null,
  };
})()`)
check('3M 待确认状态下焦点仍在弹窗内', pendingFocus.inside === true, JSON.stringify(pendingFocus))
check('3M 待确认状态下焦点不在禁用控件上', pendingFocus.disabled === false, JSON.stringify(pendingFocus))

await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))")
await sleep(80)
const pendingTab = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  const active = document.activeElement;
  return {
    inside: dialog ? dialog.contains(active) : false,
    disabled: active && typeof active.matches === 'function' ? active.matches(':disabled') : null,
    label: active?.getAttribute('aria-label') ?? (active?.textContent ?? '').trim().slice(0, 12),
  };
})()`)
check(
  '3M 待确认状态下 Tab 焦点留在弹窗内且跳过禁用控件',
  pendingTab.inside === true && pendingTab.disabled === false,
  JSON.stringify(pendingTab),
)

await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))")
await sleep(80)
const pendingShiftTab = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  const active = document.activeElement;
  return {
    inside: dialog ? dialog.contains(active) : false,
    disabled: active && typeof active.matches === 'function' ? active.matches(':disabled') : null,
  };
})()`)
check(
  '3M 待确认状态下 Shift+Tab 循环仍留在弹窗内',
  pendingShiftTab.inside === true && pendingShiftTab.disabled === false,
  JSON.stringify(pendingShiftTab),
)

await evaluate("document.querySelector('#resource-title')?.focus()")
await sleep(60)
check(
  '3M 直接聚焦被禁用字段不会把焦点带出弹窗',
  await evaluate(`(() => {
    const dialog = document.querySelector('[role=dialog]');
    const active = document.activeElement;
    return Boolean(dialog) && dialog.contains(active) && active.id !== 'resource-title';
  })()`),
)

await evaluate('window.confirm = () => false')
await evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
await sleep(100)
check('3M 待确认状态下 Esc 需确认后才关闭', await evaluate("Boolean(document.querySelector('[role=dialog]'))"))

// 3N: visibility:hidden / collapse 的元素不进入焦点循环
await evaluate('sessionStorage.clear()')
await reload()
const probes = await evaluate(`(() => {
  const surface = document.querySelector('[role=dialog]');
  const footer = surface.querySelector('[data-modal-footer]');
  const make = (id, visibility) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.textContent = id;
    button.style.visibility = visibility;
    footer.appendChild(button);
    return button;
  };
  const hidden = make('hidden-focus-probe', 'hidden');
  const collapse = make('collapse-focus-probe', 'collapse');
  return {
    hiddenRects: hidden.getClientRects().length,
    collapseRects: collapse.getClientRects().length,
    hiddenVisibility: getComputedStyle(hidden).visibility,
    collapseVisibility: getComputedStyle(collapse).visibility,
  };
})()`)
check(
  '3N visibility:hidden 探针仍有布局盒（布局判断不足以排除）',
  probes.hiddenRects > 0 && probes.hiddenVisibility === 'hidden',
  JSON.stringify(probes),
)
check(
  '3N visibility:collapse 探针计算值为隐藏语义',
  ['collapse', 'hidden'].includes(probes.collapseVisibility),
  JSON.stringify(probes),
)

const hiddenProbeResult = await evaluate(`(() => {
  const surface = document.querySelector('[role=dialog]');
  const visibleButtons = [...surface.querySelectorAll('button')].filter(
    (node) => getComputedStyle(node).visibility === 'visible' && !node.matches(':disabled'),
  );
  const lastVisible = visibleButtons.at(-1);
  lastVisible.focus();
  const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  lastVisible.dispatchEvent(event);
  const active = document.activeElement;
  return {
    lastVisibleLabel: lastVisible.textContent.trim(),
    defaultPrevented: event.defaultPrevented,
    activeLabel: active.getAttribute('aria-label') ?? active.textContent.trim().slice(0, 12),
    activeIsProbe: /focus-probe/.test(active.id ?? ''),
  };
})()`)
check(
  '3N 末尾可见元素上的 Tab 被拦截并回卷（隐藏探针未被当作末元素）',
  hiddenProbeResult.defaultPrevented === true && hiddenProbeResult.activeIsProbe === false,
  JSON.stringify(hiddenProbeResult),
)

// 隐藏探针存在时，连续多次回卷都必须发生在真实末元素（保存资源）上，
// 说明隐藏探针从未被当作末元素或首个元素
const repeatWrap = await evaluate(`(() => {
  const surface = document.querySelector('[role=dialog]');
  const visibleButtons = [...surface.querySelectorAll('button')].filter(
    (node) => getComputedStyle(node).visibility === 'visible' && !node.matches(':disabled'),
  );
  const lastVisible = visibleButtons.at(-1);
  const rounds = [];
  for (let i = 0; i < 3; i += 1) {
    lastVisible.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    lastVisible.dispatchEvent(event);
    rounds.push({
      prevented: event.defaultPrevented,
      active: document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 12),
      activeIsProbe: /focus-probe/.test(document.activeElement.id ?? ''),
    });
  }
  return { lastVisibleLabel: lastVisible.textContent.trim(), rounds };
})()`)
check(
  '3N 对照：隐藏探针存在时连续 3 次回卷都落在真实首个控件',
  repeatWrap.rounds.length === 3 &&
    repeatWrap.rounds.every((round) => round.prevented === true && round.activeIsProbe === false && round.active === '关闭弹窗'),
  JSON.stringify(repeatWrap),
)

const probeSweep = await evaluate(`(() => {
  const surface = document.querySelector('[role=dialog]');
  [...surface.querySelectorAll('[id$="-focus-probe"]')].forEach((node) => node.remove());
  const first = surface.querySelector('[aria-label="关闭弹窗"]');
  first.focus();
  const visited = [];
  for (let i = 0; i < 8; i += 1) {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: i % 2 === 1, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    visited.push(document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.textContent.trim().slice(0, 12));
  }
  return { visited, probesRemoved: !document.querySelector('[id$="-focus-probe"]') };
})()`)
check(
  '3N 清理探针后 Tab/Shift+Tab 循环只落在真实控件上',
  probeSweep.probesRemoved === true && probeSweep.visited.every((item) => item && item !== 'BODY'),
  JSON.stringify(probeSweep.visited),
)

console.log('console errors:', errors.length)
for (const err of errors) console.log('  -', err)
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
ws.close()
process.exit(failed.length === 0 && errors.length === 0 ? 0 : 1)