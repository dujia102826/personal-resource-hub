# 目录结构

## 当前结构

```text
personal-resource-hub/
├── docs/                        # 项目文档
│   ├── README.md                # 文档索引
│   ├── setup.md                 # 本地开发与 Supabase 配置
│   └── structure.md             # 本文件
├── public/
│   └── favicon.svg
├── supabase/
│   ├── migrations/
│   │   ├── 20261121000100_init_schema.sql      # 表、索引、触发器、约束
│   │   ├── 20261121000200_rls_policies.sql     # RLS 与表权限
│   │   └── 20261121000300_create_resource_rpc.sql
│   ├── verify_security.sql      # 只读安全核验查询
│   └── README.md                # 项目创建、Migration、RLS 验证
├── src/
│   ├── app/
│   │   ├── AppRoot.tsx          # 认证门禁：加载 / 未配置 / 未登录 / 已登录
│   │   └── Workspace.tsx        # 导航状态、弹窗、Toast 编排
│   ├── components/
│   │   ├── layout/              # AppShell / Sidebar / MobileTopBar / BottomNav
│   │   ├── resources/           # 资源卡片、列表、类型标签、收藏按钮
│   │   ├── ui/                  # Button、Field、Modal、Toast、Loading/Empty/Error 等
│   │   ├── AddResourceDialog.tsx
│   │   └── CategoryDialog.tsx
│   ├── config/
│   │   ├── navigation.ts        # 导航项
│   │   ├── resourceTypes.ts     # 九种资源类型元数据
│   │   ├── categoryAccents.ts   # 分类配色与名称
│   │   └── project.ts           # 项目名称、版本、阶段
│   ├── contexts/
│   │   ├── authContext.ts       # AuthContext 与类型
│   │   ├── AuthProvider.tsx     # 会话恢复、登录/注册/退出
│   │   ├── resourcesContext.ts  # 数据模式与 Context 类型
│   │   └── ResourcesProvider.tsx# 加载、缓存、乐观更新、演示模式
│   ├── data/                    # 保留的 Mock 数据（演示模式使用）
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   └── useResources.ts
│   ├── lib/
│   │   ├── supabase.ts          # 客户端单例与配置检查
│   │   └── utils.ts             # cn、日期、host、标签解析、排序
│   ├── pages/
│   │   ├── AuthPage.tsx         # 登录/注册 + 未配置引导
│   │   ├── DashboardPage.tsx
│   │   ├── ResourcesPage.tsx
│   │   ├── CategoriesPage.tsx
│   │   ├── FavoritesPage.tsx
│   │   ├── SettingsPage.tsx
│   │   └── ResourceDetailPage.tsx
│   ├── services/
│   │   ├── authService.ts       # Supabase Auth 封装与错误翻译
│   │   ├── resourcesService.ts  # 资源 CRUD、收藏、RPC 创建
│   │   ├── categoriesService.ts
│   │   ├── tagsService.ts
│   │   ├── attachmentsService.ts
│   │   ├── profileService.ts
│   │   └── errors.ts            # 统一错误类型与错误码翻译
│   ├── types/
│   │   ├── resource.ts          # 领域类型
│   │   ├── navigation.ts        # PageId / Route
│   │   └── database.ts          # 与 Migration 对应的数据库类型
│   ├── App.tsx                  # 只挂载 AuthProvider + AppRoot
│   ├── index.css
│   └── main.tsx
├── .env.example
├── index.html
├── vite.config.ts
└── README.md
```

## 分层职责

| 目录 | 放什么 | 不放什么 |
| --- | --- | --- |
| `src/pages` | 页面级组件，组合数据与业务 UI | 数据库调用、SQL |
| `src/app` | 认证门禁、页面导航与全局交互编排 | 具体页面内容 |
| `src/components` | 可复用的布局、资源领域与基础 UI | 数据请求 |
| `src/contexts` | 认证会话、资源数据状态与操作 | SQL、页面结构 |
| `src/services` | Supabase 读写、错误翻译、行到领域对象的映射 | React、JSX |
| `src/types` | 领域类型与数据库类型 | 运行期逻辑 |
| `src/data` | 演示用 Mock 数据 | 真实数据访问 |
| `supabase/migrations` | 数据库结构与权限的唯一来源 | 前端代码 |

## 数据流

1. `App.tsx` 只挂载 `AuthProvider` 与 `AppRoot`。
2. `AppRoot` 读取认证状态：
   - 初始化中 → 会话恢复界面；
   - 未配置 Supabase → `AuthPage`（配置说明 + 演示模式入口）；
   - 已配置但未登录 → `AuthPage`（登录/注册）；
   - 已登录 → 以 `session.user.id` 为 key 挂载 `ResourcesProvider` 与 `Workspace`。
3. `ResourcesProvider` 在 Supabase 模式下通过 `services` 拉取资源与分类，提供加载 / 错误 / 重试状态；演示模式下读取 `src/data`。
4. 页面只通过 `useResources()` 读取数据并调用 `addResource` / `toggleFavorite` / `createCategory`。
5. 所有数据库写入都会先经过 RLS；写入失败时错误由 `services/errors.ts` 翻译为中文提示，弹窗或 Toast 展示。
6. 认证状态变化由 `supabase.auth.onAuthStateChange` 推送，退出后整个工作区卸载。

## 数据库

- 表：`profiles`、`categories`、`resources`、`tags`、`resource_tags`、`attachments`，全部 UUID 主键、带 `created_at` / `updated_at`。
- 资源类型为数据库枚举，共九种。
- `resources.category_id` 使用 `(category_id, user_id)` 复合外键，删除分类时只置空 `category_id`；`attachments`、`resource_tags` 随父记录级联删除；用户删除时所有数据级联删除。
- `profiles` 由触发器创建，客户端只能读取并更新 `display_name`；`resource_tags` 不开放 UPDATE；附件路径必须以 `<user_id>/` 开头。
- RLS 策略与权限说明见 [`../supabase/README.md`](../supabase/README.md)。

## 命名与风格约定

- 组件文件 PascalCase，每个文件默认导出一个组件；服务与工具使用 camelCase 命名导出。
- 页面不直接 import `supabase`，只能通过 `hooks` / `contexts` 使用 `services`。
- 数据库字段使用 snake_case，领域对象使用 camelCase，映射集中在各 service 内。
- 颜色角色固定：`slate` 基础色、`indigo` 强调色、`amber` 收藏；类型与分类配色集中在 `config/`。
- 间距以 4px 为基准，卡片 `rounded-xl`，容器 `rounded-2xl`；移动优先布局。