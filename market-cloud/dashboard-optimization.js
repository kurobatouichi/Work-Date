/**
 * 市场工作台优化模块 V1.0
 * 实现P0优先级功能：
 * 1. 筛选器记忆
 * 2. 周报导出
 * 3. 全字段搜索
 * 4. 必填项标记
 * 5. 保存并新增
 * 6. 最近查看
 * 7. 星标高亮
 */

(function(){
'use strict';

// ============ 1. 筛选器记忆功能 ============
const FILTER_MEMORY_KEY = 'dashboard-filter-memory-v1';
const RECENT_VIEWS_KEY = 'dashboard-recent-views-v1';
const MAX_RECENT_ITEMS = 5;

// 保存筛选器状态
function saveFilterMemory() {
  try {
    const memory = {
      // 看板筛选器
      dashboard: {
        rangeMode: state.filters?.rangeMode,
        rangeStart: state.filters?.rangeStart,
        rangeEnd: state.filters?.rangeEnd,
        tier1: state.filters?.tier1,
        tier2: state.filters?.tier2,
        tier3: state.filters?.tier3
      },
      // 线索筛选器
      leads: {
        tier1: state.listUi?.lead?.tier1,
        tier2: state.listUi?.lead?.tier2,
        activity: state.listUi?.lead?.activity,
        status: state.listUi?.lead?.status,
        grade: state.listUi?.lead?.grade
      },
      // 客户筛选器
      customers: {
        tier1: state.listUi?.customer?.tier1,
        tier2: state.listUi?.customer?.tier2,
        activity: state.listUi?.customer?.activity,
        status: state.listUi?.customer?.status
      },
      // 活动筛选器
      activities: {
        tier1: state.listUi?.activity?.tier1,
        tier2: state.listUi?.activity?.tier2,
        tier3: state.listUi?.activity?.tier3,
        tier4: state.listUi?.activity?.tier4
      },
      // 营业额筛选器
      revenue: {
        tier1: state.listUi?.revenue?.tier1,
        tier2: state.listUi?.revenue?.tier2,
        tier3: state.listUi?.revenue?.tier3
      },
      timestamp: Date.now()
    };
    localStorage.setItem(FILTER_MEMORY_KEY, JSON.stringify(memory));
  } catch(e) {
    console.warn('筛选器记忆保存失败:', e);
  }
}

// 恢复筛选器状态
function loadFilterMemory() {
  try {
    const saved = localStorage.getItem(FILTER_MEMORY_KEY);
    if (!saved) return null;
    
    const memory = JSON.parse(saved);
    // 如果超过24小时，认为过期
    if (Date.now() - memory.timestamp > 24 * 60 * 60 * 1000) {
      return null;
    }
    return memory;
  } catch(e) {
    console.warn('筛选器记忆加载失败:', e);
    return null;
  }
}

// 应用筛选器记忆
function applyFilterMemory() {
  if(window.DASHBOARD_CLOUD || window.DashboardLifecycle){window.DashboardLifecycle?.readPrefs();return;}
  const memory = loadFilterMemory();
  if (!memory) return;
  
  // 恢复看板筛选器
  if (memory.dashboard && state.filters) {
    if (memory.dashboard.rangeMode) state.filters.rangeMode = memory.dashboard.rangeMode;
    if (memory.dashboard.rangeStart) state.filters.rangeStart = memory.dashboard.rangeStart;
    if (memory.dashboard.rangeEnd) state.filters.rangeEnd = memory.dashboard.rangeEnd;
    if (memory.dashboard.tier1) state.filters.tier1 = memory.dashboard.tier1;
    if (memory.dashboard.tier2) state.filters.tier2 = memory.dashboard.tier2;
    if (memory.dashboard.tier3) state.filters.tier3 = memory.dashboard.tier3;
  }
  
  // 恢复线索筛选器
  if (memory.leads && state.listUi?.lead) {
    if (memory.leads.tier1) state.listUi.lead.tier1 = memory.leads.tier1;
    if (memory.leads.tier2) state.listUi.lead.tier2 = memory.leads.tier2;
    if (memory.leads.activity) state.listUi.lead.activity = memory.leads.activity;
    if (memory.leads.status) state.listUi.lead.status = memory.leads.status;
    if (memory.leads.grade) state.listUi.lead.grade = memory.leads.grade;
  }
  
  // 恢复客户筛选器
  if (memory.customers && state.listUi?.customer) {
    if (memory.customers.tier1) state.listUi.customer.tier1 = memory.customers.tier1;
    if (memory.customers.tier2) state.listUi.customer.tier2 = memory.customers.tier2;
    if (memory.customers.activity) state.listUi.customer.activity = memory.customers.activity;
    if (memory.customers.status) state.listUi.customer.status = memory.customers.status;
  }
  
  console.log('✓ 筛选器记忆已恢复');
}

// ============ 2. 最近查看功能 ============
function addRecentView(type, item) {
  try {
    const saved = localStorage.getItem(RECENT_VIEWS_KEY);
    let recent = saved ? JSON.parse(saved) : [];
    
    // 构造记录
    const record = {
      type: type, // 'lead' | 'customer' | 'activity'
      id: item.id || item.code,
      name: item.company || item.customer || item.name,
      tier1: item.tier1_name || '',
      timestamp: Date.now()
    };
    
    // 去重：移除相同type和id的旧记录
    recent = recent.filter(r => !(r.type === type && r.id === record.id));
    
    // 添加到开头
    recent.unshift(record);
    
    // 只保留最近5条
    recent = recent.slice(0, MAX_RECENT_ITEMS);
    
    localStorage.setItem(RECENT_VIEWS_KEY, JSON.stringify(recent));
    
    // 刷新侧边栏显示
    renderRecentViews();
  } catch(e) {
    console.warn('最近查看保存失败:', e);
  }
}

function getRecentViews() {
  try {
    const saved = localStorage.getItem(RECENT_VIEWS_KEY);
    if (!saved) return [];
    const recent = JSON.parse(saved);
    // 只返回最近24小时内的
    return recent.filter(r => Date.now() - r.timestamp < 24 * 60 * 60 * 1000);
  } catch(e) {
    return [];
  }
}

function renderRecentViews() {
  const container = document.getElementById('recent-views-list');
  if (!container) return;
  
  const recent = getRecentViews();
  if (recent.length === 0) {
    container.innerHTML = '<div class="recent-views-empty">暂无最近查看</div>';
    return;
  }
  
  const icons = {
    lead: '📋',
    customer: '👤',
    activity: '📊'
  };
  
  const labels = {
    lead: '线索',
    customer: '客户',
    activity: '活动'
  };
  
  container.innerHTML = recent.map(r => `
    <div class="recent-view-item" data-type="${r.type}" data-id="${r.id}">
      <span class="recent-view-icon">${icons[r.type] || '📄'}</span>
      <div class="recent-view-info">
        <div class="recent-view-name">${r.name}</div>
        <div class="recent-view-meta">${labels[r.type]} · ${r.tier1}</div>
      </div>
    </div>
  `).join('');
  
  // 绑定点击事件
  container.querySelectorAll('.recent-view-item').forEach(item => {
    item.addEventListener('click', () => {
      const type = item.dataset.type;
      const id = item.dataset.id;
      jumpToItem(type, id);
    });
  });
}

function jumpToItem(type, id) {
  // 跳转到对应的条目并高亮
  if (type === 'lead') {
    switchView('entry-lead');
    setTimeout(() => {
      const row = document.querySelector(`#lead-list tr[data-id="${id}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('highlight-flash');
        setTimeout(() => row.classList.remove('highlight-flash'), 2000);
      }
    }, 100);
  } else if (type === 'customer') {
    switchView('entry-cust');
    setTimeout(() => {
      const row = document.querySelector(`#customer-list tr[data-id="${id}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('highlight-flash');
        setTimeout(() => row.classList.remove('highlight-flash'), 2000);
      }
    }, 100);
  } else if (type === 'activity') {
    switchView('entry-act');
    setTimeout(() => {
      const row = document.querySelector(`#activity-list tr[data-code="${id}"]`);
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        row.classList.add('highlight-flash');
        setTimeout(() => row.classList.remove('highlight-flash'), 2000);
      }
    }, 100);
  }
}

// ============ 3. 周报导出功能 ============
function generateWeeklyReport() {
  // 计算本周的日期范围
  const now = new Date();
  const dayOfWeek = now.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);
  
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 999);
  
  const weekStart = formatDate(monday, 'yyyy-MM-dd');
  const weekEnd = formatDate(sunday, 'yyyy-MM-dd');
  
  // 筛选本周数据
  const weekLeads = (state.data.leads || []).filter(l => {
    const created = new Date(l.created_at);
    return created >= monday && created <= sunday;
  });
  
  const weekCustomers = (state.data.customers || []).filter(c => {
    const created = new Date(c.created_at);
    return created >= monday && created <= sunday;
  });
  
  const weekActivities = (state.data.activities || []).filter(a => {
    const start = new Date(a.start_date);
    return start >= monday && start <= sunday;
  });
  
  // 统计数据
  const stats = {
    leads: {
      total: weekLeads.length,
      valid: weekLeads.filter(l => l.status === '有效线索').length,
      gradeA: weekLeads.filter(l => l.grade === 'A').length,
      gradeB: weekLeads.filter(l => l.grade === 'B').length,
      gradeC: weekLeads.filter(l => l.grade === 'C').length
    },
    customers: {
      total: weekCustomers.length,
      signed: weekCustomers.filter(c => c.status === '已签约').length,
      negotiating: weekCustomers.filter(c => c.status === '商务洽谈').length
    },
    activities: {
      total: weekActivities.length,
      channels: [...new Set(weekActivities.map(a => a.tier1_name))].join('、')
    }
  };
  
  // 生成报告文本
  const report = `
【市场周报】${weekStart} 至 ${weekEnd}

一、线索情况
• 新增线索：${stats.leads.total} 条
• 有效线索：${stats.leads.valid} 条
• A 级线索：${stats.leads.gradeA} 条
• B 级线索：${stats.leads.gradeB} 条
• C 级线索：${stats.leads.gradeC} 条

二、客户情况
• 新增客户：${stats.customers.total} 家
• 已签约：${stats.customers.signed} 家
• 商务洽谈中：${stats.customers.negotiating} 家

三、市场活动
• 本周活动：${stats.activities.total} 场
• 涉及渠道：${stats.activities.channels || '无'}

---
生成时间：${formatDate(new Date(), 'yyyy-MM-dd HH:mm:ss')}
  `.trim();
  
  return report;
}

function exportWeeklyReport() {
  const report = generateWeeklyReport();
  
  // 创建临时textarea复制到剪贴板
  const textarea = document.createElement('textarea');
  textarea.value = report;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  
  try {
    document.execCommand('copy');
    toast('周报已复制到剪贴板！可直接粘贴到 Notion 或邮件');
    
    // 同时显示预览
    showWeeklyReportPreview(report);
  } catch(e) {
    console.error('复制失败:', e);
    showWeeklyReportPreview(report);
  } finally {
    document.body.removeChild(textarea);
  }
}

function showWeeklyReportPreview(report) {
  const modal = document.createElement('div');
  modal.className = 'weekly-report-modal';
  modal.innerHTML = `
    <div class="weekly-report-backdrop"></div>
    <div class="weekly-report-dialog">
      <div class="weekly-report-header">
        <h3>本周市场周报</h3>
        <button class="weekly-report-close" type="button">×</button>
      </div>
      <div class="weekly-report-body">
        <pre>${report}</pre>
      </div>
      <div class="weekly-report-footer">
        <button class="weekly-report-copy" type="button">复制到剪贴板</button>
        <button class="weekly-report-close-btn" type="button">关闭</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(modal);
  
  // 绑定事件
  modal.querySelector('.weekly-report-close').onclick = () => modal.remove();
  modal.querySelector('.weekly-report-close-btn').onclick = () => modal.remove();
  modal.querySelector('.weekly-report-backdrop').onclick = () => modal.remove();
  modal.querySelector('.weekly-report-copy').onclick = () => {
    const textarea = document.createElement('textarea');
    textarea.value = report;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    toast('已复制到剪贴板');
  };
}

// ============ 4. 全字段搜索功能 ============
function enhanceGlobalSearch() {
  const searchInput = document.getElementById('apple-global-search');
  if (!searchInput) return;
  
  // 更新占位符
  searchInput.placeholder = '搜索公司/联系人/电话/邮箱';
  
  // 增强搜索逻辑
  searchInput.addEventListener('input', debounce(function(e) {
    const query = e.target.value.trim().toLowerCase();
    if (!query) return;
    
    // 在当前视图执行全字段搜索
    const currentView = getCurrentView();
    performGlobalSearch(query, currentView);
  }, 300));
}

function performGlobalSearch(query, view) {
  if (view === 'entry-lead') {
    // 线索搜索：公司、联系人、电话、邮箱、官网、画像
    const leads = state.data.leads || [];
    const matches = leads.filter(l => {
      const fields = [
        l.company,
        l.contact_person,
        l.contact_phone,
        l.contact_email,
        l.website,
        l.profile,
        l.requirement,
        l.note
      ].map(f => String(f || '').toLowerCase());
      
      return fields.some(f => f.includes(query));
    });
    
    // 更新列表显示（调用现有的筛选函数）
    state.listUi.lead.q = query;
    renderLeadList();
    
  } else if (view === 'entry-cust') {
    // 客户搜索：客户名、联系人、电话、邮箱、产品
    const customers = state.data.customers || [];
    const matches = customers.filter(c => {
      const fields = [
        c.customer,
        c.contact_person,
        c.contact_phone,
        c.contact_email,
        c.product,
        c.note
      ].map(f => String(f || '').toLowerCase());
      
      return fields.some(f => f.includes(query));
    });
    
    state.listUi.customer.q = query;
    renderCustomerList();
    
  } else if (view === 'entry-act') {
    // 活动搜索：三级渠道、编码、渠道名
    const activities = state.data.activities || [];
    const matches = activities.filter(a => {
      const fields = [
        a.tier3,
        a.code,
        a.tier1_name,
        a.tier2_name,
        a.tier3_name,
        a.tier4_name
      ].map(f => String(f || '').toLowerCase());
      
      return fields.some(f => f.includes(query));
    });
    
    state.listUi.activity.q = query;
    renderActivityList();
  }
}

// ============ 5. 必填项标记功能 ============
function markRequiredFields() {
  // 为所有表单添加必填项标记
  document.querySelectorAll('input[required], select[required], textarea[required]').forEach(field => {
    const label = field.closest('.fld')?.querySelector('label');
    if (label && !label.querySelector('.required-mark')) {
      const mark = document.createElement('span');
      mark.className = 'required-mark';
      mark.textContent = ' *';
      mark.style.color = '#ff3b30';
      label.appendChild(mark);
    }
  });
  
  // 为新增线索表单添加必填标记
  const leadFormFields = [
    'lead-form-company',
    'lead-form-industry',
    'lead-form-source',
    'lead-form-contact',
    'lead-form-phone'
  ];
  
  leadFormFields.forEach(id => {
    const field = document.getElementById(id);
    if (field) {
      field.setAttribute('required', 'required');
      const label = field.closest('.fld')?.querySelector('label');
      if (label && !label.querySelector('.required-mark')) {
        const mark = document.createElement('span');
        mark.className = 'required-mark';
        mark.textContent = ' *';
        mark.style.color = '#ff3b30';
        label.appendChild(mark);
      }
    }
  });
}

// ============ 6. 保存并新增功能 ============
let saveAndNewMode = false;

function enableSaveAndNew(formType) {
  // 在表单底部添加"保存并新增"按钮
  const saveBtn = document.querySelector(`[onclick*="save${formType}"]`);
  if (!saveBtn) return;
  
  const container = saveBtn.parentElement;
  if (container.querySelector('.save-and-new-btn')) return; // 已存在
  
  const saveAndNewBtn = document.createElement('button');
  saveAndNewBtn.className = 'save-and-new-btn';
  saveAndNewBtn.type = 'button';
  saveAndNewBtn.textContent = '保存并新增';
  saveAndNewBtn.style.marginLeft = '8px';
  
  saveAndNewBtn.onclick = () => {
    saveAndNewMode = true;
    saveBtn.click();
  };
  
  container.appendChild(saveAndNewBtn);
}

// 拦截保存函数，实现保存后继续新增
function wrapSaveFunction(originalSave, formType) {
  return function(...args) {
    const result = originalSave.apply(this, args);
    
    if (saveAndNewMode) {
      saveAndNewMode = false;
      // 清空表单，保持打开状态
      setTimeout(() => {
        resetForm(formType);
        toast('已保存，可继续录入下一条');
      }, 300);
    }
    
    return result;
  };
}

function resetForm(formType) {
  // 清空表单字段，但保留渠道等筛选条件
  const form = document.querySelector(`.${formType}-form`);
  if (!form) return;
  
  form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], textarea').forEach(field => {
    if (!field.classList.contains('keep-value')) {
      field.value = '';
    }
  });
}

// ============ 7. 星标高亮功能 ============
function enhanceStarredItems() {
  // 为星标线索添加高亮背景
  const leadRows = document.querySelectorAll('#lead-list tr');
  leadRows.forEach(row => {
    const id = row.dataset.id;
    if (!id) return;
    
    const lead = state.data.leads.find(l => String(l.id) === String(id));
    if (lead && lead.starred) {
      row.classList.add('starred-row');
    } else {
      row.classList.remove('starred-row');
    }
  });
  
  // 为星标客户添加高亮背景
  const customerRows = document.querySelectorAll('#customer-list tr');
  customerRows.forEach(row => {
    const id = row.dataset.id;
    if (!id) return;
    
    const customer = state.data.customers.find(c => String(c.id) === String(id));
    if (customer && customer.starred) {
      row.classList.add('starred-row');
    } else {
      row.classList.remove('starred-row');
    }
  });
}

// ============ 工具函数 ============
function debounce(func, wait) {
  let timeout;
  return function(...args) {
    clearTimeout(timeout);
    timeout = setTimeout(() => func.apply(this, args), wait);
  };
}

function formatDate(date, format) {
  const pad = n => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const hours = pad(date.getHours());
  const minutes = pad(date.getMinutes());
  const seconds = pad(date.getSeconds());
  
  return format
    .replace('yyyy', year)
    .replace('MM', month)
    .replace('dd', day)
    .replace('HH', hours)
    .replace('mm', minutes)
    .replace('ss', seconds);
}

function getCurrentView() {
  const activeTab = document.querySelector('.tabbar button.active');
  return activeTab ? activeTab.dataset.view : 'dash';
}

// ============ 初始化 ============
function initOptimizations() {
  console.log('正在加载市场工作台优化模块...');
  
  // 1. 恢复筛选器记忆
  applyFilterMemory();
  
  // 2. 监听筛选器变化，自动保存
  document.addEventListener('change', e => {
    if (e.target.matches('select[id^="f-"], select[id^="lf-"], select[id^="cf-"], select[id^="af-"], select[id^="rf-"]')) {
      saveFilterMemory();
    }
  });
  
  // 3. 增强全局搜索
  enhanceGlobalSearch();
  
  // 4. 标记必填项
  markRequiredFields();
  
  // 5. 渲染最近查看
  renderRecentViews();
  
  // 6. 增强星标显示
  document.addEventListener('dashboard:render-complete', enhanceStarredItems);
  
  // 7. 添加周报导出按钮
  const topbar = document.querySelector('.apple-toolbar');
  if (topbar && !document.getElementById('btn-weekly-report')) {
    const weeklyBtn = document.createElement('button');
    weeklyBtn.id = 'btn-weekly-report';
    weeklyBtn.className = 'apple-command primary';
    weeklyBtn.innerHTML = '<span>生成周报</span>';
    weeklyBtn.onclick = exportWeeklyReport;
    topbar.appendChild(weeklyBtn);
  }
  
  console.log('✓ 市场工作台优化模块加载完成');
}

// 延迟初始化，等待主应用加载完成
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(initOptimizations, 500);
  });
} else {
  setTimeout(initOptimizations, 500);
}

// 导出函数供外部调用
window.dashboardOptimization = {
  saveFilterMemory,
  loadFilterMemory,
  applyFilterMemory,
  addRecentView,
  getRecentViews,
  exportWeeklyReport,
  enhanceStarredItems,
  markRequiredFields
};

})();
