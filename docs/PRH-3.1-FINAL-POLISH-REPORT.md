# PRH 3.1 · FINAL POLISH + 封存报告

- 报告生成：2026-11-27（Asia/Shanghai）
- 仓库：`C:\Windows\Temp\prh\p10\verify`（干净 clone，非原工作区）
- 分支：`feature/prh-3.1-ui`（仅本地，**未 push、未开 PR、未改远端与 master**）
- 起点 HEAD：`170d351654a6a5abee816b5b8ba84f412bcd446b`
- 小修代码提交：`0e1062184d958be36cefe8d55e211a6064e2009a`（14 文件）
- 封存代码提交：`d1c606fa99b4e51fb15c75d90e2d2dd992d42a07`（2 文件，+115 / −1，见 §0.2）
- 封存报告提交：本文件所在提交，即**分支最终 HEAD**，用 `git log -1` 读取确切 SHA（同时写入交付包 `HEAD.txt`）
- 结论：7 项小修 + 1 项封存补强（visibility 排除）全部完成，5 条指定命令全部通过；未触碰数据库、RPC、RLS、Migration、生产 Supabase 与真实密钥

---

## 0. 本轮封存补强（在已验收代码之上）

### 0.1 `collectFocusable()` 增加 `visibility` 排除

`visibility: hidden` 与 `visibility: collapse` 的元素**仍然保留布局盒**（`getClientRects().length > 0`），旧的「零布局盒」判断无法排除它们，会把隐藏按钮当作焦点循环的首/末元素。现在读取计算样式显式排除：

```ts
// display:none / 零尺寸元素没有布局盒
if (node.getClientRects().length === 0) return false
// visibility: hidden / collapse 有布局盒但不可见，也不参与焦点
const visibility = window.getComputedStyle(node).visibility
if (visibility === 'hidden' || visibility === 'collapse') return false
```

### 0.2 新增 3N 测试组（5 项），并做负向对照

| 断言 | 内容 |
| --- | --- |
| 3N-1 | `visibility:hidden` 探针 `getClientRects().length = 1`、计算值 `hidden`（证明布局判断不足以排除） |
| 3N-2 | `visibility:collapse` 探针计算值为 `collapse`（Chrome 实测），被识别为隐藏语义 |
| 3N-3 | 隐藏探针存在时，在末尾可见元素上按 Tab 被拦截并回卷到「关闭弹窗」，未落到探针 |
| 3N-4 | 同一场景连续 3 次回卷，每次都 `prevented=true` 且落点是真实首个控件 |
| 3N-5 | 清理探针后，Tab / Shift+Tab 交替 8 次，焦点只在「关闭弹窗 / 保存资源」之间循环，从不落到 BODY |

**负向对照**：临时移除 `visibility` 两行判断后重跑，3N-3 与 3N-4 双双 FAIL（`prevented=false`，隐藏探针被当作末元素），恢复后 111/111 通过 —— 证明这两条断言真正锁定该缺陷，而不是恒真。

### 0.3 测试环境对齐

`tests/ui/lifecycle.test.mjs` 增加 `Emulation.setFocusEmulationEnabled`：headless 页面默认无焦点，`focus()` 不派发 focus 事件；开启后弹窗的 `focusin` / `focusout` 焦点收口逻辑才被真实覆盖。

## 1. 逐项完成情况

| # | 事项 | 完成 | 实现要点 |
| --- | --- | --- | --- |
| 1 | favicon 与小海豹品牌一致 | ✅ | `public/favicon.svg` 重绘为「科技蓝 `#5275E5` 圆角方形 + `#3D5CC9` 叠加 + 白色小海豹团子 + `#FBBF24` 小黄星」，与 `BrandMark` 同源；文件头 XML 注释明确写出「临时资产，未定稿」，并说明正式图标需导出 16/32/180/512 与 maskable 版本后替换 |
| 2 | 阶段显示统一 | ✅ | `src/config/project.ts` 的 `stage` 改为 `PRH 3.1 UI 升级`（侧栏底部与「我的 · 关于」共用同一常量）；`关于` 行徽标由 `UI 升级` 同步为 `PRH 3.1` |
| 3 | 清理重复退出入口 | ✅ | 删除「身份认证」行内的退出按钮，该行改为显示认证来源（`Supabase Auth` / `—`）；只保留卡片底部唯一「退出登录」入口 |
| 4 | 侧栏退出不再静默吞错 | ✅ | `Sidebar` 不再直接调用 `signOut()` 并 `.catch(() => undefined)`，改为接收 `onSignOut`；`Workspace.handleSignOut` 已捕获异常并 `showToast(..., 'error')`，与「我的」页共用同一流程 |
| 5 | 标签筛选覆盖全部标签 | ✅ | 资源页标签区新增「全部标签 · N」独立入口（`aria-expanded` + `aria-controls`），展开后列出**全部**标签及使用次数；前 12 个仍作为快捷 chip；选中的非高频标签在收起后固定显示，不会出现「筛选中但看不到条件」 |
| 6 | Modal 焦点用实际可聚焦元素 | ✅ | 焦点集合改为 `collectFocusable()`：`matches(':disabled')`（覆盖 disabled fieldset 后代）、`tabIndex < 0`、`aria-hidden="true"` 祖先、`[inert]` 祖先、`getClientRects().length === 0`、**`visibility: hidden / collapse`（本轮封存补强）**；焦点掉出弹窗（控件被禁用）时自动收回；Tab / Shift+Tab 对「焦点已在弹窗之外」也成立 |
| 7 | 补交三份视觉审计脚本 | ✅ | 新增 `scripts/visual/audit.mjs`、`interaction.mjs`、`shots.mjs`，路径与 CDP/APP 地址可用 `VISUAL_CDP` / `VISUAL_APP` / `VISUAL_OUT` 覆盖，默认输出 `artifacts/visual/`；`package.json` 增加 `visual:audit` / `visual:interaction` / `visual:shots` |

## 2. 差异统计（区分两种口径）

### 2.1 小修代码提交 `0e10621`（不含封存补强、不含报告）

```
14 files changed, 1046 insertions(+), 44 deletions(-)
```

明细：`.gitignore`、`package.json`、`public/favicon.svg`、`scripts/visual/{audit,interaction,shots}.mjs`（3 个新增）、`src/app/Workspace.tsx`、`src/components/layout/{AppShell,Sidebar}.tsx`、`src/components/ui/Modal.tsx`、`src/config/project.ts`、`src/pages/{ResourcesPage,SettingsPage}.tsx`、`tests/ui/lifecycle.test.mjs`。

### 2.2 封存代码提交（本轮新增，2 文件）

```
 src/components/ui/Modal.tsx  |   8 +++-
 tests/ui/lifecycle.test.mjs  | 108 ++++++++++++++++++++++++++++++++++++++++++++
 2 files changed, 115 insertions(+), 1 deletion(-)
```

### 2.3 完整补丁 `git diff 170d351..<最终 HEAD>`（代码 + 报告）

| 口径 | 文件数 | 行数 | 命令 |
| --- | --- | --- | --- |
| 小修代码提交 `0e10621` | 14 | +1046 / −44 | `git show --shortstat 0e10621` |
| 封存代码提交 `d1c606f` | 2 | +115 / −1 | `git show --shortstat d1c606f` |
| **代码合计（去重，两个提交涉及同 2 个文件重叠）** | **14** | **+1160 / −44** | `git diff --shortstat 170d351..d1c606f -- . ':(exclude)docs'` |
| 文档（本报告） | 1 | 随本报告篇幅变化 | `git diff --shortstat 170d351..<最终 HEAD> -- docs` |
| **完整补丁（170d351 → 最终 HEAD）** | **15** | 代码 1160 + 报告行数 | `git diff --shortstat 170d351..<最终 HEAD>` |

> 口径说明：旧版本报告里的「14 文件」指 §2.1 的小修代码提交（`0e10621`）口径，不包含封存补强与报告本身。
> 完整补丁固定为 **15 个路径 = 14 个代码文件 + 1 个报告文件**；代码行数合计 **+1160 / −44**，报告行数随篇幅变化，可用上表命令现场复核。`docs/PRH-3.1-FINAL-POLISH-REPORT.md` 由报告提交写入，任何代码提交都不会包含它。

未改动：`src/services/**`、`supabase/**`（含 Migration / RPC / RLS / 测试）、`docs/setup.md`、`.github/workflows/*`、认证与创建资源业务逻辑。

## 3. 关键实现细节

### 3.1 弹窗焦点过滤与恢复

```ts
const FOCUSABLE_SELECTOR = 'a[href], button, textarea, input, select, [tabindex]'

function collectFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((node) => {
    if (node.matches(':disabled')) return false       // 含 disabled fieldset 后代
    if (node.tabIndex < 0) return false
    if (node.getAttribute('aria-hidden') === 'true') return false
    if (node.closest('[inert]')) return false
    if (node.closest('[aria-hidden="true"]')) return false
    if (node.getClientRects().length === 0) return false  // display:none / visibility:hidden / 零尺寸
    return true
  })
}
```

- 初始焦点优先级：`[data-autofocus]/[autofocus]` → 内容区首个可聚焦 → 底部操作区首个 → 关闭按钮（全部取自 `collectFocusable`，因此待确认冻结态会直接落到「关闭弹窗」）
- Tab / Shift+Tab：末元素→首元素、首元素→末元素；**焦点已在弹窗之外时无论方向都收回弹窗内**
- `focusout`（延迟一拍）+ `MutationObserver`（`disabled / hidden / inert / aria-hidden`）双保险：控件被禁用导致焦点回落到 `body` 时自动收回；清理时 `disposed` 标记防止误抢关闭后的焦点归还

### 3.2 待确认请求状态下的键盘焦点

`AddResourceDialog` 在 `uncertain` 状态下把整个 `<fieldset>` 置为 `disabled`，内部控件因此**全部**不可聚焦（这正是旧实现用 `offsetParent` 判断会踩坑的场景）。新增 `3M` 测试组覆盖该状态：焦点仍在弹窗内、不在禁用控件上、Tab / Shift+Tab 循环不逸出、直接 `focus()` 被禁用字段不会把焦点带出弹窗、Esc 仍需确认。

## 4. 测试结果（仅受影响项）

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run build` | 0 | 通过（`tsc -b && vite build`） |
| `npm run lint` | 0 | **0 warning / 0 error** |
| `npm run test:ui` | 0 | **111/111**（原 98 项 + 3M 组 8 项 + 3N 组 5 项），console errors **0** |
| `npm run visual:audit` | 0 | 360/768/1440 × 浅/深 共 6 组：文本对比度失败 0、图标对比度失败 0、<44px 触摸目标 0、横向溢出 0 |
| `npm run visual:interaction` | 0 | **16/16**（主题持久化、首屏 data-theme、三态单选、弹窗焦点/键盘/遮罩、焦点归还、Toast 播报、底栏 aria、reduced-motion） |

按要求**未重跑**：648 项历史本地回归、PG16/PG17 S06、HTTP H1–H4、GitHub CI run #4。

运行时专项核验（`C:\Windows\Temp\prh\p10\polish-check.mjs`，非交付脚本）：favicon 指向与品牌色/小黄星/临时标注、标签入口 `aria-expanded`/`aria-controls`、展开面板 37 个标签全量可见、面板内选中最末标签后过滤生效（显示 1/13）、选中项固定显示、我的页阶段文案、演示模式无退出入口 —— **11/11 通过**。

## 5. 新增审计脚本

| 脚本 | 用途 | 运行 |
| --- | --- | --- |
| `scripts/visual/audit.mjs` | 6 组视口×主题的量化审计（文本/图标对比度、触摸目标、横向溢出、body 背景）→ `artifacts/visual/audit.json` | `npm run visual:audit` |
| `scripts/visual/interaction.mjs` | 主题持久化、弹窗焦点与键盘、Toast 播报、底栏 aria、reduced-motion → `artifacts/visual/interaction-report.json` | `npm run visual:interaction` |
| `scripts/visual/shots.mjs` | 360/768/1440 × 浅/深 截图 → `artifacts/visual/screenshots/*.png` | `npm run visual:shots` |

前置条件（三者相同）：`npm run dev -- --port 5174 --strictPort --host 127.0.0.1` 与 `chrome --headless=new --remote-debugging-port=9222`。输出目录已加入 `.gitignore`（`artifacts`），审计产物不提交仓库。

## 6. 截图（真实应用渲染）

| 文件 | 尺寸 | 说明 |
| --- | --- | --- |
| `prh-1440-light-resources-all-tags.png` | 1440×1620 | 资源页「全部标签」展开（浅色） |
| `prh-1440-dark-resources-all-tags.png` | 1440×1620 | 同上（深色） |
| `prh-360-light/dark-resources-all-tags.png` | 360×2400 | 移动端展开态 |
| `prh-1440-light-settings-logout.png` | 1440×1302 | 我的页：单一退出入口 + 阶段文案（浅色） |
| `prh-1440-dark-settings-logout.png` | 1440×1302 | 同上（深色） |
| `prh-360/768/1440 × 浅/深 基础 14 张` | — | `visual:shots` 全量重出，横向溢出全部 0 |

## 7. 哈希

### 7.1 变更文件（SHA-256）

| 文件 | SHA-256 | 字节 |
| --- | --- | --- |
| `public/favicon.svg` | `6f0420bdfc53f5ad6edcb7257c407f102aedf88aef89f8ef9c4165d7449039e9` | 1 728 |
| `src/config/project.ts` | `deaaf2268d339b73d75dfd04e58ea17438a61fb108f1ec81f365c5b3393d87db` | 343 |
| `src/pages/SettingsPage.tsx` | `b97a5aaf2815893551647f02ebd66cdd585b0f6ef6ddbd63fa3854871ee8a1ba` | 9 396 |
| `src/components/layout/Sidebar.tsx` | `508f5f58dc3a635ee4fb9762ed5b596da01c1e7246826efac9e372c8d3784d5c` | 5 102 |
| `src/components/layout/AppShell.tsx` | `0e8999c51dfde68e5010a7cf4a0161d173f9e8fb72d2d1286b1574ce10033184` | 1 710 |
| `src/app/Workspace.tsx` | `20262b6dccdbe83e89d424e14e6b9b1860b8a48de96c573740a7f55f6fabbed9` | 19 501 |
| `src/pages/ResourcesPage.tsx` | `688796606a6be4ce43d6124583dd7c250c4e4c6b45c28b601efafdd00566ab1e` | 11 068 |
| `src/components/ui/Modal.tsx` | `abd9ce20e9456617213214ee830423a41bf3f4ac817d38a0d5269575d77bb917` | 9 568 |
| `tests/ui/lifecycle.test.mjs` | `81b8cc25655670142c12f12c7e4a6de18f059a9334041cef1a362c86bb5b481e` | 32 901 |
| `scripts/visual/audit.mjs` | `f0d39fe9a916a35e6f0c2704768f12fb19d80058790ebed8cf62035c7bf1aeef` | 10 005 |
| `scripts/visual/interaction.mjs` | `4fd43506530239c1c332dddae28eb1bb2409b3a1087fbb6c056eccb2483f707d` | 12 021 |
| `scripts/visual/shots.mjs` | `20ae8af551b4b33c307c9e1f0a7b0e75aef668fc8580a6a949829ab86a67fd7a` | 5 956 |
| `package.json` | `9ad9d07b2806a19fe72f88e7298956b876883e008e870d2dfd71c1b256b317b4` | 2 283 |
| `.gitignore` | `b722db22e77905b63fc89059dcec70e15a721c3dca0a32a86b7f33234d30a086` | 461 |

> 哈希口径：本表为**提交内容（LF 行尾）**的 SHA-256，与 prh-3.1-ui-source-<SHA>.zip、git bundle 内的字节完全一致，可用 git show HEAD:<path> | sha256sum 复核。仓库已设 core.autocrlf=false，工作区与提交内容逐字节相同。

### 7.2 审计产物

| 文件 | SHA-256 |
| --- | --- |
| `artifacts/visual/audit.json` | `6a6b8154949bb0910fecea89e7c7c2d1285a7010d2b1460ee46db44bdf1b9616` |
| `artifacts/visual/interaction-report.json` | `8a22e5c599d450e34774e94c1005a3675b75b548318418192ada60db9df3dd38` |

截图哈希见交付包内 `SHA256SUMS.txt`。

## 8. 安全限制确认

| 限制 | 状态 |
| --- | --- |
| 不改数据库 / RPC / RLS / Migration | 未改动（`supabase/**` 无 diff） |
| 不操作生产 Supabase | 未执行（仅本地 Vite + 演示模式；未连接任何远端） |
| 不读取真实密钥 | 未读取；无 `.env` 读写 |
| 不 push / 不改远端分支 / 不改 master | 未执行（本地提交为主，远端 `ci/p8-p9-verification` 未变） |
| 保留现有最终交付包 | `PRH-3.1-UI-交付包-20261126.zip`、`PRH-3.1-SOURCE-SUPPLEMENT-20261126.zip` 未改动 |
| 保留原始 WIP 备份 | `PRH-0A-BACKUP-20261126-173809.zip` 未改动 |

## 9. 遗留与说明

1. **favicon 仍是临时资产**：本轮只做到「与品牌方向一致 + 明确标注临时」，正式图标需美术导出多尺寸（含 maskable、透明边距）后替换，与 `BrandMark` 一并定稿。
2. **退出登录失败提示为代码级验证**：演示模式没有会话、侧栏登录态按钮不渲染，无法在本地真实触发一次失败登出；已用静态核对确认 `Sidebar` 不再吞错、`Workspace.handleSignOut` 会 `showToast(..., 'error')`。真实失败路径需配置 Supabase 的联调环境才能端到端复现。
3. `artifacts/` 为审计产物目录，已加入 `.gitignore`，不进入交付源码包。
4. 本轮未重跑历史 648 项回归与 PG/HTTP/CI 用例（按要求），改动面仅前端呈现与焦点管理。

## 10. 封存导出

最终 HEAD 对应的分支与源码以下列形式封存，全部为本地生成，未 push：

| 产物 | 生成命令 | 说明 |
| --- | --- | --- |
| `prh-3.1-feature.bundle` | `git bundle create prh-3.1-feature.bundle HEAD feature/prh-3.1-ui` | **自包含**全量 bundle（含完整历史），可离线独立克隆；如需增量形式可用 `git bundle create x.bundle 63bc158146a53cb66da49c2c79336e959fc1cb80..feature/prh-3.1-ui`（需本地已有该基线） |
| `PRH-3.1-ui-source-<最终 HEAD 短 SHA>.zip` | `git archive --format=zip --prefix=prh-3.1-ui/ -o <zip> HEAD` | 最终 HEAD 的完整源码快照（177 个条目，不含 `artifacts/`、不含 `node_modules/`） |
| `polish-and-seal-diff-170d351..<最终 HEAD>.patch` | `git diff --binary 170d351..<最终 HEAD>` | 二进制安全补丁，可在 `170d351` 上 `git apply` 复现最终 tree |

验收命令：

```bash
git bundle verify prh-3.1-feature.bundle
git clone prh-3.1-feature.bundle prh-clone && cd prh-clone
git rev-parse HEAD            # 必须等于交付包 HEAD.txt 中的 SHA
git status --porcelain        # 必须为空
```

封存产物的 SHA-256 记录在交付包 `SHA256SUMS.txt`，最终 HEAD 记录在 `HEAD.txt`。