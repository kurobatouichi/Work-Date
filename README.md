> 此仓库为 Codex 云端开发副本，已清空真实业务数据并替换服务配置。先读 [CLOUD-HANDOFF.md](CLOUD-HANDOFF.md)。目标仓库为 kurobatouichi/Work-Date；Codex 云端环境另行配置。

# 市场部经营看板

原生 HTML / CSS / JavaScript 工作台。当前交付版：**V26101206**。

## 分支整合与当前状态

2026-10-12 已核对「全面检查市场数据平台 (5)/(6)」共用工作树并按文件整合。详见 [合入清单](dashboard/docs/branch-integration-20261012/INTEGRATION.md) 和 [项目接续记忆](dashboard/PROJECT-MEMORY.md)。渠道宣发 V2 原稿已归档，尚未启用；主入口继续使用通过回归的原宣发模块。

## 打开与开发

- 直接打开 `dashboard/index.html` 即可运行本地业务；首次打开会将同一浏览器来源的旧业务数据和备份迁到 IndexedDB。
- 云端使用 `market-cloud/index.html` 及同目录资源，需已有服务配置、数据库策略和登录账号。
- 本地维护源为 `dashboard/`。不要直接修改生成的 `market-cloud/dashboard-app.js`。
- 首次迁移期间保持页面打开；看到“正在保存到本机数据库”时等待完成再关闭。JSON 备份可跨路径、浏览器和设备恢复。

## 开发命令

需要 Node.js 和项目已有 Playwright；无需 Vite 或框架。`npm install` 只安装测试依赖，不是打开本地页面的必要步骤。

```sh
npm run check
npm test
npm run test:browser
npm run test:all
npm run build
```

没有系统 Node 时可用 Codex bundled Node 调用 `dashboard/scripts/check.cjs` 或 `dashboard/qa/run-suite.cjs`。浏览器测试在 macOS 沙箱中需要应用授予启动本地服务器/隔离浏览器的权限；不调用用户浏览器、不使用生产账号，外部请求默认阻断。

## 代码组织

| 模块 | 职责 |
| --- | --- |
| `dashboard-app.js` | 状态、业务协调、现有录入与路由兼容接口 |
| `data-runtime.js` | 本地数据版本、IndexedDB 原子保存、迁移、检查点、恢复 |
| `backup-storage.js` | 现有备份界面使用的兼容接口 |
| `business-core.js` | 渠道索引和主来源/均分/全额归因纯函数 |
| `table-workspaces.js` | 列表、筛选、表格拖拽、汇总、营业额趋势 |
| `channel-management.js` | 渠道结构编辑、关联检查、历史标签 |
| `diagnostics.js` / `lifecycle.js` | 脱敏诊断、耗时、恢复界面、账号筛选偏好 |
| 各独立业务脚本 | 宣发、项目、设计、曝光、AI、经营复盘等 |
| `styles/` | tokens / reset / layout / components / views |

脚本仍使用明确顺序的 classic scripts，保持 `file://` 兼容。已提取模块通过原接口协作；无需加载框架。首次渲染完成后主要刷新当前业务页，切换页面再更新其内容。`bind()` 有重复绑定保护。

## 数据与恢复

- IndexedDB 数据库：`marketing-dashboard-data-v1`，对象仓库 `records`；业务数据记录、修订号、校验值和备份列表在同一事务中提交。
- 旧 `marketing-dashboard-v1` / `marketing-dashboard-backups-v1` 只有在迁移和检查点提交成功后才清理；星标迁移检查点保留。
- 普通自动备份最多 20 个，星标不自动清理；打开页面期间每 15 分钟核对检查点，相同数据不重复备份。
- JSON 恢复先校验结构和版本。损坏数据或未来数据版本进入恢复界面，保留原始文本并禁止覆盖；可导出原文或选择完整 JSON 备份恢复。
- 多窗口通过修订号阻止旧数据覆盖新保存；出现冲突先导出未保存草稿，再刷新与核对。
- IndexedDB 不可用时保留旧存储回退。浏览器清理网站数据仍可能清除本机数据库，因此定期导出独立 JSON 备份。
- 编辑与批量修改支持短时撤销，恢复前核对相关字段是否已有新修改；删除保留现有撤销与关联保护。长期恢复使用备份，不使用全数据快照覆盖协作修改。
- 云端继续使用既有队列、三路合并、版本检查及服务端策略；本版没有更改生产权限、数据库或 AI 密钥。

## 诊断与安全

“设置与备份”内可导出诊断或未保存草稿。诊断只包含版本、错误类型和耗时，不含客户记录、账号ID、输入值、令牌或行为回放；草稿是业务备份，应按内部资料保存。

活动附件增加角色检查、路径和存储桶校验；服务端 RLS 仍是最终权限边界。AI沿用账号云端配置，固定不发送CRM名单，默认提示词不能覆盖真实性规则。

本轮保留旧备份和归档，没有删除历史资料。版本管理仅保留本地代码记录，不推送远程；不要将业务种子、配置、日志、备份或导出数据加入公开仓库。

## 发布

运行 `npm run build` 生成带版本号的 ZIP 与 `market-cloud-latest.zip`；包含本地源码生成的云端脚本及依赖资源。构建有锁、源码指纹、语法和 ZIP 检查。

该命令只生成候选包，不发布线上。生产发布、真实账号操作与真实 AI 请求需要另行执行并记录证据。

变更见 `CHANGELOG.md`；本轮验收范围见 `dashboard/ENGINEERING-ACCEPTANCE-20261010.md`。
