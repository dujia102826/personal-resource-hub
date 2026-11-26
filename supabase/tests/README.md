# 数据库测试分层与证据规则

本文件定义 PRH 数据库测试的**分层**、**编号约定**、**证据等级**与**统计口径**，也是「哪些结论可以写进报告」的规则来源。

- 适用范围：`supabase/tests/**`、`tests/ui/**`、`package.json` 中的测试脚本。
- 修改本文件的规则见第 7 节。

---

## 1. 分层与编号

### 1.1 分层

| 层 | 名称 | 入口 | 环境 | 证据等级 |
| --- | --- | --- | --- | --- |
| **L0** | 纯逻辑测试 | `npm run test:unit` | 无数据库（纯函数 / 前端逻辑） | 仅对自身范围有效 |
| **L1** | PGlite 内存库测试 | `npm run test:db` / `npm run test:db:all` | PGlite 内存实例（**会话恒为 superuser**） | **不能**作为角色 / ACL / definer 的安全证据 |
| **L2** | 真实 PostgreSQL 测试 | `npm run test:pg`（阶段 P0 仅 `--plan`） | 真实 PostgreSQL 实例（尚未配置目标） | 可实现的安全证据来源，通过后才成立 |
| **L3** | PostgreSQL 版本矩阵（16 / 17） | `npm run test:pg -- --execute --scenario=S06 --pg-major=16 \\| 17 …` | 一次性隔离实例（自建集群） | 版本结论的**唯一**来源；两份报告须带同一本地补丁 SHA |
| **L4** | Supabase 真实环境测试 | 无入口（需单独授权） | 真实 Supabase 项目 | 生产验收的**唯一**来源 |

### 1.2 编号约定（三套编号互不混用）

| 编号 | 含义 | 示例 | 说明 |
| --- | --- | --- | --- |
| **阶段 `P0`–`P9`** | 实施步骤 | `P0` 测试入口与分层文档；`P2` 一次性集群 + 平台基座 | 阶段是**工作顺序**，不是测试场景 |
| **场景 `S01`–`S06`** | 真实 PostgreSQL 测试场景 | `S01` 首次应用；`S05` cleanup 后重放 | 场景是**可执行的测试单元** |
| **历史 `T1`–`T8`** | 既有真实 PG17 手工验证记录 | `T4` 普通 `REVOKE` 失败 | **保留原名**，仅作历史证据引用，不带落盘脚本 |

报告的规范写法：**`阶段 P2 · 场景 S01 · 覆盖历史 T1/T2`**。禁止把 `P1` 同时用作「安全闸门阶段」和「首次应用场景」。

阶段全表（`P8`、`P9` 仅列入规划，不代表已授权实施）：

| 阶段 | 工作内容 | 对应场景 | 状态 |
| --- | --- | --- | --- |
| `P0` | 测试入口与分层文档 | — | 已交付 |
| `P1` | 安全闸门与负向用例 | — | 本次交付 |
| `P2` | 一次性 PG 集群、平台基座、首次应用 | `S01` | 未开始 |
| `P3` | 提权复现、CASCADE 清理 | `S02`, `S03` | 未开始 |
| `P4` | 回滚验证 | `S04` | 未开始 |
| `P5` | 记账修复真实 PG 复验 | `S05` | 未开始 |
| `P6` | 双用户隔离 | `S06` | **执行器已入库**（`lib/session.mjs` + `lib/dual.mjs` + `lib/report.mjs` + `--execute` 闸门）；真实双会话在自建隔离实例上执行，逐条断言随脱敏报告归档 |
| `P7` | PostgreSQL 版本矩阵（16 / 17） | `S01`–`S06`（子集） | PG16 与 PG17 各一套自建一次性实例，同一本地补丁 SHA 各跑一次 |
| `P8` | `verify_security.sql` 更新与核对 | — | 仅规划 |
| `P9` | CI 接入与自动化 | — | 仅规划 |

### 1.3 为什么 PGlite 不能作为权限安全证据

1. **会话恒为 superuser。** PGlite 以 `postgres`（内核 bootstrap superuser）建立会话；`check_can_set_role()`、`rolbypassrls`、列级 ACL 的运行期检查对 superuser 短路，因此「迁移执行者能否做某事」这条路径根本不会被触发。
2. **`SET ROLE` 不是非 superuser 会话。** 套件里的 `set role authenticated` 只改 `current_user`，`session_user` 仍是 superuser；它无法复现「非 superuser 会话 + PG16 隐式成员关系（`admin=t / inherit=f / set=f`）」这个组合——而这正是 0005 曾经阻塞的真实原因。
3. **目录查询 ≠ 运行期拒绝。** `has_table_privilege` / `has_column_privilege` / `pg_has_role` / `pg_policy` 断言的只是**目录状态**，不能证明某个会话真的会被拒绝。

因此：

- L1 可以断言：函数属性（`prosecdef` / `proconfig`）、策略集合、ACL 形状、触发器逻辑、幂等与 RLS 的**逻辑**行为。
- L1 **不可以**断言：非 superuser 执行 DDL 的权限路径、`REVOKE … CASCADE` 的依赖图、非 superuser 回滚分支、平台预授权组合。

### 1.4 已知未被真实 PostgreSQL 复验的事项（截至本文件写入时）

| # | 事项 | 现状 |
| --- | --- | --- |
| 1 | **T1–T8 未脚本化** | 历史 T1–T8 的真实 PG17 非 superuser 验证（首次应用、隐式 ADMIN 残留与提权、`REVOKE … CASCADE`、清理后收敛 A1–A6、非 superuser 回滚失败、superuser 回滚、cleanup 后重放、双用户隔离）**只有会话记录，没有可复跑脚本，也没有落盘日志**；脚本化计划见场景 S01–S06。 |
| 2 | **S9 记账闸门：真实 PostgreSQL 只做了正向** | 0005 的 `migration_state` 重放记账修复（`on conflict … do update set reverted_at = null`）与 S9 自检闸门：**正向**重放已在真实 PostgreSQL 17.12（`17/prhverify`）人工执行并通过（**L3**，P5 报告 E3/R5）；S9 的**负向反证**（把 UPSERT 改成 `do nothing` → 断言 `P0001`）目前只有 PGlite 实现（**L1**，`replay_accounting_negative.test.mjs`），**真实 PostgreSQL 上的负向反证尚未执行**，不得标为 L3。 |
| 3 | **PG16 未验证** | 项目声明的 16+ 下限没有任何 PG16 实例证据；既有真实结论全部来自 17.12。阶段 P7 负责此项。 |
| 4 | **Supabase 未验证** | 服务器版本、`postgres` / `supabase_admin` 的实际属性、PostgREST schema cache 均未检查（L4，需单独授权）。 |

**引用规则**：任何报告在引用 L1 结果说明 0005 安全性时，必须同时声明上述缺口；不得把 L1 通过表述为「真实 PostgreSQL 已验证」。

### 1.5 S04 期望修订（A1，2026-11-25 裁定）

**修订原因（实测事实）**：本集群 `prh_internal.migration_state.prior_function_owner = prh_migrator`，即 0005 回滚的 prior owner **就是执行者自己**。回滚脚本 R4(b) 的那句 `grant <prior owner> to prh_resource_writer with set true` 因此变成一次"给自己授权"，历史 T6 的 `permission denied to grant role "<prior owner>"` 只复现于 `prior owner ≠ 执行者` 的集群（T6 当时的 prior owner 是 `postgres`）。更直接的是：**cleanup 之后**，该尝试连 R4(a) 都过不去（`grant prh_resource_writer to prh_migrator with set true` 需要 writer 的 ADMIN，此时已无），必然先以 `42501` 失败于 R4(a)。

**修订前**：

> 非 superuser 回滚在 **R4(b)** 失败（`permission denied to grant role "<prior owner>"`），且事务完整回滚；superuser 回滚全项还原。

**修订后**：

> 非 superuser 回滚**必须失败，且事务完整回滚**；**失败步与 errcode 按前置状态实测记录**：
> - cleanup 之后（P3 已执行）→ 必然失败于 **R4(a)**，`42501`（缺 ADMIN）；
> - cleanup 之前 → 记录实际失败步（R4(b) / R5 之一或更早），**不得套用历史步号**。
>
> 报告必须同时贴出 `prior_function_owner` 与执行者身份，让"为什么不是 R4(b)"成为可核对的事实。

**不改变的**：superuser 回滚的期望不变（R4 superuser 分支不依赖 ADMIN/SET，cleanup 前后都可执行）；`CASCADE` 的必要性结论不变（仍由 S03 实测）。

**影响面**：`supabase/tests/pg/runner.mjs` 中 S04 的 `goal` 与 `deviation` 字段；本节的表述。**不改**任何 Migration、rollback SQL、场景执行身份或断言数量。

**场景脚本现状**：`S02`–`S06` 的 PLAN ONLY 脚本均已就位（`supabase/tests/pg/scenarios/`）；S04 / S05 的等价步骤已由人工 psql 批次在真实集群执行；S02 / S03 仍未在真实集群执行；**S06 已由本轮入库的执行器在自建一次性实例上执行**（见 §1.9）。

### 1.6 S03 的 B1 执行身份修订（2026-11-25 裁定）

**修订前**：B1（普通 `REVOKE`）由 `prh_migrator` 执行，期望 `2BP01 dependent privileges exist`。

**修订后**：B1 由 **`postgres`（superuser）** 执行；`prh_migrator` 只保留收敛后的提权尝试（B4）。

**理由（口径必须写清）**：B1 检验的是**原始 ADMIN 授权及其下游依赖**，不是"非 superuser 能不能撤销"。以 superuser 执行后权限检查被完全绕开，唯一剩余的变量就是 `pg_shdepend` 的依赖图——只有当"postgres 授出的那条 ADMIN"确实带着由它派生出的自授记录时，`REVOKE` 才会以 `2BP01` 失败。这样 B1 才是在测依赖关系本身。

**配套硬约束**：

1. B1 失败后**必须**核对**原始授权与自授记录仍然存在**（恰 2 行，逐字段与快照相同，即断言 A0b），**只有 A0b 通过才允许进入 B2**。
2. B1 **成功**、出现其它错误码、或状态不符 → **一律停止，不自动执行 B2**；记 DEVIATION 交审查，不得事先制造依赖去"修好"它。
3. B2 仍由 `postgres` 执行 `REVOKE … CASCADE`，之后按**来源逐项**验证原始授权与依赖授权均已消失（A2：`grantor = pg_get_userbyid(10)` 与 `grantor = prh_migrator` 各自 0 行）。

**同步范围**：`scenarios/03-cleanup.mjs`（身份、步骤 B1/B1b、断言 A0/A0b/A2、停止策略）、`scenarios/README.md` §1 / §3 / §6.1、`runner.mjs` 的 S03 `executor`/`goal`/`deviation`。**不改**任何 Migration、rollback SQL。

### 1.7 R5a 按原始 grantor 回收 + R7 直授 ACL 扫描（2026-11-25，S04 D6 根因修复）

**现象（真实 PG 17.12 · S04 C3）**：superuser 执行回滚后，`auth` schema `USAGE` 与 `auth.uid()` `EXECUTE` 两条 writer 直授仍然存在 → D6 FAIL。同一脚本里表级/列级/`sha256_hex`/`create_resource_v2` 的撤销全部生效，且**没有 ERROR、没有 `no privileges could be revoked` WARNING**（集群日志 `grep -c` = 0）。

**根因（PG 17 语义，非守卫失效、非动态 SQL 生成错误、非观察口径错误）**：官方 REVOKE 文档 Notes 规定

1. “A user can only revoke privileges that were granted directly by that user.”
2. “If a superuser chooses to issue a GRANT or REVOKE command, the command is performed as though it were issued by the owner of the affected object.”

`auth` / `auth.uid()` 的属主是 bootstrap superuser，而 0005 的两条授权由 `prh_migrator`（在 `auth` 上持 `USAGE`/`EXECUTE` WITH GRANT OPTION）发出 ⇒ ACL 条目 `grantor = prh_migrator`。superuser 按“属主”身份执行 REVOKE，匹配不到该条目 ⇒ **静默 no-op**（superuser 被视为持有全部 grant option，故连告警都不发）。反证：`create_resource_v2` 在 R4 被 `ALTER … OWNER TO prh_migrator` 后，ACL grantor 随之被改写为 `prh_migrator`（回滚前 `…/prh_resource_writer` → 回滚后 `…/prh_migrator`），因此它的撤销反而成功——**属主与 grantor 是否一致，是本次所有撤销成败的唯一分界**。

**修复**：

- `rollback R5a`：用 `aclexplode` 从系统目录查出 writer 条目的真实 grantor，`SET LOCAL ROLE <grantor>` 后执行 `REVOKE`，随即 `RESET ROLE`；区块末尾（`PRH-R5A-AUTH-REVOKE-END` 之前）另加一条表级 `reset role;` 防御，并**逐对象复查残留、有残留直接 `RAISE`**（宁可显式失败，不静默留残）。区块以 `PRH-R5A-AUTH-REVOKE-BEGIN/END` 标记，供测试按标记切片复用，避免测试另写一份口径。
- `rollback R7`：新增**直授 ACL 全库扫描**（schema / table / column / function / database / tablespace，`aclexplode` 逐条取 `grantee / privilege_type / grantor / is_grantable`），并新增 `current_user = session_user`（执行身份未泄漏）断言。扫描只统计 `grantee = prh_resource_writer` 的直授条目，**不**把 PUBLIC 隐式（`grantee = 0`）与角色继承算进来。既有 R7 断言一条未删、未放宽。

**验收口径没有放宽**：D6 仍是“回滚后 writer 不得残留这两项直接权限”；`create_resource_v2` / 表级 / 列级的原断言全部保留。唯一保留的“正常为 true”项仍是 `has_schema_privilege(writer,'public','USAGE')`（来自 PUBLIC，非直授）。

**本地验证与它的边界**：`rollback_grantor_semantics.test.mjs`（27 项）+ `rollback_0005.test.mjs`（29 项）在 PGlite 上通过，覆盖“复现错配 → 标记切片执行修复 → 残留归零 → PUBLIC/继承不误报 → 守卫跳过路径”。但 PGlite 是 WASM 内嵌实例，**不等于**真实集群重验：C3 在真实 PG 17.12 上仍需重跑（需新一轮授权，且前置于 S05 重放以恢复 0005 应用态）。

**同步范围**：`rollback/…rollback.sql`（R5a + R7 + 头部说明）、`scenarios/04-rollback.mjs`（A2 说明、C3 expect、D6 口径）、`tests/rollback_0005.test.mjs`、新增 `tests/rollback_grantor_semantics.test.mjs`、`package.json`（`test:db:all` 增加该套件）、本节与 §2.3 / §4。**未改**任何 Migration。

### 1.8 S9 记账闸门的负向反证（2026-11-25，P5 补齐）

**背景**：此前 `runner.mjs` 与本文件曾称"S4 记账修复与 S9 闸门已在 PGlite **与反证**中验证"，但代码内并不存在反证——`supabase/tests/**` 内没有任何 `P0001` / `do nothing` / sabotage 构造。本轮补齐，并同时修正表述。

**构造方式**（`replay_accounting_negative.test.mjs`，25 项断言）：

1. 读取正式 Migration，按**语句边界**定位 S4 的 UPSERT 块（锚点 `insert into prh_internal.migration_state (migration, prior_function_owner)`）；锚点或 `on conflict (migration) do update` 子句命中数不等于 1 → **立即失败**。
2. 在**内存派生副本**里只把该子句替换为 `on conflict (migration) do nothing;`，并断言：派生副本除该子句外与原文逐字节相同、`do update` 归零而 `do nothing` 唯一、S9 的记账断言字符串仍唯一存在（保证失败来自 S9 而非语法错误）。
3. 用**正式 rollback 文件**构造真实"已回滚"前置状态（`reverted_at` 非空、函数回到 0004 形态、writer 无权限、策略不含 writer）。
4. 执行派生迁移 → 断言 `SQLSTATE = P0001`、消息含 `migration_state still marked as reverted after apply`、且不含其他闸门/语法错误文案。
5. 失败后用显式 `rollback` 收敛并 `select 1` 自证连接可用（不单凭 `db.exec()` 抛错就宣称状态未变），再以 59 行结构化快照逐项比对（记账 / 函数属性 / 21 条策略 / writer 表·列·schema 权限 / 直授 ACL 扫描 / 成员关系 / 角色属性 / 执行身份）。
6. 同一反证重复执行第二次，断言结论与状态均不变；最后用**未修改**的正式迁移做正向对照，证明失败只由 sabotage 造成。

**证据等级**：本条是 **L1（PGlite）**。真实 PostgreSQL 的正向重放已有 **L3** 证据（P5 报告）；真实 PostgreSQL 上的**负向反证已于 2026-11-25 执行并通过 → L3**（错误变体在受控事务内执行 → `P0001` + 指定文案 + `CONTEXT: … at RAISE` + 显式 `ROLLBACK`；事务前后与收尾三份快照 SHA-256 完全相同）。

**纪律**：派生副本只存在于内存，不落盘；正式 Migration 读取前后 SHA-256 比对自证未改。

---

### 1.9 P6 / S06 双用户隔离场景（2026-11-25 交付 SPEC；执行器已入库，可在隔离实例上真实执行）

**交付物（三件）**：`supabase/tests/pg/scenarios/06-dual-user.mjs`（19 步 / 28 条断言 SPEC）+ L0 套件
`supabase/tests/dual_user_spec.test.mjs`（105 项，已接入 `npm run test:unit`）+ 执行器
（`pg/lib/session.mjs` 会话原语、`pg/lib/dual.mjs` 编排与断言归档、`pg/lib/report.mjs` 脱敏报告）。

**身份路径（写死，唯一允许）**：`psql -U authenticator`（LOGIN / NOINHERIT / NOSUPERUSER）→ `set role authenticated`
→ `set_config('request.jwt.claim.sub', <uuid>, false)`。依据全部来自源码：`auth.uid()` 读 `request.jwt.claim.sub`
（bootstrap §3.3）；`authenticated` 是 NOLOGIN；`authenticator` 对三个应用角色只有 SET、且无 `auth` USAGE 与
`auth.uid()` EXECUTE（bootstrap §6.2 / §6.3）。

**为什么不能省掉 authenticator**：从 superuser 会话 `set role authenticated` 是 L1（PGlite）的做法，
其会话恒为 superuser，`set role` 之后 RLS 虽生效但**登录层与权限层都不真实**（README §1.3）；
从 superuser 直接 `set role` 还能顺手绕过列级 ACL 与 `pg_has_role`，使 R5b/R0c 变成假绿。

**断言设计（按实现事实，不按函数名猜）**：

| 断言 | 实现依据 |
| --- | --- |
| R0c `authenticator` 未 SET ROLE 时被拒（42501） | bootstrap §6.3 期望矩阵（`auth` USAGE=false、`auth.uid()` EXECUTE=false） |
| R2a 跨用户按 id 查询返回 **0 行**（不是报错） | 0002 `resources_select_own`（RLS USING 过滤，不报错） |
| R3a/R3b 跨用户 `UPDATE 0` / `DELETE 0` | 0002 `resources_update_own` / `resources_delete_own`；0005 未 revoke DELETE |
| R4c 跨用户关联 42501 / 跨用户分类 42501 | 0002 `resource_tags_insert_own`；0001 `ensure_resource_category_owner`（先于 FK 触发，故是 42501 不是 23503） |
| R5a 直插他人 `resources.user_id` 被拒（归属字段伪造） | 0002 `resources_insert_own` 的 WITH CHECK；0005 仍把 `user_id` 列列入 INSERT 授权，所以这个伪造**能到达** RLS 层被测 |
| R5b 客户端写 `request_id` / `request_fingerprint` 被拒 | 应用态：0005 `grant insert (…不含幂等字段…)` / `grant update (…不含…)`；回滚态：0004 触发器 `enforce_resource_request_insert`。**必须记录实际拦截层** |
| R6b 同 key 不同 payload → `PT409` | 0004 的 `raise exception … using errcode = 'PT409'` |
| R6c 跨用户同 key 互相独立 | 0004 唯一索引 `resources_user_request_unique (user_id, request_id)` |
| R6d 指纹服务端写入 | 0004 `v_fingerprint := public.sha256_hex(v_canonical::text)`（测试**不重算**指纹） |

**信任边界（第二轮审查修订，关键）**：`auth.uid()` 读的是**自定义 GUC**，而 PostgreSQL 允许会话自行设置自定义 GUC
⇒「客户端能否伪造身份」在数据库层**没有答案**，由可信层（PostgREST / Supabase API）验签后注入 claim 决定。
因此 S06 **不再**断言「原始 authenticator 会话改 claim 必须失败」（那是 API 信任链路测试，本轮未验证），
S06-05 只保留三条可验证路径：归属字段 `resources.user_id` → RLS WITH CHECK（R5a）；幂等字段 → 列级 ACL 或 0004 触发器（R5b）；
RPC 无主体入参且返回主体 = 可信 `auth.uid()`（R5d）。**authenticator 是内部接入层凭据，绝不得下发给普通 APP 用户。**

**明确未覆盖**：JWT 签名伪造 / 客户端改 claim 冒充 / PostgREST 的 role-claims 注入与 `service_role` 绕过 / 并发同 `request_id` /
真实 Supabase（L4）/ PG16（P7）。以上任何一条都不得标为已验证。

**双会话执行纪律（8 条）**：独立连接；每连接只设自己的 claim；O 只做前置与只读核验；隔离断言必须由 A/B 自身会话执行；
预期 SQL 错误独立捕获（防 `25P02` 污染，必要时 `savepoint` + `rollback to savepoint`）；唯一 `RUN` 前缀；
清理不得由 O 代替 A/B；出现跨用户写成功 / 跨用户删成功 / 身份声明异常 / 残留 → 立即停止并保留现场。

**0005 应用态前置（六项，缺一即停止）**：`reverted_at IS NULL`、属主 `prh_resource_writer`、`prosecdef=true`、
`search_path` 为空、策略 21 条（7 条含 writer）、writer 权限与迁移后状态一致（含 `resources` INSERT 列含幂等两列、无 UPDATE/DELETE）。
回滚态必须停止，**本轮不重放 0005**，重放需下一轮单独授权。
**证据等级**：目标 L2。本轮**没有任何 L2 证据**——`dual_user_spec.test.mjs` 是 L0（纯静态），
它只证明"SPEC 与源码一致、SPEC 自身闭合"，不证明隔离成立。

**执行器（已入库，与 `--plan` 互不放行）**：

| 组件 | 职责 |
| --- | --- |
| `pg/lib/session.mjs` | 按身份起独立 `psql` 进程（`sudo -u postgres` 走 socket；`authenticator` / `prh_migrator` 走 127.0.0.1 + SCRAM，口令只经 0600 的 `PGPASSFILE`），回收 `{exitCode, errcode, rows, tags}` |
| `pg/lib/dual.mjs` | G1/G2/G3 身份闸门 → bootstrap → 0001–0005 → bootstrap post-0005 → E0–E18 → 残留/状态复核 → G4 → 拆除；28 条断言逐条归档 |
| `pg/lib/report.mjs` | 生成脱敏 `s06-report.md` + `s06-report.json`（含 gates / assertions[28] / counts / residue / teardown / lifecycle_ending / out_of_scope） |
| `runner.mjs` | `--execute --scenario=S06`：先过 `guard.decideExecution()` 四道闸门（参数 / 环境 / 目标 / ACK），再交给 `dual.mjs` |

**端口与版本口径（两处易错点，已写死）**：
- 端口核验用 `current_setting('port')::int`；socket 连接下 `inet_server_port()` 返回 `NULL`，用它会把正常实例判成失败。
- 版本按大版本匹配：`server_version_num / 10000` → 16 / 17（`160016` → 16，`170012` → 17），同时记录精确值。

**收尾矩阵（失败也要分类，不许"跑完就拆"）**：

| lifecycle_ending | 退出码 | 现场 |
| --- | --- | --- |
| `PASS_CLEANED` | 0 | 28 PASS / 0 FAIL / 0 SKIP，且 `pg_dropcluster` 成功后集群确已消失 |
| `HARD_STOP_RETAINED` | 90 | 命中隔离失败类断言（R2/R3/R5a/R5b/R6b/R7a/R7b 等）→ 立即停止、保留实例 |
| `INFRA_ABORTED_CLEANED` / `_RETAINED` | 91 | 闸门或环境自证失败；**只有**独立核对五项归属通过才允许拆除，否则保留现场 |
| `FAIL_RETAINED` / `PASS_TEARDOWN_FAILED` | 92 | 断言未全过，或删除动作失败 |

拆除前必须独立复核**五项**：本轮创建记录（集群名）、版本、名称、数据目录、RUNID 标记文件内容；任一不符即拒绝拆除。
`--plan` 的输出结构与零连接 / 零子进程 / 零语句性质保持不变，只把计数改成按注册表与磁盘双向核对后的真实值。

**执行前置**：`authenticator` 的口令不在仓库里（bootstrap 明确不设口令）；执行器在**本轮自建的一次性集群**上临时设口令，
只写进 WSL 侧 `/tmp` 的 0600 `PGPASSFILE`，收尾随集群一起删除，不落仓库、不进日志、不进报告。
`pg_hba` 必须允许 `127.0.0.1` 口令认证；0005 必须处于**应用态**（G3 复核 `reverted_at IS NULL`）。

---

## 2. 当前接线

### 2.1 `npm run test:unit`（L0，5 套件）

- `error_classification.test.mjs`
- `pending_create_storage.test.mjs`
- `request_id.test.mjs`
- `created_resource_payload.test.mjs`

### 2.2 `npm run test:db`（L1，6 套件，历史入口，语义保持不变）

- `create_resource_tags.test.mjs`
- `resource_management.test.mjs`
- `category_management.test.mjs`
- `tag_management.test.mjs`
- `create_resource_v2.test.mjs`
- `rollback.test.mjs`（0004 回滚）

### 2.3 `npm run test:db:all`（L1，14 套件）

先用 `npm run test:db` 跑完 2.2 的 6 个，再串行执行下列 8 个此前未接入任何脚本的套件：

1. `resource_writer_roles.test.mjs` — writer 角色属性、成员关系、schema / 表 / 列权限、记账行
2. `resource_writer_acl.test.mjs` — 列级 ACL、BYPASSRLS 不绕列权限、受控写入通道
3. `create_resource_v2_definer.test.mjs` — definer 下 `auth.uid()`、anon / authenticated 的 EXECUTE
4. `idempotency_contract.test.mjs` — 幂等契约、跨用户同 `request_id`
5. `legacy_compat.test.mjs` — 旧 RPC 兼容、A/B 隔离
6. `rollback_0005.test.mjs` — 0005 回滚 + 重放 + `reverted_at` 归零 + 直授 ACL 扫描归零
7. `rollback_grantor_semantics.test.mjs` — R5a grantor 语义回归（复现错配 → 修复 → 归零；扫描口径；守卫路径）
8. `replay_accounting_negative.test.mjs` — S9 记账闸门负向反证（UPSERT 换 `do nothing` → `P0001` + 零残留 + 正向对照）

顺序理由：角色属性 → 列级 ACL → definer 行为 → 幂等契约 → 旧接口兼容 → 回滚/重放（最重、且会跨越 apply / rollback / replay 改迁移记账，放最后）→ grantor 语义回归 → 记账负向反证（独立库实例，最后跑）。

### 2.4 `npm run test:pg`（L2 / L3 入口，阶段 P0 仅计划模式）

```bash
npm run test:pg -- --plan     # 打印分层、阶段与场景计划，退出码 0
npm run test:pg -- --help     # 打印用法，退出码 0
```

- 阶段 P0 该入口**不具备任何连接能力**：不建连接、不读环境变量与配置文件、不起子进程、不执行语句。
- 未知参数一律拒绝，退出码 `2`（避免功能未实现时被误当成真实执行入口）。
- 真实执行能力属于阶段 P2 之后的工作，必须先经过安全闸门（见 2.5，阶段 P1）。

### 2.5 `npm run test:pg:guard`（阶段 P1，纯函数安全闸门）

安全闸门是一组**纯函数**：输入普通对象，输出固定形状的判定对象；没有 `import`，不读 `process.env`、不读文件、不起子进程、不建立任何连接。

**阶段能力（必须与结论一起引用）**

- `REAL_EXECUTION_SUPPORTED = false`：P1 **不具备真实执行能力**，也不设计、不开放任何真实执行参数。
- 不存在「放行真实执行」的返回值：最宽的结果是 `mode='preflight'`。
- `PREFLIGHT_IS_AUTHORIZATION = false`：`decidePreflight()` 返回 `ok=true` 时，**只**代表「预检查规则通过」。它**不代表授权**、**不代表数据库连接许可**、**不代表可以执行迁移 / 回滚 / 清理**。
- P2 接线时**不得**把 `decidePreflight().ok` 直接当作执行许可：真实执行入口必须在 P2 重新设计，并独立完成参数、环境、目标与授权条件的完整检查。
- `--plan` 与 `--help` 是计划模式与帮助模式，**绝不放行执行意图**；把它们交给前置检查函数会被明确拒绝（`MODE_NOT_EXECUTABLE`）。
- `runner.mjs` **未引用**本文件。因此「闸门单元测试全绿」只证明判定逻辑正确，**不能**表述为「runner 已受闸门保护」；端到端拦截要等阶段 P2 接线后用负向场景验证。

**判定对象契约**

形状固定为 `{ ok, code, reason, detail, exitCode, mode }`，键顺序固定，且被 `Object.freeze`。退出码：允许 `0`，拒绝 `2`。

**输入与异常契约**

- 输入约定为「普通对象 / 普通数组 + 原始值」。
- 即便如此，公开函数整体包在 try/catch 内：任何内部异常（抛异常 getter、抛异常 `toString`、Proxy 陷阱）都会被收敛为 `REFUSE · reason=INPUT_INVALID`（`describeDecision` 收敛为字符串 `'INPUT_INVALID'`）。
- **不公开原始异常消息**：`detail` 固定为 `'redacted'`。异常消息可能夹带连接串、用户名、主机名、路径或凭据片段，进入公开日志与报告就是二次泄露；内部排查依赖受控的错误分类与安全日志，不依赖对外 `detail`。
- **拒绝结果不回显用户输入值**：`detail` 只放固定字段标识 `argument`（未知 / 重复参数）、`host`、`database`、`user`、`ack`，或端口数值；主机名、库名、用户名、错误 ACK 值、未知参数串一律不原样写出。端口保留数值是因为它是纯数字、无敏感性且便于排障。
- 结论：这些函数**永不抛异常**，调用方无需 try/catch。

**环境对象边界（决定 P2 的接线方式）**

- `decideEnvironment()` 只对 `FORBIDDEN_ENV_VARS` 逐个执行 `Object.prototype.hasOwnProperty.call(env, name)`，即**只检查对象的自有属性**；原型链上的属性一律不看。
- P2 调用时**必须**传入 `process.env` 本体，或 `{ ...process.env }` 这样把变量摊平成自有属性的浅拷贝。
- **不得**传入可能通过原型链继承危险环境变量的对象，例如 `Object.create(process.env)`、或任何用自定义原型包装过的 env 对象：这类对象会让 `hasOwnProperty` 返回 `false`，而下游驱动仍可能读到值，形成「闸门看不见、驱动看得见」的缺口。
- 该约束目前由本文件（文档）与 P1 单元测试（`decideEnvironment` 行为断言）共同约束；真正的接线强制属于阶段 P2。

**闸门规则**（顺序固定：**参数 → 环境 → 目标 → 确认标记**）

| 闸门 | 规则 | 拒绝原因（`reason`） |
| --- | --- | --- |
| 参数 | 只接受 `--plan` / `--help` / `-h`；非数组或空数组、白名单外参数、重复参数一律拒绝 | `ARG_MISSING` / `ARG_UNKNOWN` / `ARG_DUPLICATE` |
| 危险环境 | 42 个变量**任一存在**即拒绝（清单见下） | `ENV_FORBIDDEN_VAR` |
| 主机 | 只允许 loopback 字面量 `127.0.0.1`、`::1`，或绝对 socket 路径（以 `/` 开头且不含 `..` 与 `\`）；**不收录** `localhost`（受 hosts 解析影响，无法静态判定落点） | `HOST_NOT_ALLOWLISTED` |
| 端口 | 必须是整数（不做字符串隐式转换，`NaN` 也拒绝）；保留端口 `5432 / 54320 / 54322 / 55433 / 55434 / 55440` 一律拒绝；只允许 `55500–55599` | `PORT_NOT_INTEGER` / `PORT_RESERVED` / `PORT_OUT_OF_RANGE` |
| 数据库名 | 必须匹配 `^prh_pgtest_[a-z0-9_]{1,32}$` | `DBNAME_NOT_ALLOWED` |
| 目标完整性 | `host` / `port` / `database` / `user` 缺一即拒绝；用户名不得含空白 | `TARGET_MISSING` / `TARGET_INCOMPLETE` / `USER_INVALID` |
| 确认标记 | `PRH_PGTEST_ACK` 必须**精确等于** `yes`（大小写敏感、无空白） | `ACK_MISSING` / `ACK_INVALID` |
| 模式语义 | 前置检查收到 `--plan` / `--help` / `-h` 时拒绝（计划与帮助不是执行模式） | `MODE_NOT_EXECUTABLE` |

**参数语法细则**

| 情形 | 处理 |
| --- | --- |
| 无参数 / 空数组 | `ARG_MISSING` |
| 白名单外的参数（如 `--pg16`、`--run`） | `ARG_UNKNOWN` |
| 同一标志重复（`--plan --plan`、`-h -h`） | `ARG_DUPLICATE` |
| `--help` 与 `-h` 同时出现（互为别名） | `ARG_DUPLICATE` |
| `--plan` 与 `--help` 同时出现（不同标志） | 按 `help` 处理：帮助优先，且帮助永不执行任何动作 |

**危险环境变量清单（42 个 = 37 个 libpq 变量 + 5 个平台变量，按官方语义分组）**

| 分组 | 变量 | 个数 |
| --- | --- | --- |
| 连接目标类 | `PGHOST`、`PGHOSTADDR`、`PGPORT`、`PGDATABASE`、`PGUSER`、`PGSERVICE`、`PGSERVICEFILE`、`PGOPTIONS`、`PGAPPNAME`、`PGCONNECT_TIMEOUT`、`PGTARGETSESSIONATTRS`、`PGLOADBALANCEHOSTS` | 12 |
| 凭据与传输安全类 | `PGPASSWORD`、`PGPASSFILE`、`PGSSLMODE`、`PGREQUIRESSL`、`PGSSLCOMPRESSION`、`PGSSLCERT`、`PGSSLCERTMODE`、`PGSSLKEY`、`PGSSLROOTCERT`、`PGSSLCRL`、`PGSSLCRLDIR`、`PGSSLSNI`、`PGSSLMINPROTOCOLVERSION`、`PGSSLMAXPROTOCOLVERSION`、`PGSSLNEGOTIATION`、`PGREQUIREPEER`、`PGREQUIREAUTH`、`PGGSSENCMODE`、`PGKRBSRVNAME`、`PGGSSLIB`、`PGGSSDELEGATION`、`PGCHANNELBINDING` | 22 |
| 客户端配置目录类 | `PGCLIENTENCODING`、`PGSYSCONFDIR`、`PGLOCALEDIR` | 3 |
| 平台连接串类 | `SUPABASE_URL`、`SUPABASE_ANON_KEY`、`SUPABASE_SERVICE_ROLE_KEY`、`SUPABASE_DB_URL`、`DATABASE_URL` | 5 |

**覆盖范围声明**：本清单对照 PostgreSQL 官方 libpq「Environment Variables」文档，覆盖目标版本 **PG16 与 PG17**（含 PG16 新增的 `PGREQUIREAUTH`、`PGSSLCERTMODE` 与 PG17 新增的 `PGSSLNEGOTIATION`）。**不宣称**覆盖未来 PostgreSQL 版本新增的 `PG*` 变量；升级大版本时必须重新对照官方文档，并同步 `guard.mjs` 的分组常量与测试中的条数断言（当前 12 / 22 / 3 / 5 = 42）。收录范围限于「会影响连接落点、身份、凭据或会话协商」的变量，不做 `PG*` 全量拦截。

**这条闸门的性质**：它是**环境隔离防护**——防止测试进程继承一个已经指向真实库、真实 Supabase 或隐式凭据来源的 shell。它**不是认证，也不是授权机制**；清空这些变量不会让任何目标变得「被允许」。同理，`PRH_PGTEST_ACK=yes` 只是防手滑，不构成授权。

### 2.6 未接入任何 npm 脚本的测试

- `tests/ui/lifecycle.test.mjs`：CDP 浏览器 harness，需本地 dev server 与 Chrome 调试端口，与数据库分层无关，单独运行。

---

## 3. 统计口径

| 指标 | 定义 | 用途 |
| --- | --- | --- |
| **静态断言点** | 源码中 `check(...)` / `expectFailure(...)` / `assert.*` 的**调用点数量** | 只用于规模参考 |
| **执行断言数** | 本次运行**实际到达**的断言数量（含循环与 helper 内部） | 报告主指标 |
| **PASS** | 执行断言中结果为真的数量 | 报告 |
| **FAIL** | 执行断言中结果为假的数量 | 报告；`FAIL > 0` 即失败 |
| **SKIP** | 因条件分支或缺少环境而未执行的断言 | 报告；**必须写明原因** |

**禁止事项**

- 不得把静态断言点当作运行断言数量。
- 不得只报「全绿」而不报四项分项（执行数 / PASS / FAIL / SKIP）。
- 不得把不同层的结果相加成一个「总通过数」（L1 与 L2 的证据等级不同）。

**两种口径的历史测量示例**（同一批文件，数字不同是正常的）：

| 范围 | 静态断言点 | 执行断言数 | 差异原因 |
| --- | --- | --- | --- |
| `test:unit`（5 套件） | 94 | 124 | 部分断言在 helper 与循环内重复执行；`dual_user_spec` 的子场景/策略清单检查在静态循环内展开（64 个调用点 → 72 条执行断言） |
| `test:db`（6 套件） | 97 | 94 | 少量条件分支未触发 |
| 六个新接入套件 | 115 | 108 | 同上 |
| `replay_accounting_negative.test.mjs` | 25 | 25 | 无分支，逐条到达 |

> 上表为历史测量记录，重新运行后以新报告为准；静态列由源码扫描得出，执行列来自当次运行日志。

---

## 4. 命令速查

```bash
npm run test:unit        # L0
npm run test:db          # L1（历史 6 套件）
npm run test:db:all      # L1（14 套件）
npm run test:pg -- --plan  # L2 计划模式（阶段 P0 唯一模式）
npm run test:pg:guard     # L0 纯函数安全闸门单元测试（阶段 P1，无连接）
```

---

## 5. 规划中的结构（尚未创建）

```
supabase/tests/pg/runner.mjs          计划模式（阶段 P0，已交付）
supabase/tests/pg/lib/guard.mjs       安全闸门：环境变量黑名单 / 主机与库名白名单 / 端口区间 / ACK（阶段 P1，已交付）
supabase/tests/pg/lib/guard.test.mjs  闸门单元测试，纯函数无连接（阶段 P1，已交付）
supabase/tests/pg/lib/assert.mjs      断言与结构化结果（阶段 P2）
supabase/tests/pg/lib/cluster.mjs     一次性集群生命周期，名字与端口守卫（阶段 P2）
supabase/tests/pg/lib/bootstrap.sql   平台基座：auth schema / auth.users / auth.uid() / 角色矩阵（阶段 P2）
supabase/tests/pg/scenarios/01..06    场景 S01–S06（阶段 P2–P6）
supabase/tests/pg/manifest.json       迁移与基座文件的 bytes + sha256 完整性（阶段 P2）
supabase/verify_security.sql          补 0004 / 0005 段（阶段 P8，仅规划）
.github/workflows/db-security.yml     CI：PG16 + PG17 matrix（阶段 P9，仅规划）
```

**阶段 P8、P9 仅列入规划，不代表已授权实施**；本轮（阶段 P1）只交付安全闸门纯函数与单元测试。

安全闸门（阶段 P1）已实现七类拒绝：参数白名单与重复检测、42 个 libpq / 平台环境变量黑名单、主机白名单（loopback 字面量或绝对 socket 路径）、端口保留表与专用区间、库名前缀白名单（`prh_pgtest_*`）、显式 ACK、模式语义（`--plan` / `--help` 不是执行模式，`MODE_NOT_EXECUTABLE`）。`REAL_EXECUTION_SUPPORTED` 现为 `true`，含义是"仓库内**存在**真实执行入口"，**不是**"任何环境下都能跑"：真实执行还必须逐项通过
`decideExecution()` 的参数 / 环境 / 目标 / ACK 四道闸门，且 `PREFLIGHT_IS_AUTHORIZATION` 恒为 `false`。

---

## 6. 报告引用模板

引用测试结果时，一句话必须包含五要素：

```
阶段（P0–P9） · 场景（S01–S06，如涉及） · 执行者身份（superuser / 非 superuser 角色名） · 执行断言数（PASS/FAIL/SKIP） · 目标版本（如 17.12）
```

例：

```
阶段 P2 · 场景 S01 · prh_migrator（CREATEROLE · NOSUPERUSER）· 12 执行断言（11 PASS / 0 FAIL / 1 SKIP）· PostgreSQL 17.12
```

引用历史证据时，必须标 `历史` 前缀：

```
历史 T4（真实 PG17.12，会话记录，无落盘脚本）
```

---

## 7. 修改本文件的规则

1. 新增层、改变某层的证据等级、改变编号约定或统计口径，必须单独获批并写明理由。
2. 任何「已通过」的表述升级（例如从 L1 提升为 L2 结论），必须同时提供 L2 的落盘证据路径。
3. 缺口清单（1.4）只允许在对应证据落盘后删行，不允许先删后补。
4. 阶段编号与场景编号不得复用同一符号；新增场景一律顺延 `S07`，不得回收旧号。
