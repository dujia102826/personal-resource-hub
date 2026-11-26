# S06 验收证据（提交绑定 64d6228）

本目录存放 **S06 双用户隔离场景** 在真实 PostgreSQL 16 / 17 上执行后的脱敏证据，以及对应的远端 CI 运行记录。

## 证据清单

| 文件 | 内容 |
| --- | --- |
| `S06-PG16-64d6228.md` | PostgreSQL 16.16 执行报告（人读版，28 条断言逐条结果） |
| `S06-PG16-64d6228.json` | 同上，机器可读 |
| `S06-PG17-64d6228.md` | PostgreSQL 17.12 执行报告（人读版） |
| `S06-PG17-64d6228.json` | 同上，机器可读 |
| `CI-64d6228.md` | 该提交在 GitHub Actions 上的运行链接、`headSha`、各 job 结果 |
| `README.md` | 本文件：边界、复现方式、脱敏说明 |

## 绑定关系

| 项 | 值 |
| --- | --- |
| 被测提交（`tested_commit_sha`） | `64d62287326b74f2ddcb474fcceff0baaef129b3` |
| 补丁指纹（10 文件 SHA-256） | `289e93cb13879e0d231df0ba23a310507a30c71aa7c0aeef7baa12cd8cab676c` |
| 分支 | `ci/p8-p9-verification` |
| 执行环境 | 本轮自建一次性集群 `prhs06`（端口 55516 / 55517），执行后已按五项归属核对拆除 |

两份 JSON 的 `tested_commit_sha` 与 `clean_checkout.head` 均为 `64d6228…129b3`，`clean_checkout.porcelain_empty=true`，说明报告产自**该提交的干净检出**，不是脏工作区。

## 复现方式

```bash
# 1) 干净检出到被测提交
git clone --branch ci/p8-p9-verification https://github.com/dujia102826/personal-resource-hub.git
cd personal-resource-hub
git rev-parse HEAD    # 应为 64d62287326b74f2ddcb474fcceff0baaef129b3

# 2) 装依赖并跑静态/单元回归
npm ci
npm run test:unit && npm run test:db:all && npm run test:verify-sql && npm run lint

# 3) 起一次性实例（WSL/本机 PostgreSQL，端口落在 55500–55599 白名单段）
pg_createcluster 16 prhs06 -p 55516 && pg_ctlcluster 16 prhs06 start
pg_createcluster 17 prhs06 -p 55517 && pg_ctlcluster 17 prhs06 start

# 4) 执行 S06（需要显式 ACK + 全部闸门参数）
PRH_PGTEST_ACK=yes node supabase/tests/pg/runner.mjs --execute --scenario=S06 \
  --pg-major=16 --port=55516 --database=prh_pgtest_s06 --cluster=prhs06 \
  --data-dir=/var/lib/postgresql/16/prhs06 \
  --marker=/var/lib/postgresql/16/prhs06/PRH_S06_<runid> \
  --run-id=<runid> --report-dir=<报告输出目录>
```

退出码：`0` = `PASS_CLEANED`，`90` = `HARD_STOP_RETAINED`，`91` = `INFRA_ABORTED_CLEANED|RETAINED`，`92` = `FAIL_RETAINED` / `PASS_TEARDOWN_FAILED`，`2` = 闸门拒绝。

## 脱敏说明

- 报告中不含数据库口令；`prh_migrator` / `authenticator` 的口令按 run-id 现场生成，只写入 WSL 内 `/tmp` 下的 0600 临时口令文件，随集群删除
- 用户名、HOME、Windows 路径已替换为占位符；集群名、端口、数据目录、RUNID 标记为白名单段内的固定值
- 全部用户 UUID、`request_id` 为合成 fixture，不对应任何真实账号

## 明确的边界（不得据本目录证据判定通过）

- JWT 验签/伪造与 PostgREST claims 注入顺序：**未验证**
- `service_role` 经 HTTP API 绕过 RLS：**未验证**
- 并发同一 `request_id` 的竞态：**未验证**
- Supabase 托管环境（L4）：**未验证**
- 本目录证据来自本地一次性实例；CI 覆盖的是同一提交的静态/单元/PGlite/PG16/17 回归矩阵，两者互补，不可互相替代