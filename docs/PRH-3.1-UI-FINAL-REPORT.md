# PRH 3.1 · 科技风 UI 升级 最终报告

- 报告时间：2026-11-26 23:30（Asia/Shanghai）
- 执行目录：`C:\Windows\Temp\prh\p10\verify`（干净 clone，非原工作区）
- 分支：`feature/prh-3.1-ui`（仅本地）
- UI 实现最终提交：`5bf8d218d625200256a20af053d73701b86b7a10`（`feat(ui)`）
- 分支 HEAD：`docs(prh-3.1)` 收尾提交（本文件所在提交，用 `git log -1` 读取确切 SHA）
- 基线：`63bc158146a53cb66da49c2c79336e959fc1cb80`
- 结论：**UI 升级已完成并全量回归通过；未 push、未开 PR、未触碰远端与 master、未改动原工作区**

---

## 1. 分支与提交

| 提交 | 类型 | 内容 |
| --- | --- | --- |
| `995a97d` | chore(db) | 集成 2.9 最终补丁：CI 触发分支、`docs/setup.md` 五份 Migration、pg 断言库与场景说明 |
| `5bf8d21` | feat(ui) | PRH 3.1 科技风 UI 升级：语义令牌、三态主题、五页重构、表单与可访问性 |
| `docs(prh-3.1)` | docs | 本报告与集成清单（HEAD） |

`git log --oneline -3`

```
5bf8d21 feat(ui): PRH 3.1 科技风 UI 升级（语义令牌 / 三态主题 / 五页重构 / 表单与可访问性）
995a97d chore(db): 集成 2.9 最终补丁（CI 触发分支 / setup 五份 Migration / pg 断言库）
63bc158 chore(pg): 归档 S06 验收证据（PG16/PG17 脱敏报告 + CI 运行记录）
```

## 2. 基线集成关系

| 检查项 | 方式 | 结果 |
| --- | --- | --- |
| 远端 HEAD 只读核对 | `git ls-remote github refs/heads/ci/p8-p9-verification`（经本地代理 127.0.0.1:7890） | `63bc158…` = 目标基线，**未前移** |
| 线性关系 | `git merge-base --is-ancestor 7457fb6 63bc158` | 退出码 0，线性 |
| 开发位置 | 干净 clone `verify`（HEAD 起于 `63bc158`） | 未在原工作区 `C:\dev\prh\personal-resource-hub` 开发（该目录仍为 `7457fb6` / 15 条变更，未改） |
| 分支基线 | `git switch -c feature/prh-3.1-ui` 于 `63bc158` | 通过 |

WIP 基线 `7457fb6` 与目标基线 `63bc158` 的差异只落在 `package.json`、`supabase/tests/**`、报告类文件，**不涉及 `src/**` 与 `docs/setup.md`**，因此 WIP 文件正文可干净叠加。

## 3. WIP 文件恢复与哈希

来源：`C:\Users\杜家宝\Desktop\PRH-项目归档\00-备份-0A基线\PRH-0A-BACKUP-20261126-173809.zip`（按 zip 条目原始字节写入，未做换行归一化）。

**恢复当轮：15/15 与 `SHA256SUMS.txt` 完全一致。**

恢复后进入 UI 阶段的比对结果：

| 状态 | 文件 |
| --- | --- |
| 未改动（10） | `src/contexts/resourcesContext.ts`、`src/contexts/ResourcesProvider.tsx`、`src/lib/utils.ts`、`src/services/resourcesService.ts`、`src/services/tagsService.ts`、`supabase/tests/pg/lib/assert.mjs`、`supabase/tests/pg/scenarios/README.md`、`tests/ui/harness.html`、`tests/ui/harness.tsx`、`tests/ui/lifecycle.test.mjs` |
| UI 阶段改动（5） | `docs/setup.md`（2.9 手写合并）、`src/app/Workspace.tsx`（壳层与文案）、`src/components/AddResourceDialog.tsx`（仅样式类）、`src/components/TagDialog.tsx`（仅样式类）、`src/pages/CategoriesPage.tsx`（重构呈现） |

说明：`AddResourceDialog` 只替换样式类名与外壳，业务逻辑与 DOM 契约逐项保留，`test:ui` 98/98 通过即为回归证据。

## 4. 2.9 补丁集成

| 文件 | 变更 | 当前 SHA-256 | 字节 |
| --- | --- | --- | --- |
| `.github/workflows/db-verification.yml` | push 触发新增 `ci/p8-p9-verification` | `ceb6e09b…c2b2` | 14 287 |
| `docs/setup.md` | 手写合并：五份 Migration（`0001`–`0005`）、`0005` 需 CREATEROLE、收尾清理与回滚需 superuser、指向 `supabase/DEPLOYMENT_NOTES.md` | `2fb2a349…5561` | 3 648 |
| `supabase/tests/README.md` | 删除指向不存在文件的 `scenarios/README.md` 引用，改指本文件 §1.6（残留引用 0 处） | `ebdf0492…3222` | 37 137 |

`docs/setup.md` 为**逐行手工合并**，未整文件覆盖：`0001`–`0005`、CREATEROLE、superuser 回滚提示、`DEPLOYMENT_NOTES.md` 链接均可检索到；`supabase/DEPLOYMENT_NOTES.md` 在 `63bc158` 存在。

### 4.1 新集成清单（HTTP V2 哈希）

新增 `docs/prh-3.1-integration-manifest.json`，记录：

- HTTP 套件脚本 `scripts/http-suites-tight.mjs` = **`1b32c3d81a04b622b3641e64a40ac06678e16a54908c8db325b3760a93288923`**（24 953 B，实测文件哈希一致）
- 旧 `SHA256SUMS.txt` 里该文件登记的是 `f8703121…`（V1 期间写入），与盘上 V2 文件不一致
- 该差异在 2.9 附记 `FINAL-CLOSE-ADDENDUM.md` 中已有说明；旧清单保持原样不修改，本清单以盘上实文件 V2 哈希为准
- 2.9 报告、附记、H1–H4 77/77 证据（`evidence/`、`addendum-evidence/`）均原样保留

## 5. 新增 / 修改文件清单

### 5.1 新增（12）

| 文件 | 作用 |
| --- | --- |
| `src/index.css`（重写） | CSS 变量 + Tailwind v4 `@theme inline` 语义令牌、浅/深两套取值、`.prh-card/.prh-panel`、安全区工具类、`prefers-reduced-motion` |
| `src/theme/ThemeProvider.tsx` | 三态主题（system/light/dark），DOM 同步、localStorage 持久化、系统主题监听 |
| `src/contexts/themeContext.ts` | 主题 Context、类型、存储键 `prh:theme:v1` |
| `src/hooks/useTheme.ts` | 主题 hook |
| `src/components/brand/BrandMark.tsx` | 品牌标识（白色小海豹 + 科技蓝圆角方形 + 小黄星）+ 空态插画 `SealEmptyArt` |
| `src/lib/focusReturn.ts` | 弹窗触发元素追踪，用于关闭后焦点归还 |
| `docs/prh-3.1-integration-manifest.json` | 本轮集成清单 |
| `docs/PRH-3.1-UI-FINAL-REPORT.md` | 本报告 |
| `tests/ui/harness.html`、`tests/ui/harness.tsx`、`tests/ui/lifecycle.test.mjs` | 0A 基线带来的 UI 契约测试（恢复原样） |
| `supabase/tests/pg/lib/assert.mjs`、`supabase/tests/pg/scenarios/README.md` | 2.9/0A 工件（恢复原样） |

### 5.2 修改（主要 24）

- 壳层与导航：`index.html`（首屏防闪白内联脚本、`theme-color`、`viewport-fit=cover`）、`src/main.tsx`、`src/App.tsx`、`src/app/AppRoot.tsx`、`src/app/Workspace.tsx`、`src/config/navigation.ts`
- 布局：`src/components/layout/{AppShell,Sidebar,BottomNav,MobileTopBar}.tsx`
- 组件：`src/components/ui/{Button,Field,Modal,Toast,EmptyState,ErrorState,LoadingState,PageHeader,SearchField,StatCard}.tsx`、`src/components/resources/{ResourceCard,ResourceList,FavoriteButton}.tsx`
- 页面：`src/pages/{DashboardPage,ResourcesPage,ResourceDetailPage,CategoriesPage,FavoritesPage,SettingsPage,AuthPage}.tsx`
- 配置与表单：`src/config/{resourceTypes,categoryAccents}.ts`、`src/components/{AddResourceDialog,CategoryDialog,TagDialog}.tsx`
- 脚本：`package.json` 新增 `test:ui`

> 全仓 `src/**` 已无具体色阶类（`slate-/rose-/amber-/emerald-/indigo-/sky-/violet-/teal-/orange-`）残留，递归扫描结果 0。

## 6. 设计系统

| 类别 | 令牌 | 浅色 | 深色 |
| --- | --- | --- | --- |
| 页面底色 | `--prh-bg` / `bg-bg` | `#F5F7FA` | `#111827` |
| 卡片面 | `--prh-surface` / `bg-surface` | `#FFFFFF` | `#1F2937` |
| 主文字 | `--prh-fg` / `text-fg` | `#202938` | `#F1F5F9` |
| 辅助文字 | `--prh-muted` / `text-muted` | `#5C6C82` | `#A8B4C8` |
| 浅底块 | `--prh-subtle` / `bg-subtle` | `#EDF1FD` | `#293750` |
| 描边 | `--prh-line` / `border-line` | `#E5E9F1` | `#354153` |
| 主操作 | `--prh-primary` / `bg-primary` | `#3D5CC9` | `#3D5CC9` |
| 品牌 | `--prh-brand` | `#5275E5` | `#5275E5` |
| 文本用蓝 | `--prh-accent` / `text-accent` | `#3D5CC9` | `#9BB0F7` |
| 收藏 | `--prh-favorite` / 徽标文字 `--prh-favorite-text` | `#B38200` / `#8A6500` | `#FBBF24` / `#FBBF24` |
| 危险 | `--prh-danger` | `#B91C1C` | `#FCA5A5` |

- 圆角：卡片 14px、面板 16px、控件 12px；间距统一 4px 栅格
- 未新增 UI 框架，图标继续用 `lucide-react`；无重渐变、无玻璃拟态、无装饰性动画
- 主题三态 + `localStorage` 持久化 + `index.html` 内联脚本首屏先定主题（防闪白）；不做跨设备同步

> 令牌说明：为避免深色模式下把「填充蓝」当文字色导致对比度不足，额外引入 `--prh-accent`（文本/图标专用）；收藏徽标内文字用 `--prh-favorite-text` 保证 ≥4.5:1。主色/品牌色/收藏色的基准值仍严格采用任务书给定值。

## 7. 页面完成状态

| 页面 | 完成 | 要点 |
| --- | --- | --- |
| 首页 | ✅ | 4 项真实统计（资源/分类/收藏/标签，全部取自 Provider 数据）、首页搜索（标题/描述/备注/标签/网址）、3 个快捷入口、最近 4 条、小海豹空态；**修复真实 Supabase 模式仍显示「演示数据」提示的缺陷**（改为按 `mode` 分支文案） |
| 资源 | ✅ | 搜索 + 类型筛选 + 分类 chip + 标签 chip（按使用频次）+ 排序（最新/最早/标题/收藏优先）+ 结果计数 + 一键清除筛选 + 空态 |
| 资源详情 | ✅ | 类型、分类、标签、添加时间、来源域名、URL、**资源描述与个人备注分列**、收藏/编辑/删除/打开链接 |
| 分类与标签 | ✅ | 分类卡片（资源计数、查看资源、编辑、删除）、未分类数量提示、标签区（计数、重命名、删除）、标签同步失败提示与重试、空态 |
| 收藏 | ✅ | 与资源页同源数据、搜索 + 类型/分类筛选、取消收藏即时移出、两种空态 |
| 我的（内部 PageId 仍为 `settings`） | ✅ | 账号信息、主题三态（radiogroup）、安全与隐私（RLS、localStorage/sessionStorage 说明）、关于（版本/阶段/技术栈/品牌）、退出登录 |

导航统一为 **首页 / 资源 / 分类 / 收藏 / 我的**（桌面侧栏 + 移动底栏一致，`aria-current="page"` 唯一）。

## 8. 表单与契约保护

`AddResourceDialog` 逐项保留（未改业务逻辑、未改服务层/RPC）：

| 契约 | 状态 |
| --- | --- |
| `requestId` 生成与复用、同 requestId 重试 | 保留（`test:ui` 3J 组用例通过） |
| sessionStorage 待确认记录 + 24h TTL | 保留 |
| 确定失败 vs 不确定失败区分、清理失败冻结 | 保留 |
| PT409 / 42501 / 23503 处理 | 保留 |
| 标签上限 20、单标签 30 字符、去重 | 保留 |
| 每用户隔离（`prh:pending-resource-create:v1:<userId>`） | 保留 |
| DOM 契约 `#resource-title`、`[role=dialog]`、`button[type=submit]`、文案「取消 / 上次提交结果尚未确认 / 损坏 / 仍保留原请求」 | 全部保留 |

弹窗交互补齐：初始焦点优先级（`autoFocus` > 内容区首个可聚焦 > 底部操作区首个 > 关闭按钮）、Tab 焦点循环、Esc 关闭、遮罩点击关闭、关闭后焦点归还触发元素、背景滚动锁定、`aria-modal` / `aria-labelledby` / `aria-describedby`。

Toast：`role=status` + `aria-live=polite`（错误为 `alert` + `assertive`），`aria-atomic`。

## 9. 响应式与可访问性实测

工具：Chrome CDP 驱动真实 React 应用（`http://127.0.0.1:5174/`，演示模式），逐视口 × 逐主题量化统计。

| 视口 | 主题 | 文本样本 | 对比度不足 | 图标对比度不足 | <44px 触摸目标 | 横向溢出 |
| --- | --- | --- | --- | --- | --- | --- |
| 360 | 浅色 | 71 | 0 | 0 | 0 | 0 |
| 768 | 浅色 | 71 | 0 | 0 | 0 | 0 |
| 1440 | 浅色 | 76 | 0 | 0 | 0 | 0 |
| 360 | 深色 | 71 | 0 | 0 | 0 | 0 |
| 768 | 深色 | 71 | 0 | 0 | 0 | 0 |
| 1440 | 深色 | 76 | 0 | 0 | 0 | 0 |

- 正文对比度阈值 4.5:1、大字 3:1、非文本图标 3:1；首轮实测发现 4 类问题（品牌色当文字用、收藏徽标文字、深色模式 `text-primary`、40/32px 触摸目标），已全部修复后复测归零
- 交互专项 16/16 通过：主题持久化与首屏 `data-theme`、三态单选 `aria-checked` 同步、弹窗焦点/键盘/遮罩、焦点归还、Toast 播报、底栏 5 按钮均有 `aria-label` 且 `aria-current` 唯一、`prefers-reduced-motion` 生效
- 底部导航不遮挡内容：`main` 底部留白移动端 6.5rem + `env(safe-area-inset-bottom)`，桌面 4rem

## 10. 截图（真实应用，非 HTML 原型）

| 文件 | 尺寸（px） | 说明 |
| --- | --- | --- |
| `prh-360-light.png` | 360×2025 | 移动端浅色（首页整页） |
| `prh-360-dark.png` | 360×2025 | 移动端深色 |
| `prh-768-light.png` | 768×1249 | 平板浅色 |
| `prh-768-dark.png` | 768×1249 | 平板深色 |
| `prh-1440-light.png` | 1440×1141 | 桌面浅色 |
| `prh-1440-dark.png` | 1440×1141 | 桌面深色 |
| `prh-1440-{light,dark}-resources.png` | 1440×1470 | 资源页 |
| `prh-1440-{light,dark}-categories.png` | 1440×1533 | 分类与标签页 |
| `prh-1440-{light,dark}-favorites.png` | 1440×900 | 收藏页 |
| `prh-1440-{light,dark}-settings.png` | 1440×1300 | 我的页 |

- 交付位置：`C:\Users\杜家宝\Desktop\PRH-3.1-UI-交付包-20261126\screenshots\`
- 每张截图的 SHA-256（前 16 位）与采集脚本、审计 JSON 一并交付，可复现
- 采集脚本：`audit.mjs`（量化审计）、`interaction.mjs`（交互验证）、`shots.mjs`（截图）

## 11. 测试结果

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run build` | 0 | 通过（`dist/` 产出，仅有既有 chunk >500 kB 提示） |
| `npm run lint` | 0 | **0 warning / 0 error** |
| `npm run test:unit` | 0 | **157/157** |
| `npm run test:db:all` | 0 | **256/256** |
| `npm run test:pg:guard` | 0 | **201/201** |
| `npm run test:verify-sql` | 0 | **34/34** |
| `npm run test:ui` | 0 | **98/98**，console errors 0 |
| `npm run test:pg -- --plan` | 0 | plan-only 输出正常 |

- `test:ui` 运行前置：`vite --port 5174 --host 127.0.0.1` + `chrome --headless=new --remote-debugging-port=9222`；命令即 `npm run test:ui`（`node tests/ui/lifecycle.test.mjs`）
- **plan 口径澄清**：`PLAN_RESULT` 中的 `connections=0 subprocesses=0 statements=0` 是 `supabase/tests/pg/runner.mjs:407` 的写死字面量，属静态输出，不能当作「未建立连接」的运行期观测
- 按任务书要求，本轮未重跑 PG16/PG17 28/28、未重跑 HTTP H1–H4 77/77、未重跑 CI run #4

## 12. 真实缺口与未完成项

| # | 缺口 | 影响与处置 |
| --- | --- | --- |
| 1 | 设计交接包 `PRH_UI_V0.5_设计交接包.zip`、5 张设计图（`01_核心页面.png`…`05_图标候选.png`）、`PRH_V0.5_demo.html` 在本机 C:/D: 全盘均不存在；仅存 `D:\PRH_UI_V0.5_开发交接.md` | 无法校验设计包 `SHA256SUMS`；本轮**按任务书给定的令牌表与规范**实现，未声称校验过设计包。原 4 图标候选表按任务书要求不作为应用图标 |
| 2 | 品牌图标为手绘 SVG **临时资产**（未定稿） | 已按「白色小海豹 + 科技蓝圆角方形 + 小黄星」方向实现；正式图标需独立导出多尺寸后再替换，报告中不宣称其为最终稿 |
| 3 | 未做真机（iOS Safari / Android Chrome）验证 | 仅有 Chrome 桌面内核 + 设备模拟的量化证据 |
| 4 | 移动端软键盘弹出后的表单可视性 | 通过 `max-h-[92dvh]` 弹窗 + 内部滚动 + `viewport-fit=cover` 处理，未做真机截图 |

## 13. 规格偏差与理由

| 偏差 | 理由 |
| --- | --- |
| 新增 `--prh-accent`、`--prh-favorite-text` 两个派生色令牌 | 深色模式下主色 `#3D5CC9` 作为文字仅 3.0:1、浅色下收藏色 `#B38200` 作徽标文字仅 3.17:1；在不改动任务书给定基准色的前提下增加文本专用色以满足 §6 对比度要求 |
| `Button` 的 `sm` 尺寸由 36px 提到 44px | 满足「≥44×44 触摸目标」 |
| 侧栏账号区图标按钮 32px → 44px | 同上 |
| `docs/setup.md` 未整文件覆盖 | 任务书明确要求手写合并，保留 2.9 文案与原有步骤 |
| 旧 2.9 `SHA256SUMS.txt` 未改写 | 保持归档原样，差异在新清单与本报告中显式披露 |

## 14. 禁区确认

| 禁止项 | 状态 |
| --- | --- |
| 推送到 GitHub / 建 PR / 改动远端分支 | 未执行（`git ls-remote` 复核远端仍为 `63bc158…`） |
| 触碰 `master` / merge / rebase / reset | 未执行 |
| 覆盖或污染原工作区 `C:\dev\prh\personal-resource-hub` | 未触碰（仍为 `7457fb6`、15 条变更） |
| 覆盖保护分支、0A 备份 ZIP、2.9 归档 | 未执行，全部原样保留 |
| 生产 Supabase / 真实密钥 / 真实数据库操作 / 迁移与回滚 / RLS·RPC·角色变更 / 用户数据变更 | 未执行 |
| APK / PWA 打包 | 未执行 |
| 删除既有 WSL 发行版 | 未执行（`PRH-HTTP-TEST` 保持 Stopped，未删除） |
| 引入新依赖 | 未引入（未新增任何 dependency） |

## 15. 复现步骤

```powershell
# 1. 依赖与构建
cd C:\Windows\Temp\prh\p10\verify
npm run build ; npm run lint

# 2. 单元 / 数据库 / 契约测试
npm run test:unit ; npm run test:db:all ; npm run test:pg:guard ; npm run test:verify-sql

# 3. UI 契约测试（需先起 dev server 与 Chrome CDP）
Start-Process cmd -ArgumentList '/c','cd /d C:\Windows\Temp\prh\p10\verify && npm run dev -- --port 5174 --strictPort --host 127.0.0.1'
Start-Process 'C:\Program Files\Google\Chrome\Application\chrome.exe' -ArgumentList '--headless=new','--remote-debugging-port=9222','--user-data-dir=%TEMP%\prh-chrome-ui','about:blank'
npm run test:ui

# 4. 量化审计与截图（真实应用）
node C:\Windows\Temp\prh\p10\audit.mjs
node C:\Windows\Temp\prh\p10\interaction.mjs
node C:\Windows\Temp\prh\p10\shots.mjs
```