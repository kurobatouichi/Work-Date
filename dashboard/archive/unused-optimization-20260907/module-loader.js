/**
 * 模块加载器 - 统一管理JS依赖
 * 按功能分组，优化加载顺序
 */

const ModuleLoader = {
  // 核心模块（必须最先加载）
  core: [
    './config.js',
    './config-manager.js',
    './data-loader.js',
    './metrics-core.js'
  ],
  
  // 基础服务
  services: [
    './cloud-storage.js',
    './collaboration-core.js',
    './resource-loader.js'
  ],
  
  // 数据种子
  seeds: [
    './dashboard-seed.js',
    './design-request-seed.js'
  ],
  
  // UI组件
  ui: [
    './ui-components.js',
    './apple-ui.js'
  ],
  
  // 业务模块
  features: [
    './ad-campaign-monitor.js',
    './exposure-operations.js',
    './design-requests.js',
    './action-center.js',
    './funnel-drilldown.js',
    './performance-targets.js',
    './performance-reviews.js',
    './executive-report.js',
    './system-health.js'
  ],
  
  // AI导入功能
  aiImport: [
    './event-ai-import.js',
    './ai-import.js',
    './event-channel-picker.js'
  ],
  
  // 加载单个脚本
  loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = reject;
      document.body.appendChild(script);
    });
  },
  
  // 按顺序加载模块组
  async loadGroup(group) {
    for (const src of this[group]) {
      try {
        await this.loadScript(src);
      } catch (err) {
        console.warn(`加载模块失败: ${src}`, err);
      }
    }
  },
  
  // 初始化：按顺序加载所有模块
  async init() {
    const groups = ['core', 'services', 'seeds', 'ui', 'features', 'aiImport'];
    for (const group of groups) {
      await this.loadGroup(group);
    }
    console.log('✓ 所有模块加载完成');
  }
};

// 自动初始化
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => ModuleLoader.init());
} else {
  ModuleLoader.init();
}
