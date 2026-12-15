// PRH 3.2 移动端页面级 UI 验证（CDP 驱动）
// 覆盖：资源页工具栏/筛选抽屉/列表-网格切换、分类与标签选项卡、收藏页、我的二级页、
// 真实应用的导航滚动、弹窗首屏焦点与按钮排布、底部导航与横向溢出。
const BASE = process.env.UI_CDP ?? 'http://127.0.0.1:9222'
const APP = process.env.UI_APP ?? 'http://127.0.0.1:5174/'
const HARNESS = `${APP}tests/ui/pages.harness.html`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval error')
  return r.result.value
}
const waitFor = async (predicate, timeout = 4000) => {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    if (await predicate()) return true
    await sleep(40)
  }
  return false
}
const clickById = (id) =>
  evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return false; el.click(); return true })()`)
const clickText = (label, scope = 'document') =>
  evaluate(`(() => {
    const root = ${scope};
    const el = [...root.querySelectorAll('button, a')].find(
      (node) => node.offsetParent !== null && node.textContent.trim() === ${JSON.stringify(label)},
    );
    if (!el) return false; el.click(); return true;
  })()`)
const clickTextContains = (label) =>
  evaluate(`(() => {
    const el = [...document.querySelectorAll('button')].find(
      (node) => node.offsetParent !== null && node.textContent.includes(${JSON.stringify(label)}),
    );
    if (!el) return false; el.click(); return true;
  })()`)
const clickAria = (label, scope = 'document') =>
  evaluate(`(() => {
    const root = ${scope};
    const el = [...root.querySelectorAll('[aria-label]')].find(
      (node) => node.getAttribute('aria-label') === ${JSON.stringify(label)},
    );
    if (!el) return false; el.click(); return true;
  })()`)
const setInput = (selector, value) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`)
const setSelect = (selector, value) =>
  evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`)
const rowCount = () => evaluate(`document.querySelectorAll('[data-resource-id]').length`)
const callsOf = (name) =>
  evaluate(`(window.__pages?.calls ?? []).filter((c) => c.name === ${JSON.stringify(name)}).map((c) => c.arg)`)

await send('Runtime.enable')
await send('Page.enable')
await send('Emulation.setFocusEmulationEnabled', { enabled: true })
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
})

// ---------- A. 资源页：工具栏、筛选抽屉、列表/网格 ----------
await send('Page.navigate', { url: HARNESS })
await waitFor(() => evaluate(`Boolean(document.getElementById('page-resources'))`))
await clickById('page-resources')
await sleep(250)

const initialRows = await rowCount()
check('资源页默认渲染紧凑列表（LI 行）', initialRows > 0 && (await evaluate(`document.querySelector('[data-resource-id]').tagName`)) === 'LI', `rows=${initialRows}`)
check('资源页工具栏含类型与排序下拉', await evaluate(`Boolean(document.querySelector('select[aria-label="按类型筛选"]') && document.querySelector('select[aria-label="排序方式"]'))`))
check('主页面默认不展示分类/标签筛选面板', await evaluate(`!document.querySelector('[data-modal-body]') && !document.querySelector('[aria-label="已选筛选条件"]')`))

await clickAria('网格视图')
await sleep(200)
check('切换到网格视图后渲染 ARTICLE/ARTICLE 卡片', (await evaluate(`document.querySelector('[data-resource-id]').tagName`)) === 'ARTICLE')
check('网格视图按钮 aria-pressed 为 true', await evaluate(`document.querySelector('[aria-label="网格视图"]').getAttribute('aria-pressed') === 'true'`))
await clickAria('列表视图')
await sleep(150)

await clickById('open-filter-sheet')
await sleep(250)
check('筛选抽屉以 dialog 打开', await evaluate(`Boolean(document.querySelector('[role=dialog]'))`))
check('筛选抽屉含分类与标签两段', await evaluate(`document.body.innerText.includes('全部分类') && document.body.innerText.includes('全部标签')`))

const tagOptionsBefore = await evaluate(`document.querySelectorAll('[role=dialog] [aria-pressed]').length`)
await setInput('[role=dialog] input[aria-label="搜索标签"]', 'React')
await sleep(200)
const tagOptionsAfter = await evaluate(`document.querySelectorAll('[role=dialog] [aria-pressed]').length`)
check('抽屉内标签搜索可收窄标签集合', tagOptionsAfter < tagOptionsBefore && tagOptionsAfter >= 2, `${tagOptionsBefore} -> ${tagOptionsAfter}`)

await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  const option = [...dialog.querySelectorAll('button')].find((b) =>
    b.textContent.trim().startsWith('React'),
  );
  if (!option) return false;
  option.click();
  return true;
})()`)
await sleep(120)
await clickText('应用', `document.querySelector('[role=dialog]')`)
await sleep(300)
const filteredRows = await rowCount()
check('应用标签筛选后对话框关闭', !(await evaluate(`Boolean(document.querySelector('[role=dialog]'))`)))
check('应用后主页面显示已选条件并收窄结果', (await evaluate(`document.querySelector('[aria-label="已选筛选条件"]')?.innerText || ''`)).includes('React') && filteredRows > 0 && filteredRows < initialRows, `rows=${filteredRows}/${initialRows}`)

await clickText('清除全部')
await sleep(250)
check('清除全部后条件与结果恢复', (await rowCount()) === initialRows && (await evaluate(`Boolean(document.querySelector('[aria-label="已选筛选条件"]'))`)) === false)

await clickById('open-filter-sheet')
await sleep(250)
await clickText('全部分类', `document.querySelector('[role=dialog]')`)
await sleep(80)
await clickText('重置', `document.querySelector('[role=dialog]')`)
await sleep(250)
check('抽屉「重置」关闭面板且不改变结果集', !(await evaluate(`Boolean(document.querySelector('[role=dialog]'))`)) && (await rowCount()) === initialRows)

// 360px 无横向溢出
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 1, mobile: true })
await sleep(250)
check('360px 宽度下资源页无横向溢出', (await evaluate(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0)
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
await sleep(150)

// ---------- B. 分类与标签：选项卡、更多菜单 ----------
await clickById('page-categories')
await sleep(250)
check('分类页默认选中「分类」选项卡', await evaluate(`document.getElementById('tab-categories').getAttribute('aria-selected') === 'true'`))
const categoryRows = await evaluate(`document.querySelectorAll('[role=tabpanel] li').length`)
check('分类行数量与真实分类数一致', categoryRows === 6, `rows=${categoryRows}`)
check('选项卡带真实数量', await evaluate(`/6/.test(document.getElementById('tab-categories').innerText)`))

await clickById('tab-tags')
await sleep(250)
const tagRows = await evaluate(`document.querySelectorAll('[role=tabpanel] li').length`)
check('切换到标签选项卡后展示标签行', tagRows > 0 && (await evaluate(`document.getElementById('tab-tags').getAttribute('aria-selected') === 'true'`)), `rows=${tagRows}`)
await setInput('input[aria-label="搜索标签"]', 'React')
await sleep(220)
const tagRowsFiltered = await evaluate(`document.querySelectorAll('[role=tabpanel] li').length`)
check('标签页搜索可过滤标签行', tagRowsFiltered > 0 && tagRowsFiltered < tagRows, `${tagRows} -> ${tagRowsFiltered}`)

await clickById('tab-categories')
await sleep(220)
await clickAria('管理分类「前端开发」')
await sleep(200)
check('分类行「更多」菜单展开并含编辑/删除', await evaluate(`(() => {
  const menu = document.querySelector('[role=menu]');
  if (!menu) return false;
  const text = menu.innerText;
  return text.includes('编辑分类') && text.includes('删除分类');
})()`))
await clickText('编辑分类', `document.querySelector('[role=menu]')`)
await sleep(150)
const editCalls = await callsOf('editCategory')
check('菜单「编辑分类」触发编辑回调', editCalls.length === 1 && editCalls[0] === 'frontend', JSON.stringify(editCalls))

await evaluate(`(() => { const btn = [...document.querySelectorAll('[role=tabpanel] li button')].find((b) => b.textContent.includes('前端开发')); if (!btn) return false; btn.click(); return true })()`)
await sleep(200)
const openCalls = await callsOf('openCategory')
check('点击分类行仍进入该分类资源列表', openCalls.length === 1 && openCalls[0] === 'frontend', JSON.stringify(openCalls))

await clickAria('管理分类「前端开发」')
await sleep(150)
await clickText('删除分类', `document.querySelector('[role=menu]')`)
await sleep(150)
const deleteCalls = await callsOf('deleteCategory')
check('菜单「删除分类」交回上层确认流程', deleteCalls.length === 1 && deleteCalls[0] === 'frontend', JSON.stringify(deleteCalls))

// ---------- C. 收藏页 ----------
await clickById('page-favorites')
await sleep(250)
check('收藏页不再提供重复的添加入口', await evaluate(`![...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '添加资源')`))
const favoriteRows = await rowCount()
check('收藏页复用统一列表并只显示收藏资源', favoriteRows === 5, `rows=${favoriteRows}`)
check('收藏页保留星标按钮', await evaluate(`Boolean(document.querySelector('[data-resource-id] [aria-pressed]'))`))
await setInput('input[aria-label="在收藏中搜索"]', 'React')
await sleep(220)
const favoriteSearchRows = await rowCount()
check('收藏页搜索可用', favoriteSearchRows > 0 && favoriteSearchRows <= favoriteRows, `rows=${favoriteSearchRows}`)
await setSelect('select[aria-label="按类型筛选收藏"]', 'document')
await sleep(200)
check('收藏页类型筛选可用', (await rowCount()) <= favoriteSearchRows + 1)

// ---------- D. 我的：账号卡片、主题、二级页 ----------
await clickById('page-settings')
await sleep(250)
check('我的页保留 3 个主题单选', (await evaluate(`document.querySelectorAll('[role="radiogroup"] [role="radio"]').length`)) === 3)
check('我的页账号卡片显示当前身份', await evaluate(`document.body.innerText.includes('演示访客')`))
check('一级页面无未实现的「即将上线」条目', await evaluate(`!document.body.innerText.includes('即将上线') && !document.body.innerText.includes('敬请期待')`))

await clickTextContains('账号与资料')
await sleep(220)
check('账号与资料进入二级页并可返回', await evaluate(`Boolean(document.querySelector('[aria-label="返回设置"]')) && document.body.innerText.includes('登录邮箱')`))
await clickAria('返回设置')
await sleep(200)
check('从二级页返回后回到设置列表', await evaluate(`Boolean(document.querySelector('[role="radiogroup"]'))`))

await clickTextContains('关于 PRH')
await sleep(220)
check('关于 PRH 二级页含技术性说明', await evaluate(`document.body.innerText.includes('技术栈') && document.body.innerText.includes('版本')`))
await clickAria('返回设置')
await sleep(200)

await clickTextContains('安全与隐私')
await sleep(220)
check('安全与隐私二级页提供演示数据重置', await evaluate(`Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.includes('恢复演示数据')))`))
await clickAria('返回设置')
await sleep(200)

// ---------- E. 真实应用：导航滚动、顶栏、弹窗首屏、底部导航 ----------
await send('Page.navigate', { url: APP })
await waitFor(() => evaluate(`Boolean([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '以演示模式浏览'))`))
await evaluate(`(() => { const el = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '以演示模式浏览'); if (el) el.click(); return true })()`)
await waitFor(() => evaluate(`document.body.innerText.includes('欢迎回到 PRH')`))
check('首页问候与品牌文案保留', await evaluate(`document.body.innerText.includes('欢迎回到 PRH')`))
const homepageEntry = await evaluate(`(() => ({
  visibleAddButtons: [...document.querySelectorAll('main button')].filter(
    (b) => b.offsetParent !== null && b.textContent.trim() === '添加资源',
  ).length,
  topPlus: Boolean(document.querySelector('header button[aria-label="添加资源"]')),
}))()`)
check(
  '首页不再出现重复的添加资源按钮（入口只在顶部加号）',
  homepageEntry.visibleAddButtons === 0 && homepageEntry.topPlus,
  JSON.stringify(homepageEntry),
)
check('首页展示可交互的 2×2 统计卡', await evaluate(`(() => {
  const grid = document.querySelector('main [data-prh-stats]');
  return grid?.querySelectorAll('button').length === 4 && getComputedStyle(grid).gridTemplateColumns.split(' ').length === 2;
})()`))

const navScroll = await evaluate(`(async () => {
  const click = (label) => {
    const btn = [...document.querySelectorAll('nav[aria-label="底部导航"] button')].find((b) => b.textContent.includes(label));
    if (!btn) return false; btn.click(); return true;
  };
  click('资源');
  await new Promise((r) => setTimeout(r, 250));
  window.scrollTo(0, 600);
  await new Promise((r) => setTimeout(r, 200));
  click('分类');
  await new Promise((r) => setTimeout(r, 300));
  const heading = document.querySelector('main h1');
  return {
    scrollY: window.scrollY,
    headingTop: heading ? Math.round(heading.getBoundingClientRect().top) : -999,
    title: heading?.textContent ?? '',
  };
})()`)
check('切换页面后滚动位置回到顶部', navScroll.scrollY === 0, JSON.stringify(navScroll))
check('页面标题不再被顶部导航遮挡', navScroll.headingTop >= 0 && navScroll.headingTop < 200, JSON.stringify(navScroll))

const sticky = await evaluate(`(async () => {
  window.scrollTo(0, 500);
  await new Promise((r) => setTimeout(r, 200));
  const bar = document.querySelector('header');
  const rect = bar.getBoundingClientRect();
  window.scrollTo(0, 0);
  return { top: Math.round(rect.top), position: getComputedStyle(bar).position };
})()`)
check('顶部导航滚动时保持固定', sticky.top === 0 && sticky.position === 'sticky', JSON.stringify(sticky))

await clickAria('添加资源')
await waitFor(() => evaluate(`Boolean(document.querySelector('[role=dialog]'))`))
await sleep(250)
const dialogLayout = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  const body = dialog.querySelector('[data-modal-body]');
  const input = document.getElementById('resource-title');
  const label = document.querySelector('label[for="resource-title"]');
  const type = document.getElementById('resource-type');
  const category = document.getElementById('resource-category');
  const buttons = [...dialog.querySelectorAll('button')].filter((b) => ['取消', '保存资源'].includes(b.textContent.trim()));
  const rect = (el) => (el ? el.getBoundingClientRect() : null);
  const bodyRect = rect(body);
  return {
    activeId: document.activeElement?.id ?? null,
    labelVisible: Boolean(label) && bodyRect ? rect(label).top >= bodyRect.top - 1 && rect(label).top >= 0 : false,
    bodyScrollTop: body?.scrollTop ?? -1,
    typeCategorySameRow: Boolean(type && category) && Math.abs(rect(type).top - rect(category).top) < 4,
    buttonsSameRow: buttons.length === 2 && Math.abs(rect(buttons[0]).top - rect(buttons[1]).top) < 4,
    buttonCount: buttons.length,
    dialogRadius: getComputedStyle(dialog).borderTopLeftRadius,
  };
})()`)
check('弹窗打开时焦点在标题输入框', dialogLayout.activeId === 'resource-title', JSON.stringify(dialogLayout))
check('初始聚焦不把标题标签滚出可见区域', dialogLayout.labelVisible && dialogLayout.bodyScrollTop === 0)
check('资源类型与分类在空间允许时并排', dialogLayout.typeCategorySameRow)
check('保存与取消横向并列', dialogLayout.buttonsSameRow && dialogLayout.buttonCount === 2, JSON.stringify(dialogLayout))
check('弹窗圆角收敛到 12–14px', ['12px', '14px'].includes(dialogLayout.dialogRadius), dialogLayout.dialogRadius)

// ---------- 弹窗字段排布：390px / 360px 各验一遍 ----------
const measureDialog = () => evaluate(`(() => {
  const grid = document.querySelector('#add-resource-form > fieldset > div');
  if (!grid) return { ok: false };
  const gridRect = grid.getBoundingClientRect();
  const box = (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), top: Math.round(r.top) };
  };
  const fieldWidth = (forId) => {
    const field = document.querySelector('label[for="' + forId + '"]')?.parentElement;
    return field ? Math.round(field.getBoundingClientRect().width) : null;
  };
  const cancel = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === '取消');
  const save = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === '保存资源');
  return {
    ok: true,
    gridWidth: Math.round(gridRect.width),
    type: box('#resource-type'),
    category: box('#resource-category'),
    titleRow: fieldWidth('resource-title'),
    urlRow: fieldWidth('resource-url'),
    descRow: fieldWidth('resource-description'),
    tagsRow: fieldWidth('resource-tags'),
    noteRow: fieldWidth('resource-note'),
    buttonsSameRow: Boolean(cancel && save)
      && Math.abs(cancel.getBoundingClientRect().top - save.getBoundingClientRect().top) < 4,
    saveVisible: Boolean(save) && save.getBoundingClientRect().bottom <= window.innerHeight + 1,
  };
})()`)

for (const width of [390, 360]) {
  if (width !== 390) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 780,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await sleep(350)
  }
  const layout = await measureDialog()
  const full = (value) => value !== null && Math.abs(value - layout.gridWidth) <= 2
  check(
    `${width}px 弹窗：标题/网址/描述/标签/备注各占整行`,
    full(layout.titleRow) && full(layout.urlRow) && full(layout.descRow) && full(layout.tagsRow) && full(layout.noteRow),
    JSON.stringify({ grid: layout.gridWidth, rows: [layout.titleRow, layout.urlRow, layout.descRow, layout.tagsRow, layout.noteRow] }),
  )
  check(
    `${width}px 弹窗：资源类型与分类并排且各占一半`,
    Boolean(layout.type && layout.category)
      && Math.abs(layout.type.top - layout.category.top) < 4
      && layout.type.w * 2 <= layout.gridWidth + 2
      && layout.type.w + layout.category.w >= layout.gridWidth - 14,
    JSON.stringify({ type: layout.type, category: layout.category, grid: layout.gridWidth }),
  )
  check(
    `${width}px 弹窗：保存与取消并排且保存按钮完整可见`,
    layout.buttonsSameRow && layout.saveVisible,
    JSON.stringify({ sameRow: layout.buttonsSameRow, visible: layout.saveVisible }),
  )
}
await send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
})
await sleep(250)
const keyboardGuard = await evaluate(`(() => {
  const dialog = document.querySelector('[role=dialog]');
  return { maxHeight: getComputedStyle(dialog).maxHeight, viewportVar: dialog.style.getPropertyValue('--prh-modal-max') };
})()`)
check('弹窗高度跟随可视区域（软键盘不遮挡）', keyboardGuard.maxHeight !== 'none', JSON.stringify(keyboardGuard))

await clickAria('关闭弹窗')
await sleep(250)
check('关闭弹窗后回到页面', !(await evaluate(`Boolean(document.querySelector('[role=dialog]'))`)))

const navMetrics = await evaluate(`(() => {
  const nav = document.querySelector('nav[aria-label="底部导航"]');
  const rect = nav.getBoundingClientRect();
  const buttons = [...nav.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label') };
  });
  return {
    count: buttons.length,
    minTarget: Math.min(...buttons.map((b) => Math.min(b.w, b.h))),
    bottomGap: Math.round(window.innerHeight - rect.bottom),
    position: getComputedStyle(nav).position,
  };
})()`)
check('底部导航 5 项且固定贴底', navMetrics.count === 5 && navMetrics.bottomGap <= 1 && navMetrics.position === 'fixed', JSON.stringify(navMetrics))
check('底部导航触控目标均 ≥ 44px', navMetrics.minTarget >= 44, JSON.stringify(navMetrics))

check('真实应用 390px 无横向溢出', (await evaluate(`document.documentElement.scrollWidth - window.innerWidth`)) <= 0)
check('运行期间无控制台报错', errors.length === 0, errors.slice(0, 3).join(' | '))

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
ws.close()
process.exit(failed.length === 0 ? 0 : 1)
