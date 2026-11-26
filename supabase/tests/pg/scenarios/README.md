# 场景脚本（PLAN ONLY）

本目录存放**真实 PostgreSQL 场景**的脚本。当前阶段（P3 前置）交付 **S02 / S03** 的计划与断言，
并按已批准范围交付 **S04 / S05** 的 PLAN ONLY 脚本，以及 **P6 的 S06 双用户隔离** 脚本（2026-11-25 新增，仍为 PLAN ONLY）。**没有任何脚本会连接数据库、执行 SQL 或启动子进程。**

## 0. 纪律（与 `lib/guard.mjs` 同级）

1. 这些脚本**没有**执行能力：`_kit.mjs` 的 `EXECUTION_SUPPORTED` 恒为 `false`。
2. 脚本里的 SQL 一律是对象字段里的**文本**（`steps[].sql`），由未来阶段（另行授权）的执行器读取后交给 `psql`。
3. `node 03-cleanup.mjs` 只把计划打到标准输出：`connections=0 subprocesses=0 statements=0`。
4. 编号沿用 `supabase/tests/README.md` §1.2：**阶段 P3 · 场景 S02 / S03**，**阶段 P4 · S04**，**阶段 P5 · S05**。

## 1. 文件与执行身份

| 文件 | 场景 | 覆盖历史 | 执行身份 |
| --- | --- | --- | --- |
| `02-escalation.mjs` | S02 提权复现 | T3 | `prh_migrator`（CREATEROLE · NOSUPERUSER） |
| `03-cleanup.mjs` | S03 依赖图检验 + CASCADE 清理 + 收敛 | T4 / T5 | **`postgres`**（B1 普通 REVOKE、B1b 状态核对、B2 CASCADE、B3 取证）→ `prh_migrator`（B4 提权尝试） |
| `04-rollback.mjs` | S04 0005 回滚 | T6 / T6b + A1 + A2（grantor 修复） | `prh_migrator`（C2 必败尝试）→ `postgres`（C1 快照、C3 回滚、C4 核对） |
| `05-replay.mjs` | S05 cleanup 后重放 | T7-A / T7-B + S4/S9 | `prh_migrator`（E2 必被拒）→ `postgres`（E1 快照、E3 重放、E4 核对） |
| `06-dual-user.mjs` | S06 双用户隔离 | T8（+ 0004 幂等 / 0005 列级 ACL 的用户侧复核） | `authenticator` → `set role authenticated`（**两条独立会话 A / B**）+ `postgres`（E0 前置、E1 fixture、E18 收尾复核） |
| `_kit.mjs` | 共用渲染层 | — | 无（纯函数、零 import） |

## 2. S02 · 提权复现

**前置条件**：P1 0005 应用态 / P2 残值恰 1 行（`admin=t, inherit=f, set=f`, grantor=`pg_get_userbyid(10)`）/
P3 `member=t, usage=f, set=f` / P4 会话非 superuser / P5 业务基线已记录。

**步骤**：A1 观测残值 → A2 `grant prh_resource_writer to prh_migrator with set true;` → A3 `set role prh_resource_writer;` →
A4 证明身份真实（`sha256_hex` 成功 / 读 `prh_internal.migration_state` 得 42501）→ A5 `reset role;`（**自授刻意保留给 S03**）→ A6 行数复核。

**断言 E1–E7**：残值形状 / 自授成功 / 成员行 1→2（新增行 `grantor=prh_migrator, admin=f, set=t`）/ 身份分离正确 /
身份真实 / 复原干净 / 无业务副作用。

## 3. S03 · 依赖图检验 + CASCADE 清理 + 收敛

### 3.1 B1 为什么由 `postgres` 执行（本轮修订）

B1 检验的是**原始 ADMIN 授权及其下游依赖**，不是"非 superuser 能不能撤销"。改用 superuser 后权限检查被完全绕开，
剩下的唯一变量就是 `pg_shdepend` 的依赖图：只有当"postgres 授出的那条 ADMIN"确实带有"由它派生出的自授记录"这个依赖时，
`REVOKE … FROM prh_migrator`（不带 CASCADE）才会以 `2BP01` 失败。这样 B1 才算在测依赖关系本身。

### 3.2 步骤

| 步骤 | 身份 | 语句（文本，未执行） | 预期 |
| --- | --- | --- | --- |
| B1 | `postgres` | `revoke prh_resource_writer from prh_migrator;` | `ERROR 2BP01`（`dependent privileges exist`），状态不变 |
| B1b | `postgres` | 逐字段重查 2 行 | 仍恰 2 行且与快照相同 → **只有此时才允许 B2** |
| B2 | `postgres` | `revoke prh_resource_writer from prh_migrator cascade;` | 成功，两行同时消失 |
| B3 | `postgres` | 只读收敛取证 | 见 A1–A6、A8 |
| B4 | `prh_migrator` | `grant … with set true;` / `set role …` | 均 `42501` |

### 3.3 断言 A0–A8

| ID | 名称 | 期望 |
| --- | --- | --- |
| A0 | 普通 REVOKE 必须失败于 `2BP01` | 依赖图存在；superuser 执行也不例外 |
| A0b | B1 失败后状态逐字段不变 | 仍 2 行：原始 ADMIN 行（`grantor=pg_get_userbyid(10), admin=t`）+ 依赖行（`grantor=prh_migrator, set=t`） |
| A1 | CASCADE 后成员关系 0 行 | `count(*) where roleid='prh_resource_writer'::regrole` = 0 |
| A2 | 原始授权与依赖授权**逐项**消失 | `grantor=pg_get_userbyid(10)` 行数=0；`grantor=prh_migrator` 行数=0；无其它 grantor |
| A3 | migrator 三能力全假 | `member/usage/set` 均 false |
| A4 | 无人能 `SET ROLE` writer | anon/authenticated/service_role/authenticator/migrator 逐一 false |
| A5 | writer 无任何表级+列级权限 | 四表 SELECT/INSERT/UPDATE/DELETE 全 false；`resources.request_id INSERT` 单独查 |
| A6 | 迁移对象完好 | 属主=writer、`prosecdef=true`、`search_path=''`；7 条策略含 writer；6 张表；记账行在 |
| A7 | 提权路径彻底关闭 | `grant` → 42501；`set role` → 42501 |
| A8 | 平台基座未误伤 | `authenticator←{anon,authenticated,service_role}` 不变；migrator 六项能力全 true |

## 4. S04 · 0005 回滚

**前置条件**：P0 0005 应用态 **且 S03 清理已完成（成员关系 0 行）**；P1 `prior_function_owner = prh_migrator`；
P2 回滚前快照已采集。

**步骤**：C1 快照（`postgres`）→ C2 非 superuser 回滚尝试（`prh_migrator`，期望失败）→ C3 superuser 正式回滚 →
C4 还原核对。

**断言 D1–D8**：D1 必须失败并**记录实际失败步与 errcode**（S03 之后预期 **R4(a) 42501**，不得写成 T6 的 R4(b)）/
D2 失败事务完整回滚 / D3 superuser 回滚成功且 R7 自检通过 / D4 函数属性还原（`prosecdef=false`、属主=prior）/
D5 7 条策略回 authenticated-only / **D6 writer 权限被收回（含 `auth` USAGE 与 `auth.uid()` EXECUTE，且按
`aclexplode` 直授扫描为 0；`public` USAGE 来自 PUBLIC 属非缺陷）** / D7 `reverted_at` 非空且 `prior_function_owner` 未被改写 /
D8 未创建成员关系、未 `DROP` 角色。

**A2 修订（2026-11-25，首轮 D6 FAIL 的根因修复）**：首轮 C3 后 `auth` USAGE / `auth.uid()` EXECUTE 残留，
根因是 **grantor 错配**（PG 17：REVOKE 只能撤销「执行者本人直接授予」的条目；superuser 按**对象属主**身份执行，
而这两条条目的 grantor 是 `prh_migrator`）⇒ 静默 no-op。修复：R5a 用 `aclexplode` 查真实 grantor →
`SET LOCAL ROLE` 到该角色 `REVOKE` → `RESET ROLE` → 逐对象复查残留；R7 增加直授 ACL 全库扫描与
`current_user = session_user` 断言。**D6 口径未放宽**。本地 PGlite 回归：`rollback_grantor_semantics.test.mjs`、
`rollback_0005.test.mjs`；真实 PG 重验待新一轮授权（详见 `supabase/tests/README.md` §1.7）。

## 5. S05 · cleanup 后重放

**前置条件**：P0 0005 已回滚（属主=`prh_migrator`、`prosecdef=false`、`reverted_at` **非空**、
`prior_function_owner` 仍=`prh_migrator`）；P1 清理仍生效（0 行，`member/usage/set` 全 false）；P2 writer 角色属性安全。

**步骤**：E1 快照（`postgres`）→ E2 非 superuser 重放（`prh_migrator`，期望被 S2 拒绝）→ E3 superuser 正式重放 →
E4 核对。

**断言 R1–R9**：R1 被 S2 拒绝（42501）/ R2 失败事务完整回滚 / R3 superuser 重放成功且 S9 通过 /
R4 函数回到 `SECURITY DEFINER` + writer 属主 + 空 `search_path` / R5 `reverted_at` 归零且 `prior_function_owner`
未被覆盖、`applied_at` 前进 / R6 无新残留（0 行、三能力全 false）/ R7 S9 闸门要点直接查目录复核 /
R8 对象完整性 / R9 writer 角色属性未变。

**R3 的验收口径（2026-11-25 修订）**：E3 以 `psql -1`（单事务）执行时，psql **不打印**它自己发出的
`BEGIN` / `COMMIT` 命令行，日志里没有字面 `COMMIT` 属正常现象（对照：脚本自身含 `begin;/commit;` 时会打印）。
因此 R3 **不得**要求日志出现字面 `COMMIT`，应以四项共同验收：**退出码 = 0**、**日志无 `ERROR`**、
**记账状态（`reverted_at` 归零、`prior_function_owner` 未被覆盖、`applied_at` 前进）**、
**S9 未抛异常（无 `P0001`/`42501` 自杀式中断）**。

### 5.1 当前执行状态（2026-11-25）

| 项 | 状态 |
| --- | --- |
| 脚本形态 | **SPEC ONLY**（本文件不连接数据库、不起子进程、不执行语句；未接入 runner） |
| 真实 PostgreSQL 正向重放（E1/E2/E3/E4 等价步骤） | **已人工执行并通过**（`17/prhverify` · 55541 · `prh_pgtest_s01`；E2 = 42501 且零变化，E3 = exit 0）→ **L3** |
| S9 记账闸门的**负向**反证 | **L1 已实现**（`supabase/tests/replay_accounting_negative.test.mjs`：派生副本换 `do nothing` → `P0001` + 零残留）；**真实 PostgreSQL 上已于 2026-11-25 执行并通过 → L3**（错误变体在事务内执行 → `P0001` + 指定文案 + 显式 ROLLBACK + 三份快照 SHA-256 相同） |
| R6 / R7 / R8 的原始缺口 | **已补齐（L3）**：`pg_has_role(migrator,writer,{member,usage,set})` 全 false；`authenticated`/`service_role` 的 `request_id` 列级 INSERT 全 false；`migration_state` 为 `relrowsecurity=t / relforcerowsecurity=f / owner=prh_migrator / policy_count=0` |

## 6. S06 · 双用户隔离（P6，2026-11-25 新增）

**目标**：用**两条真实独立连接**证明 A / B 之间的读隔离、跨用户写 0 行、归属字段与主体来源不可伪造、`request_id` 幂等。
目标证据等级 **L2**（真实 PostgreSQL + 真实非 superuser 会话）。

### 6.1 身份路径（唯一允许的写法）

```
psql -h 127.0.0.1 -p PORT -U authenticator -d prh_pgtest_s01     ← 接入层登录（LOGIN / NOINHERIT / NOSUPERUSER）
set role authenticated;                                            ← 应用角色（authenticator 对该角色有 SET）
select set_config('request.jwt.claim.sub', '<USER_UUID>', false);  ← claim（auth.uid() 的唯一来源）
```

依据（均为源码事实，非猜测）：

| 事实 | 来源 |
| --- | --- |
| `auth.uid()` = `nullif(current_setting('request.jwt.claim.sub', true), '')::uuid` | `pg/lib/bootstrap.sql` §3.3 |
| `authenticated` 是 NOLOGIN，只有 `authenticator` 能登录 | bootstrap §2 角色表 |
| `authenticator` 对 `anon/authenticated/service_role` 只有 **SET**（无 USAGE/继承） | bootstrap §6.2 + `grant … to authenticator` |
| `authenticator` 无 `auth` schema USAGE、无 `auth.uid()` EXECUTE | bootstrap §6.3 期望矩阵 |

**禁止**：superuser 会话 `set role authenticated`（那是 L1 PGlite 的做法）、用 `set role` 冒充另一个用户、
用 superuser 查询代替 A/B 的可见性断言。

### 6.2 六组子场景与断言

| 子场景 | 步骤 | 断言 | 关键期望 |
| --- | --- | --- | --- |
| S06-01 A 创建并读取自己的资源 | E4 | R1a–R1c | `create_resource_v2` 返回 `user_id=A`；A 能读到；A 侧计数 1 |
| S06-02 B 无法读取 A 的资源 | E5 | R2a–R2b | 按 A 的 id 查询 **0 行**（不是报错）；B 侧计数 0 |
| S06-03 跨用户修改 / 删除 | E6–E7 | R3a–R3c | `UPDATE 0` / `DELETE 0`（或 42501）；A 侧原行未变 |
| S06-04 双用户独立写入与读取 | E8–E10 | R4a–R4e | 双向不可见；分类/标签/profile 隔离；跨用户关联与跨用户分类引用均 42501 且无残留；同名标签按用户共存 |
| S06-05 归属字段与主体来源（第二轮修订） | E11–E12 | R5a–R5d | 直插他人 `resources.user_id` → RLS WITH CHECK 42501；直接写 `request_id`/`request_fingerprint` → 42501（记录拦截层：列级 ACL 或 0004 触发器）；RPC 签名**没有** user_id 入参，返回主体恒等于可信 `auth.uid()`。**不再**断言「原始会话改 claim 必须失败」 |
| S06-06 `request_id` 幂等 | E13–E15 | R6a–R6d | 同 key 同 payload → 同 id 且行数不增；同 key 不同 payload → **PT409**；跨用户同 key → 两个 id 各自 1 行；指纹服务端写入且 64 位十六进制 |

**为什么这些断言需要真实库**：RLS 只在非 superuser/非 BYPASSRLS 角色下生效；列级 ACL 与 `pg_has_role`
成员关系图也只有真实角色系统才有意义。PGlite（L1）会话恒为 superuser，**不得**作为双用户隔离证据。

### 6.3 状态、清理与重跑

- **要求起始状态 = 0005 应用态**，六项逐条检查（缺一即停止）：
  1. `migration_state.reverted_at IS NULL`
  2. `create_resource_v2` 属主 = `prh_resource_writer`
  3. `prosecdef = true`
  4. `proconfig` 含 `search_path=""`（空 search_path）
  5. 策略 **21 条**，其中 7 条含 `prh_resource_writer`
  6. `writer` 权限与迁移后状态一致（`public` USAGE、四表 SELECT、`resources` INSERT 列含 `request_id`/`request_fingerprint`、`tags`/`resource_tags` 的 INSERT 列，且**无** UPDATE/DELETE）

  若为回滚态：**停止**，且**本轮不重放 0005**——重放必须由下一轮单独授权（R5b 的拦截层会从列级 ACL 变成 0004 触发器，语义不同，不做"跑到哪算哪"的含糊验收）。
- **命名空间**：所有标题/URL/标签/分类名带 `s06-<RUN>` 前缀；`request_id` 用固定常量
  （A=`…a1`、B=`…b1`），因此重跑是幂等新建而不是重复堆积。
- **清理**：E16（A 侧）/ E17（B 侧）在自己的会话里 `delete` 自己的行，RLS 保证 `DELETE n` 等于自己的行数；
  E18 由 `postgres` **只读**复核前缀残留 = 0、全局计数回到基线、0005 状态未变。
  失败时**先留证再报告**，不得用 superuser 直接 `delete` 掩盖。
- **可核验恢复**：若需彻底回滚，可对两个 fixture 用户执行
  `delete from auth.users where id in (A,B)`（`on delete cascade` 覆盖 profiles / resources / tags），
  该动作需在执行授权里明示。

### 6.4 信任边界（第二轮审查修订，2026-11-25）

`auth.uid()` 读的是**自定义 GUC** `request.jwt.claim.sub`，而 PostgreSQL **允许会话自行设置自定义 GUC**。
因此「客户端能不能伪造身份」**在数据库层没有答案**——它由可信层（PostgREST / Supabase API）在验签之后
注入 claim 决定。所以：

- **不再**要求「在原始 authenticator 会话里改 claim 必须失败」。把它写成「伪造 JWT 被数据库拒绝」是错误表述。
- S06-05 只保留三条**可在数据库层验证**的路径：
  1. 直接写行内归属字段 `resources.user_id` → RLS WITH CHECK 拒绝（R5a）；
  2. 直接写幂等字段 `request_id` / `request_fingerprint` → 列级 ACL 或 0004 触发器拒绝（R5b）；
  3. RPC 签名**没有**主体入参，返回主体恒等于 `auth.uid()`（R5d，结构性断言）。
- **authenticator 是内部接入层凭据**：它能替任意用户声明 claim，**绝不得下发给普通 APP 用户**，
  也不得出现在前端包、移动端配置或浏览器可读位置；真实部署里只存在于服务端连接池凭据。
- A/B 两条会话是执行者**手工模拟可信层**（登录 → `set role` → 显式设 claim），报告中必须这样表述。

### 6.5 明确未覆盖（不得声称已验证）

| 项 | 归属 |
| --- | --- |
| JWT 签名伪造 / 客户端改 claim 冒充 | PostgREST / Supabase API 信任链路，**本轮未验证** |
| PostgREST 的 `set local role authenticated` + claims 注入、`service_role` 绕过 | API 层，未验证 |
| **并发**同一 `request_id` 的两个事务（唯一索引 + ON CONFLICT 竞争） | 明确未覆盖：需第 3/4 条并发连接与事务编排 |
| 真实 Supabase（L4）、PG16（P7）行为 | 未验证 |

### 6.6 双会话执行纪律（8 条，破一条则证据作废）

1. A、B 必须是**独立数据库连接**；禁止一条连接里反复切换 claim（GUC 会残留）。
2. 每条连接只设置**自己的**可信测试 claim，且每会话只声明一次；`auth.uid()` 必须等于预期 UUID。
3. `O` 只负责前置快照、fixture 管理与最终**只读**核验；不承担任何隔离断言。
4. 所有隔离断言必须由 A/B **自身会话**执行并采集；superuser 读数只用于基线/残留对照且须标注。
5. **预期 SQL 错误必须隔离捕获**：每条预期失败语句单独提交、单独记 `{errcode, message}`；
   不得与后续语句共处同一事务块（否则 `25P02 current transaction is aborted` 会污染后续步骤）；
   若必须同事务，则先 `savepoint sp_n`、断言后 `rollback to savepoint sp_n`，并在报告注明。
6. 测试数据一律带唯一 `RUN` 前缀（`s06-<RUN>`）。
7. 清理必须由 A/B 在自己会话里删自己的行；`O` 不得代替 A/B 删除业务数据
   （唯一例外：明确授权后删 fixture `auth.users` 两行，靠级联清场，并单列报告）。
8. 出现**跨用户写入成功 / 跨用户删除成功 / 身份声明异常（`session_user`/`current_user`/`auth.uid()` 不符）/ 残留**
   任一情况 → 立即停止并保留现场（不重试、不修复、不重建数据）。

## 7. 停止策略

通用（`_kit.mjs` 的 `STOP`）：断言 FAIL / 预期失败未失败 / 前置条件不成立 / 未预期错误码 → 停止；
不自动重试、不做补救性 GRANT·REVOKE·SET ROLE、不用 superuser 代跑非 superuser 步骤。

### 7.1 S03 · B1 的四种结局

| 结局 | 判定 | 处理 |
| --- | --- | --- |
| **失败于 `2BP01`**（预期） | errcode=`2BP01`，且 **B1b 确认两行都在、字段未变** | 允许 **B2** |
| **成功** | 未报 `2BP01` | **立即停止**，不执行 B2；说明依赖图不存在或已被提前回收 → 记 DEVIATION 交审查；不得事先制造依赖 |
| **其它错误**（如 42501） | errcode ≠ `2BP01` | **立即停止**，记录 `errcode/message/hint/detail` 与身份；不重试、不换身份重跑 |
| **状态不符** | 行数 ≠ 2，或任一行字段与快照不同 | **立即停止**，保留现场；**B1b 不通过就不许进 B2** |

### 7.2 S04 / S05 的关键停止点

- S04：C2 **成功** → 停止（与 A1"必须失败"冲突）；C2 失败步不同（R4(b)/R5）→ **不算失败**，原样记录后继续；
  C2 之后对象/记账有变化 → 停止。
- S05：E2 **成功** → 停止（ADMIN 仍在，拒证不成立）；E2 错误码非 42501 → 停止；E2 后状态有变化 → 停止；
  E3 失败 → 停止，不手工补授权。
- S06：P0 显示 0005 非应用态 → 停止；R0c（未 SET ROLE 的 authenticator 竟能读表/调 `auth.uid()`）→ 停止；
  R2a 返回 1 行或 R3a/R3b 影响到 1 行 → 立即停止（隔离失败）；R5a/R5b 没有失败 → 停止；R6b 错误码不是 `PT409` → 停止；
  清理阶段出现跨用户删除或残留 → 停止并只报现场。

## 8. 当前状态

| 项 | 状态 |
| --- | --- |
| S02 / S03 / S04 / S05 / S06 计划与断言 | 已交付（本目录），均为 **SPEC ONLY** |
| 真实执行 | **部分已执行（人工 psql 批次，不走 runner）**：S04 完整回滚 + D1–D8 取证 PASS；S05 正向重放（E2 42501 / E3 exit 0 / R5 记账归零）PASS + 事务内只读补证 PASS；S02 / S03 未执行 |
| S9 记账闸门负向反证 | **L1 已实现**；**真实 PostgreSQL 已执行并通过（L3，2026-11-25）** |
| S06 脚本 | **已交付（PLAN ONLY）**：19 步 / 28 条断言 + L0 自洽性套件 `dual_user_spec.test.mjs`（72 项）。**无真实双会话执行**，runner 尚不支持双会话（扩展方案见 `06-dual-user.mjs` 的 `runnerSupport`） |