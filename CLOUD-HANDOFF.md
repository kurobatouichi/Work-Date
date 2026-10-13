# 市场工作台交接说明

准备日期：2026-10-13。来源：工作空间当前文件副本，V26101206，含原目录未提交修改，未复制 Git 历史。

## 项目用途
市场渠道、线索、客户、营业额、曝光、活动、设计需求、项目与宣发计划管理。

## 运行与维护
- 本地入口 dashboard/index.html；维护 dashboard/ 的 HTML/CSS/JS。
- 可用 python3 -m http.server 8000 后访问 /dashboard/index.html。
- Node.js 依赖使用 npm ci；检查 npm run check；核心测试 npm test。
- 浏览器测试：安装 Playwright Chromium 后 npm run test:browser；验证依据须单独报告。
- 构建：npm run build，需要 zsh；仅生成业务网站候选包，不发布生产。

## 当前方向
保留现有数据模型、录入、持久化、云端协作接口。V26101206 主宣发模块已包含计划表/月历；PROJECT-MEMORY.md 中“未启用”指旧分支原稿，不要误删当前功能。

## 数据及配置差异
已排除客户/营收/导入数据、内部设计需求、Notion 活动、历史 ZIP、截图、部署密钥与 Git 历史。业务种子为空，服务配置为无凭据占位。原始聊天未迁移，此文件与现有项目记忆用于接续。

## 仍待验
真实 AI、生产权限、跨设备协作不在此副本的验收范围。测试与构建结果见本次 PREPARATION-RESULT.md，不把历史验收当作本轮结果。

## 目标仓库
https://github.com/kurobatouichi/Work-Date 。仓库须为 Private；开发环境名称建议“市场工作台”。安装命令 bash .codex/setup.sh。
