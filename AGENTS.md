# 市场工作台云端开发规则

- 当前代码副本来源版本 V26101206，主维护源 dashboard/，原生 HTML/CSS/JavaScript。
- 先读 CLOUD-HANDOFF.md 和 dashboard/PROJECT-MEMORY.md。工程状态须以代码核验。
- market-cloud/ 是业务网站构建目录，Codex 云端是开发环境，两者不同。
- 云端副本已清空业务种子、客户、营收、内部设计需求与 Notion 活动记录。不要从生产系统补取数据。
- 使用虚构测试数据；不要调用生产数据库、真实 AI、部署服务或客户账号。
- 不直接修改生成的 market-cloud/dashboard-app.js；改 dashboard/ 后按构建脚本生成。
- npm run check 为语法和引用检查，npm test 为核心测试；浏览器测试为隔离模拟。
- 完成后交付改动、验证结果和未验证边界；发布网站、生产写入需用户另行指令。
