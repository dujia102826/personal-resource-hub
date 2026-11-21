# 项目文档

Personal Resource Hub 的文档统一放在 `docs/` 下，随代码一起维护。

## 索引

| 文档 | 内容 |
| --- | --- |
| [structure.md](structure.md) | 目录结构、分层约定与新增文件的位置 |
| [setup.md](setup.md) | 本地开发环境、Supabase 配置与排查 |
| [../supabase/README.md](../supabase/README.md) | 数据库结构、Migration、RLS 策略与验证 |

## 写作约定

- 使用简体中文，标题层级从 `#` 开始，一篇文档只保留一个一级标题。
- 文件名用小写短横线（如 `data-model.md`），内容变更时同步更新本页索引。
- 涉及命令、路径、变量名时使用代码格式，保持可直接复制执行。
- 与实现不一致的文档视为缺陷：改代码时一并更新文档。