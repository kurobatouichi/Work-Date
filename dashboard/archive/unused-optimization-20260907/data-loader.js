/*
 * Data Loader — Marketing Dashboard
 * 按需加载 JSON 数据，替代原有的内联数据 JS 文件
 * 保持 window.DASHBOARD_SEED 全局变量，云端逻辑不变
 */

(async function loadDashboardData() {
  // 如果数据已经加载（可能是从备份或云端），直接返回
  if (window.DASHBOARD_SEED) {
    console.log('[Data Loader] Data already loaded from external source');
    return;
  }

  try {
    const response = await fetch('./data/dashboard-seed.json');
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }
    
    const data = await response.json();
    window.DASHBOARD_SEED = data;
    
    console.log('[Data Loader] Dashboard seed data loaded successfully');
    console.log(`  - Activities: ${data.activities?.length || 0}`);
    console.log(`  - Customers: ${data.customers?.length || 0}`);
    console.log(`  - Exposures: ${data.exposures?.length || 0}`);
    
    // 触发自定义事件，通知其他模块数据已加载
    window.dispatchEvent(new CustomEvent('dashboard:data-ready', { detail: data }));
  } catch (error) {
    console.error('[Data Loader] Failed to load dashboard seed data:', error);
    
    // 降级：尝试加载旧的 JS 文件作为备份
    console.warn('[Data Loader] Attempting fallback to dashboard-seed.js');
    const script = document.createElement('script');
    script.src = './dashboard-seed.js';
    script.onerror = () => {
      console.error('[Data Loader] Fallback also failed. Dashboard may not work correctly.');
    };
    script.onload = () => {
      console.log('[Data Loader] Fallback successful, data loaded from JS file');
      window.dispatchEvent(new CustomEvent('dashboard:data-ready', { detail: window.DASHBOARD_SEED }));
    };
    document.head.appendChild(script);
  }
})();
