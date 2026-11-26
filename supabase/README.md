# Supabase 配置与数据库初始化

本目录存放数据库结构变更（Migration）。前端只通过 `src/services/` 访问 Supabase，不会在这里放任何密钥。

## 1. 创建项目

1. 在 [Supabase](https://supabase.com/dashboard) 新建一个项目，记下 **Project URL** 与 **public key**（anon 或新的 `sb_publishable_...` 公钥）。
2. 打开 **Authentication → Providers → Email**，确认邮箱密码登录已启用。
3. 本地调试阶段可以关闭 **Confirm email**（Authentication → Providers → Email → Confirm email），关闭后注册即可直接登录；开启时注册后需要先点邮件确认链接。
4. 在 **Authentication → URL Configuration** 中把 Site URL 设为 `http://localhost:5173`，并把同一地址加入 Redirect URLs。

## 2. 配置环境变量

```bash
cp .env.example .env.local
```

在 `.env.local` 中填写：

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon 或 publishable 公钥>
```

- `.env.local` 已被 `.gitignore` 忽略，不要提交。
- 只使用 anon / publishable 公钥。`service_role` 会绕过 RLS，只能放在服务端，不能加 `VITE_` 前缀。
- 修改环境变量后需要重启 `npm run dev`。

## 3. 应用 Migration

### 方式 A：Supabase CLI（推荐）

```bash
npx supabase login
npx supabase init          # 如提示已存在 supabase/ 则跳过
npx supabase link --project-ref <project-ref>
npx supabase db push
```

`db push` 会按文件名顺序执行 `migrations/` 下的 SQL：

| 文件 | 内容 |
| --- | --- |
| `20261121000100_init_schema.sql` | 枚举、六张表、复合外键、唯一约束、索引、updated_at 与归属校验触发器、附件路径约束、新用户 profile 触发器 |
| `20261121000200_rls_policies.sql` | 六张表启用 RLS，最小权限策略、关联表双向校验、anon 权限收回 |
| `20261121000300_create_resource_rpc.sql` | `create_resource` 函数：单事务创建资源与标签关联，含输入校验与标签上限 |
| `20261122000100_resource_idempotency.sql` | `create_resource_v2`（`request_id` + 服务端指纹幂等）、request 字段与唯一索引、insert/update 闸门、`sha256_hex` |
| `20261123000100_resource_writer_security.sql` | 专用 `prh_resource_writer` 角色、`create_resource_v2` 改为 SECURITY DEFINER、request 字段收敛为列级白名单、按 `current_user` 判定的 insert 闸门 |

### 方式 B：Dashboard SQL Editor

按上面的文件名顺序，把五个文件的内容依次粘贴执行（顺序不可调整，0005 依赖 0004 新增的列）。执行完可以在 **Table Editor** 看到六张表。

> 0005 不是普通迁移：首次应用需要 CREATEROLE，收尾权限清理、回滚、回滚后重放都必须由 superuser 执行。各步骤的身份要求与已验证/未验证范围见 [DEPLOYMENT_NOTES.md](DEPLOYMENT_NOTES.md)。

> 如果迁移中途失败，先修复报错再重新执行对应文件；这些语句不是全部幂等的，不要跳过失败的文件继续。

## 4. 本地 RPC 回归测试

`create_resource` 的标签边界有独立回归测试，使用内存 PostgreSQL（PGlite），不会连接远程项目：

```bash
npm run test:db
```

覆盖：NULL 标签元素拒绝、失败后事务回滚、空白标签忽略、20 个标签边界、21 个标签拒绝、超限失败后回滚。

## 5. 数据库结构

| 表 | 作用 | 归属 |
| --- | --- | --- |
| `profiles` | 用户资料，注册时由触发器自动创建；客户端只读并可改 `display_name` | `id` → `auth.users.id` |
| `categories` | 用户分类，名称同用户下不区分大小写唯一 | `user_id` |
| `resources` | 收藏的资源，九种类型 | `user_id`，`(category_id, user_id)` 复合外键 → `categories` |
| `tags` | 用户标签，名称同用户下不区分大小写唯一 | `user_id` |
| `resource_tags` | 资源与标签多对多 | 双方父表必须同属一人 |
| `attachments` | 附件元数据（本阶段不做文件上传）；路径必须以 `<user_id>/` 开头 | `user_id`，`resource_id` → `resources` |

资源类型枚举：`article`、`video`、`tool`、`course`、`document`、`website`、`podcast`、`image`、`other`。

## 6. RLS 策略摘要

- 六张表全部 `enable row level security`，没有策略的操作默认拒绝；共 21 条策略。
- `profiles`：只能读取和更新自己的资料，且列权限只允许更新 `display_name`；profile 由注册触发器创建，客户端不能 INSERT / DELETE，也不能改写 `email`。
- `categories` / `resources` / `tags` / `attachments`：`auth.uid() = user_id`，新增与更新都用 `with check` 强制归属本人。
- `resources.category_id` 使用 `(category_id, user_id)` 复合外键引用 `categories(id, user_id)`，数据库层保证分类与资源同属一人；删除分类只置空 `category_id`。
- `resource_tags`：资源与标签必须同时属于 `auth.uid()`，策略对所有命令双向校验；客户端只有 SELECT / INSERT / DELETE，没有 UPDATE。
- `attachments`：SELECT / INSERT / UPDATE / DELETE 均校验所属资源属于本人；`storage_path` 必须为 `<user_id>/...` 且不能包含 `..`。
- 触发器 `ensure_resource_category_owner` / `ensure_attachment_resource_owner` / `ensure_attachment_storage_path` / `ensure_resource_tag_owner` 作为 RLS 之外的第二层校验。
- 函数权限：`create_resource` 只授权 `authenticated`，显式从 `public` / `anon` 撤销；其他辅助函数不对客户端开放。
- `anon` 角色没有任何表权限，未登录只能拿到权限错误；`authenticated` 只能命中自己的行。
- `service_role` 会绕过 RLS，只应在服务端使用。

## 7. 验证隔离（可选）

在 Dashboard SQL Editor（以 postgres 身份运行，绕过 RLS）创建两个测试用户比较麻烦，推荐用前端验证：

1. 用户 A 注册并添加一条资源与一个分类。
2. 退出，用户 B 注册，确认列表为空、看不到 A 的分类。
3. 用 B 的会话直接请求 A 的资源 id（浏览器控制台执行 `supabase.from('resources').select('*').eq('id', '<A 的资源 id>')`），应返回空数组而不是报错或数据。

部署后可执行仓库中的只读脚本 [`verify_security.sql`](verify_security.sql)：它不写库，逐条断言 RLS、策略数量与角色组成、表/列/函数权限、SECURITY DEFINER 属性、`search_path`、`migration_state`、`prh_resource_writer` 边界等 48 项；任一不成立即以异常中止（psql 退出码非 0），全部通过时打印断言总数。用法：

```bash
psql -X -v ON_ERROR_STOP=1 -h <host> -p <port> -U postgres -d <db> -f supabase/verify_security.sql
```

也可手动查询：

```sql
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
```

## 8. 阶段 2.6 安全加固

- `resources` 增加复合外键 `resources_category_owner_fk`，并新增 `categories (id, user_id)` 唯一索引。
- `categories` / `tags` 的唯一索引改为 `lower(btrim(name))`，避免首尾空白绕过重名检查；`create_resource` 的冲突目标同步调整。
- `profiles` 关闭客户端 INSERT / DELETE，UPDATE 仅开放 `display_name` 列；邮箱由 Auth 管理。
- `resource_tags` 关闭 UPDATE 策略与权限，只允许 SELECT / INSERT / DELETE。
- `attachments` 的 UPDATE / DELETE 增加所属资源归属校验；新增存储路径 `<user_id>/...` 校验，禁止 `..`。
- `create_resource` 增加标题、URL、标签数量（最多 20）、NULL 标签元素拒绝与空白标签忽略，并显式撤销 `anon` 执行权限。
- 尚未启用 `FORCE ROW LEVEL SECURITY`：表 owner / 管理角色仍可绕过 RLS，部署后按 `verify_security.sql` 与运维需要评估；不影响 anon / authenticated。

## 9. 本阶段未包含

- Storage bucket 与文件上传：`attachments` 只保存元数据，桶与访问策略在后续阶段添加。
- 社交登录、邮箱模板定制、复杂资料页。
- 分类/资源的编辑与删除界面（服务层已提供接口）。
- 本地 Supabase（Docker）启动脚本。

## 10. 常见问题

**登录报 `Invalid login credentials`**：邮箱或密码错误；若开启了邮箱确认，先完成确认。

**注册成功但没登录**：项目的 Confirm email 处于开启状态，需要先点确认邮件里的链接。

**`new row violates row-level security policy`**：请求的 `user_id` 与当前会话不一致，或没有有效会话。检查是否登录、是否误用了 service_role 之外的旧 key。

**配置后页面仍显示“未配置 Supabase”**：确认变量名拼写为 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`，且重启了开发服务器。

## 11. 安全断言脚本与 CI 证据分层

`verify_security.sql`（P8）与 `.github/workflows/db-verification.yml`（P9）配合使用。CI 把证据分层，**层与层之间不互相替代**：

| 层 | job | 证明什么 | 不能证明什么 |
| --- | --- | --- | --- |
| 静态检查 | `static` | oxlint 通过；断言脚本自身的编号连续性、只读性、无凭据、变异探针可靠 | 任何数据库行为 |
| L0 单元 | `unit` | 纯函数/契约逻辑（错误分类、request_id、payload 等） | SQL 与权限 |
| 闸门 | `guard` | PGlite 安全闸门能拦住越权 SQL 片段 | 真实 PG 的角色语义 |
| L1 | `pglite` | 进程内 WASM Postgres 上的迁移/业务契约 | 真实 ACL、角色成员关系、`SECURITY DEFINER` 真实执行者语义 |
| plan-only | `plan-only` | 分层与场景计划可生成（0 连接、0 子进程、0 语句） | 任何执行结果 |
| L3 | `pg-real`（矩阵 16 / 17） | 真实 PG 上 bootstrap pre → 0001–0004 → 0005（以真实 `prh_migrator` 执行）→ bootstrap post-0005 → `verify_security.sql` 48 条断言；并用"关闭 tags 的 RLS 必须让断言门失败"的负向对照证明门非空转 | JWT/PostgREST 信任链、`service_role` API 绕过、并发 `request_id`、S06 行级隔离行为、Supabase L4 |

CI 约束：`permissions: contents: read`；不使用 secrets（仅 service 容器内一次性口令）；不连接任何生产/托管数据库；任一步骤失败即 job 失败，不使用 `continue-on-error`、不自动重试。

`pg-real` 当前**未**覆盖 `06-dual-user` 双用户场景：`supabase/tests/pg/runner.mjs` 只实现了 `--plan`，真实执行器未实现（该场景的证据来自本地 L3 手工执行，28/28 断言）。这一点在 CI summary 中显式标注，不得当作已由 CI 验证。