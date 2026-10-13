---
name: 市场部经营看板
description: V26101005 冷灰画布与 Card Layout 的市场经营工作台
colors:
  accent-blue: "#2563eb"
  accent-blue-hover: "#2563eb"
  accent-blue-soft: "#eff6ff"
  canvas: "#f5f7fa"
  surface: "#ffffff"
  ink: "#202630"
  ink-secondary: "#626d7c"
  ink-muted: "#626d7c"
  divider: "#e3e8ef"
  divider-strong: "#e3e8ef"
  success: "#167348"
  warning: "#9a5b00"
  danger: "#b91c1c"
typography:
  caption:
    fontFamily: "-apple-system, PingFang SC, sans-serif"
    fontSize: "11px"
  control:
    fontFamily: "-apple-system, PingFang SC, sans-serif"
    fontSize: "13px"
  section:
    fontSize: "16px"
  project-title:
    fontSize: "19px"
  detail-title:
    fontSize: "23px"
  mobile-title:
    fontSize: "26px"
  metric:
    fontSize: "28px"
  outcome:
    fontSize: "34px"
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, PingFang SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "30px"
    fontWeight: 650
    lineHeight: 1.03
    letterSpacing: "-0.04em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Display, PingFang SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 650
    lineHeight: 1.28
    letterSpacing: "-0.02em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
    letterSpacing: "-0.006em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, PingFang SC, Helvetica Neue, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 550
    lineHeight: 1.28
    letterSpacing: "0"
rounded:
  status: "6px"
  switch-button: "7px"
  nav-selection: "9px"
  toolbar: "12px"
  record: "16px"
  dialog: "22px"
  control: "10px"
  card: "20px"
  overlay: "20px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  xxl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent-blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.control}"
    padding: "0 14px"
    height: "40px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 10px"
    height: "42px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "24px"
---

# Design System: 市场部经营看板

## Overview

**Creative North Star: "安静的经营工作台"**

这套系统把 Apple 式的克制、留白、字体层级和精密细节翻译成企业经营软件，不复制 Apple 官网的商业页结构。信息的先后关系比图形数量更重要：用户先看经营结果，再看趋势和 AI 判断，最后进入目标、行动和明细。

界面在白色和浅中性表面上工作，仅使用一种高识别度蓝色表示选中、链接和主操作。大标题宽松，工作控件紧凑，低频内容通过折叠、分段工作区和全屏移动端任务渐进披露。

**Key Characteristics:**

- 结论优先，首屏只保留 4 个核心经营结果。
- 暖灰画布、白色卡片、黑白重点与紫色辅助强调。
- 数据密度由任务决定，不使用装饰性卡片堆叠。
- 桌面侧栏图标化，手机端改为底部任务导航。
- 数字、来源、状态和操作始终保持可追溯。

## Colors

色彩采用“中性表面 + 稀缺蓝色”策略，语义色只用于成功、风险和异常状态。

### Primary

- **工作紫** (#2563eb): 链接、导航图标、图表主系列和状态强调。
- **柔和蓝底** (#e8f2ff): 选中态、焦点辅助和轻量提示，不用作大面积装饰。

### Neutral

- **内容黑** (#202630): 大标题、核心指标、主要任务按钮和高优先级文字。
- **次级黑** (#424245): 表格数据、按钮文字和正文强调。
- **说明灰** (#6e6e73): 字段名、辅助说明和日期。
- **画布灰** (#f5f7fa): 工作区背景；次级区域使用 #f6f5f3。
- **精细分隔** (#e5e5ea): 数据行、指标列和区域边界。

### Named Rules

**The One Accent Rule.** 蓝色只表示可点击、已选中或图表主数据；不用多种品牌色装饰同一屏。

## Typography

**Display Font:** SF Pro Display / PingFang SC，回退到 Helvetica Neue 与系统无衬线字体  
**Body Font:** SF Pro Text / PingFang SC，回退到 Helvetica Neue 与系统无衬线字体

**Character:** 使用系统字体的稳定字形和数字对齐能力，靠尺寸、字重和留白建立层级，不靠全大写或夸张字距。

### Hierarchy

- **Display** (650, 30px, 1.2): 页面级标题，字距 -0.025em；手机 26px。
- **Title** (650, 24px, 1.28): 主要工作区和弹窗标题。
- **Section** (650, 16–20px, 1.28): 分析面板、分组与任务标题。
- **Body** (400, 14px, 1.55): 说明和较长内容，阅读宽度控制在 65–75ch。
- **Label** (550, 12px, 1.28): 字段名、按钮、表头和标签，保持自然中文大小写。

### Named Rules

**The Natural Chinese Rule.** 中文界面不用全大写英文眉题或过度字距模仿品牌感。

## Layout

桌面使用 216px 分组侧栏和 72px 顶部指令栏，主内容最大宽度沿用 1320px，页面两侧留白 30px。首页按“标题 → 筛选 → 4 个结果卡片 → 趋势与 AI → 深入分析 → 操作与明细”展开。线索和客户可用对象卡片或完整表格，独立只读详情侧栏承载完整字段。

间距以 4px 为基线，控件内部主要用 8/12/16px，工作区之间用 24/32/48px。1180px 以下收窄侧栏，900px 以下将趋势与 AI 改为纵向，680px 以下使用 64px 底部导航、双列核心指标和单列表单。

## Elevation & Depth

系统默认扁平，优先使用色调差和 1px 分隔线建立层级。普通卡片静止时无阴影；只有浮层菜单、弹窗和确认需要与底层分离的元素使用环境阴影。

### Shadow Vocabulary

- **Ambient Menu** (`0 10px 30px rgba(0,0,0,.07)`): 侧栏子菜单和轻量浮层。
- **Modal Lift** (`0 24px 70px rgba(0,0,0,.14)`): 需要中断当前任务的桌面弹窗。

**The Flat by Default Rule.** 常规表面靠留白、底色和分隔线分层；阴影只用于真正浮起的元素。

## Shapes

控件圆角为 10px，主容器为 20px，档案卡片 16px，桌面浮层 22px。KPI 作为结果卡片按业务优先级排列；小型状态标签、表格和分组仍使用细分隔线。

## Components

### Buttons

- **Shape:** 10px 圆角，常规高度 40px，主要提交操作 44–46px。
- **Primary:** #202630 底、白字，仅给当前任务的主操作；紫色用于关联动作和状态。
- **Secondary:** 白色底、#d2d2d7 边框和 #424245 文字。
- **Hover / Focus:** hover 改变底色，focus-visible 使用 3px 半透明蓝色焦点环。

### Chips

- **Style:** 未选中使用浅灰底或细边框，选中使用白色底 + 蓝色文字。
- **State:** 状态标签可使用绿/黄/红语义色，不把语义色当作品牌装饰。

### Cards / Containers

- **Corner Style:** 主要面板 20px，档案对象 16px；面板内分组用留白与分隔线。
- **Background:** 主表面 #ffffff，工作画布 #f5f7fa，次级区 #f6f5f3。
- **Shadow Strategy:** 静止无阴影；可点击需要强调时只轻微变化底色。
- **Internal Padding:** 16–24px，大型分析面板 28–30px。

### Inputs / Fields

- **Style:** 42px 高、10px 圆角、#d2d2d7 边框和白色底。
- **Focus:** #2563eb 的 3px 半透明焦点环。
- **Error / Disabled:** 错误使用语义红并给出恢复说明；禁用态保留文字并降低透明度。

### Navigation

桌面导航为 216px 分组侧栏，选中态白色/深色内容底与紫色线性图标；沿用现有业务分组。手机端继续使用底部水平导航，同时显示图标与简短文字。

### Result Cards

首页结果使用独立卡片，其中收入为深色重点。设计需求、项目、活动等结果共用白色卡片与清晰数字层级，按业务场景选择密度。对象卡片用于可独立操作的线索/客户；大批比较继续使用完整表格。

## Do's and Don'ts

### Do:

- **Do** 先确定一屏只有一个主判断，再决定图表和数字的显示顺序。
- **Do** 在每个交互控件上保持至少 40px 命中区和可见的键盘焦点。
- **Do** 使用分段工作区、折叠和移动端全屏任务承载复杂流程。
- **Do** 让 AI 解释已计算数据，并在界面上保留来源、范围和过期状态。

### Don't:

- **Don't** 为了显得丰富而恢复同屏 12 张等权 KPI 卡片。
- **Don't** 使用渐变文字、装饰性毛玻璃、彩色光晕或多套图标风格。
- **Don't** 同时使用边框和宽软阴影强调同一张普通卡片。
- **Don't** 把低频设置、完整明细和管理工具常驻在首屏。
