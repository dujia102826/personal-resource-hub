# 本地开发

## 环境要求

- Node.js `^20.19.0` 或 `>=22.12.0`（Vite 8 的要求）
- npm 10 及以上

```bash
node -v
npm -v
```

## 安装与启动

```bash
npm install
npm run dev
```

默认地址为 `http://localhost:5173`，端口被占用时 Vite 会自动顺延并打印实际地址。

## 手机访问

开发服务器默认只监听本机。需要手机访问时：

```bash
npm run dev -- --host
```

终端会列出 `Network` 地址（形如 `http://192.168.x.x:5173`），确保手机与电脑在同一局域网后直接访问该地址。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 开发模式，热更新 |
| `npm run build` | 类型检查 + 生产构建，产物在 `dist/` |
| `npm run preview` | 预览 `dist/` 中的构建结果 |
| `npm run lint` | oxlint 静态检查 |

## 连接 Supabase

1. 创建 Supabase 项目，拿到 Project URL 与 anon public key。
2. 按 [`../supabase/README.md`](../supabase/README.md) 依次执行 `supabase/migrations/` 下的五份 Migration（`0001`–`0005`），并开启邮箱密码登录；`0005` 需要 CREATEROLE 权限，其收尾清理与回滚需要 superuser，见 [`../supabase/DEPLOYMENT_NOTES.md`](../supabase/DEPLOYMENT_NOTES.md)。
3. 复制环境变量模板并填写：

```bash
cp .env.example .env.local
```

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon public key>
```

4. 重启 `npm run dev`，页面会切换为邮箱登录界面。

> 只使用 anon / publishable 公钥。`service_role` 会绕过 RLS，只能放在服务端，不能写进 `VITE_` 变量。

## 数据模式

应用有两种明确的数据模式：

- **Supabase 模式**（已配置环境变量）：登录后通过 `src/services/` 读写数据库，资源、分类、标签、收藏状态都会持久保存；未登录不加载任何资源。
- **演示模式**（未配置环境变量）：使用 `src/data/` 中的 Mock 数据，只保存在当前页面；刷新或点「设置 → 恢复」会回到初始内容。页面顶部有明确标识，不会尝试连接或伪造数据。

两种模式共用同一套页面与组件，区别只在 `src/contexts/ResourcesProvider.tsx` 的数据来源。

## 环境变量

- 本地变量写在 `.env.local`，已在 `.gitignore` 中忽略，不会入库。
- 浏览器端只能读取 `VITE_` 前缀的变量；Supabase 只使用 anon / publishable 公钥，`service_role` 密钥不要出现在前端代码里。
- 新增变量时同步更新 README 的「环境变量」一节。

## 常见问题

**端口被占用**：Vite 会自动换端口，以终端输出为准；也可 `npm run dev -- --port 5174` 指定。

**样式不生效**：确认 `vite.config.ts` 中包含 `tailwindcss()` 插件，且 `src/index.css` 第一行是 `@import 'tailwindcss';`。

**手机打不开**：检查是否使用 `--host` 启动、两台设备是否同一网络，以及系统防火墙是否放行该端口。

**注册后没有直接登录**：Supabase 默认开启邮箱确认。到邮箱点确认链接后再登录，或在 Dashboard 的 Authentication → Providers → Email 中关闭 Confirm email（仅建议本地开发时关闭）。

**登录成功但列表为空**：这是正常的——新账号没有数据。先到「分类管理」新建分类，再添加资源。

**报错 `new row violates row-level security policy`**：会话无效或请求的归属不属于当前用户。确认已登录、Migration 已全部执行，且没有混用其他项目的 key。

**改完 `.env.local` 没生效**：Vite 只在启动时读取环境变量，需要重启开发服务器。