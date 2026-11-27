# PRH 3.1 · FINAL POLISH 报告

- 报告生成：2026-11-27（Asia/Shanghai）
- 仓库：`C:\Windows\Temp\prh\p10\verify`（干净 clone，非原工作区）
- 分支：`feature/prh-3.1-ui`（仅本地，**未 push、未开 PR、未改远端与 master**）
- 本轮起点 HEAD：`170d351654a6a5abee816b5b8ba84f412bcd446b`
- 代码最终提交：`0e1062184d958be36cefe8d55e211a6064e2009a`
- 交付最终 HEAD：`docs(PRH 3.1 FINAL POLISH 报告)` 提交（本文件所在提交，`git log -1` 读取确切 SHA）
- 结论：7 项小修全部完成，build / lint / UI 专项 / 视觉审计全部通过；未触碰数据库、RPC、RLS、Migration、生产 Supabase 与真实密钥

---

## 1. 逐项完成情况

| # | 事项 | 完成 | 实现要点 |
| --- | --- | --- | --- |
| 1 | favicon 与小海豹品牌一致 | ✅ | `public/favicon.svg` 重绘为「科技蓝 `#5275E5` 圆角方形 + `#3D5CC9` 叠加 + 白色小海豹团子 + `#FBBF24` 小黄星」，与 `BrandMark` 同源；文件头 XML 注释明确写出「临时资产，未定稿」，并说明正式图标需导出 16/32/180/512 与 maskable 版本后替换 |
| 2 | 阶段显示统一 | ✅ | `src/config/project.ts` 的 `stage` 改为 `PRH 3.1 UI 升级`（侧栏底部与「我的 · 关于」共用同一常量）；`关于` 行徽标由 `UI 升级` 同步为 `PRH 3.1` |
| 3 | 清理重复退出入口 | ✅ | 删除「身份认证」行内的退出按钮，该行改为显示认证来源（`Supabase Auth` / `—`）；只保留卡片底部唯一「退出登录」入口 |
| 4 | 侧栏退出不再静默吞错 | ✅ | `Sidebar` 不再直接调用 `signOut()` 并 `.catch(() => undefined)`，改为接收 `onSignOut`；`Workspace.handleSignOut` 已捕获异常并 `showToast(..., 'error')`，与「我的」页共用同一流程 |
| 5 | 标签筛选覆盖全部标签 | ✅ | 资源页标签区新增「全部标签 · N」独立入口（`aria-expanded` + `aria-controls`），展开后列出**全部**标签及使用次数；前 12 个仍作为快捷 chip；选中的非高频标签在收起后固定显示，不会出现「筛选中但看不到条件」 |
| 6 | Modal 焦点用实际可聚焦元素 | ✅ | 焦点集合改为 `collectFocusable()`：`matches(':disabled')`（覆盖 disabled fieldset 后代）、`tabIndex < 0`、`aria-hidden="true"` 祖先、`[inert]` 祖先、`getClientRects().length === 0`；焦点掉出弹窗（控件被禁用）时自动收回；Tab / Shift+Tab 对「焦点已在弹窗之外」也成立 |
| 7 | 补交三份视觉审计脚本 | ✅ | 新增 `scripts/visual/audit.mjs`、`interaction.mjs`、`shots.mjs`，路径与 CDP/APP 地址可用 `VISUAL_CDP` / `VISUAL_APP` / `VISUAL_OUT` 覆盖，默认输出 `artifacts/visual/`；`package.json` 增加 `visual:audit` / `visual:interaction` / `visual:shots` |

## 2. 差异统计（`git diff 170d351..HEAD`）

```
 .gitignore                         |   3 +
 package.json                       |   5 +-
 public/favicon.svg                 |  36 ++++-
 scripts/visual/audit.mjs           | 263 +++++++++++++++++++++++++++++++
 scripts/visual/interaction.mjs     | 308 +++++++++++++++++++++++++++++++++++++
 scripts/visual/shots.mjs           | 178 +++++++++++++++++++++
 src/app/Workspace.tsx              |   1 +
 src/components/layout/AppShell.tsx |  10 +-
 src/components/layout/Sidebar.tsx  |  12 +-
 src/components/ui/Modal.tsx        | 109 +++++++++++--
 src/config/project.ts              |   2 +-
 src/pages/ResourcesPage.tsx        |  70 ++++++++-
 src/pages/SettingsPage.tsx         |  13 +-
 tests/ui/lifecycle.test.mjs        |  80 ++++++++++
 14 files changed, 1046 insertions(+), 44 deletions(-)
```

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
| `npm run test:ui` | 0 | **106/106**（原 98 项 + 新增 3M 组 8 项），console errors **0** |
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
| `src/components/ui/Modal.tsx` | `e4e5986e09d6e6b477dbcdf0a664ece709f11c7e121d48129a538f405c3cc875` | 9 443 |
| `tests/ui/lifecycle.test.mjs` | `19e603dca6c7f776cfd22a5b939675b56ff3f2a72ab3636f506e1035b6c13e7d` | 28 016 |
| `scripts/visual/audit.mjs` | `af64be6e858360cd5e8850902b746fa38d93c598d128677b67b7ffac0769871f` | 10 009 |
| `scripts/visual/interaction.mjs` | `96cc43316153eb3c351e615e27faa4670c2ca806d7796d870442daa2d6af20a8` | 12 025 |
| `scripts/visual/shots.mjs` | `4910e487cee98bf0e5a021a25cec501de475862875d86907489a985bb7010456` | 6 134 |
| `package.json` | `9ad9d07b2806a19fe72f88e7298956b876883e008e870d2dfd71c1b256b317b4` | 2 283 |
| `.gitignore` | `b722db22e77905b63fc89059dcec70e15a721c3dca0a32a86b7f33234d30a086` | 461 |

### 7.2 审计产物

| 文件 | SHA-256 |
| --- | --- |
| `artifacts/visual/audit.json` | `4bc6194a8502482ada6ca712c2ba8b3bfd2245badb0896ddc5235cc26753a37a` |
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