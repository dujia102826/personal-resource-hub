# Personal Resource Hub

个人互联网资源收藏与管理系统。把散落在书签、聊天记录和各类平台里的链接收进同一处，按自己的方式归类、检索和回看；手机和电脑浏览器都可以直接打开。

当前阶段：**阶段 2 — Supabase 数据库与数据持久化**。已接入 Supabase Auth 与 PostgreSQL（RLS），资源、分类、标签和收藏状态按账号持久保存；未配置 Supabase 时应用会进入明确标注的演示模式，不会伪造连接。

## 功能

- **邮箱密码认证**：注册、登录、退出，刷新后自动恢复会话；未登录无法进入资源库。
- **概览**：资源总数 / 分类数量 / 收藏数量、最近添加、快速添加入口。
- **全部资源**：搜索（标题、描述、标签、网址）、类型与分类筛选、九种资源类型。
- **分类管理**：分类列表、资源数量与新建分类。
- **收藏夹**：收藏状态写入数据库，可随时取消。
- **资源详情**：类型、分类、标签、添加时间、来源、网址与个人备注。
- **添加资源**：标题、网址、类型、描述、分类、标签、备注；通过数据库函数原子写入标签关联。
- **演示模式**：未配置 Supabase 时可浏览完整 UI，使用内置 Mock 数据，刷新后恢复。

## 技术栈

| 分类 | 选型 |
| --- | --- |
| 框架 | React 19 + TypeScript |
| 构建 | Vite 8 |
| 样式 | Tailwind CSS v4 |
| 图标 | lucide-react |
| 数据库 | Supabase PostgreSQL（RLS + Migration） |
| 认证 | Supabase Auth（邮箱密码） |
| 文件存储 | Supabase Storage（本阶段仅建附件元数据表，未实现上传） |

## 快速开始

```bash
npm install
npm run dev
```

- **没有 Supabase 配置**：打开首页会看到配置说明，可点「以演示模式浏览」体验完整界面。
- **要使用真实数据库**：按 [`supabase/README.md`](supabase/README.md) 创建项目、执行 Migration、配置 `.env.local`，然后重启开发服务器。

```bash
cp .env.example .env.local
# 填写 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 后：
npm run dev
```

手机与电脑在同一局域网时可 `npm run dev -- --host`，访问终端输出的 Network 地址。

## 可用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动开发服务器 |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run preview` | 预览生产构建 |
| `npm run lint` | oxlint 静态检查 |
| `npm run test:db` | PGlite 内存数据库回归测试（不连接 Supabase） |

## 目录结构

```text
.
├── docs/                     # 项目文档
├── supabase/
│   ├── migrations/           # 数据库结构、RLS、RPC（按时间顺序执行）
│   ├── verify_security.sql   # 部署后的只读安全核验
│   └── README.md             # Supabase 初始化与验证说明
├── src/
│   ├── app/
│   │   ├── AppRoot.tsx       # 认证门禁：加载 / 未配置 / 未登录 / 已登录
│   │   └── Workspace.tsx     # 页面导航、弹窗、Toast 编排
│   ├── components/           # layout / resources / ui / 弹窗
│   ├── config/               # 导航、类型元数据、分类配色、项目常量
│   ├── contexts/             # AuthProvider、ResourcesProvider 及 Context
│   ├── data/                 # 保留的 Mock 演示数据
│   ├── hooks/                # useAuth、useResources
│   ├── lib/                  # supabase 客户端与通用工具
│   ├── pages/                # 认证、概览、资源、分类、收藏、设置、详情
│   ├── services/             # 数据访问层：auth / resources / categories / tags / attachments / profile
│   ├── types/                # 领域类型与数据库类型
│   ├── App.tsx               # 仅挂载 AuthProvider + AppRoot
│   ├── index.css
│   └── main.tsx
├── .env.example
├── index.html
└── vite.config.ts
```

更多说明见 [`docs/`](docs/README.md) 与 [`supabase/README.md`](supabase/README.md)。

## 数据访问层

- 页面组件不写 SQL，也不直接调用 Supabase；所有读写集中在 `src/services/`。
- `AuthProvider` 负责会话恢复与登录状态；`ResourcesProvider` 负责资源/分类的加载、乐观更新与错误处理。
- `src/types/database.ts` 与 Migration 保持同步；数据库行通过 `services` 映射为前端领域类型。
- 创建资源使用 `public.create_resource` 数据库函数，在单个事务内写入资源、标签与关联。
- 分类、标签、附件、资料都提供独立 service；当前 UI 只使用了部分能力（见「当前状态」）。

## 安全

- 六张表全部启用 RLS；`profiles` 以 `id`、其余以 `user_id` 判断归属，关联表通过双方父表校验。
- `profiles` 由注册触发器创建，客户端只能读取并更新 `display_name`，不能新增/删除 profile 或改写邮箱。
- `resources.category_id` 使用 `(category_id, user_id)` 复合外键，数据库层保证分类与资源同属一人；触发器做第二层校验。
- `resource_tags` 只允许读取、建立与删除关联；附件路径必须以 `<user_id>/` 开头，UPDATE / DELETE 也校验父资源。
- `create_resource` 为 `security invoker`，只授权 `authenticated`，限制标题、URL 与标签数量。
- 未登录（anon）没有任何表权限，也不能执行 `create_resource`。
- 前端只使用 anon / publishable public key；`service_role` 密钥不会出现在代码或 `VITE_` 变量中，`.env.local` 已被忽略。
- 部署后可用 [`supabase/verify_security.sql`](supabase/verify_security.sql) 做只读核验。

## 当前状态

- [x] Supabase JS、客户端与环境变量模板
- [x] 六张表 Migration、索引、约束、updated_at、用户 profile 触发器
- [x] RLS 策略与关联表权限校验
- [x] 邮箱密码注册 / 登录 / 退出与会话恢复
- [x] 资源、分类、标签、收藏状态接入真实数据库
- [x] 加载状态、错误提示与重试
- [ ] 使用真实 Supabase 项目完成端到端验证（项目已创建，待配置环境变量并部署 Migration）
- [ ] Storage 文件上传
- [ ] 分类重命名 / 删除、资源编辑 / 删除界面
- [ ] 附件管理界面与自动清理

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase 项目 URL |
| `VITE_SUPABASE_ANON_KEY` | anon / publishable 公钥（可公开，受 RLS 限制） |

`.env*` 已在 `.gitignore` 中忽略，模板见 `.env.example`。任何密钥都不要写进源码或提交到仓库。