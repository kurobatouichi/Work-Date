/**
 * 市场工作台优化模块 V1.1 - P1功能
 * 新增功能：
 * 1. Excel一键导出（当前筛选结果）
 * 2. 待办提醒功能
 * 3. 渠道关联显示
 */

(function(){
'use strict';

// 引入V1.0基础功能
if (!window.dashboardOptimization) {
  console.error('请先加载 dashboard-optimization.js 基础模块');
  return;
}

const baseOpt = window.dashboardOptimization;

// ========== 本地存储键 ==========
const TODO_LIST_KEY = 'dashboard-todo-list-v1';
const CHANNEL_LINKS_KEY = 'dashboard-channel-links-v1';

// ========== 1. Excel一键导出功能 ==========
function exportToExcel() {
  const currentView = getCurrentView();
  
  let data = [];
  let filename = '';
  let headers = [];
  
  switch(currentView) {
    case 'lead':
      data = getFilteredLeads();
      filename = '线索列表_' + formatDate(new Date(), 'yyyy-MM-dd');
      headers = ['公司名称', '一级渠道', '二级渠道', '活动', '联系人', '电话', '邮箱', '状态', '等级', '创建时间'];
      break;
    case 'customer':
      data = getFilteredCustomers();
      filename = '客户列表_' + formatDate(new Date(), 'yyyy-MM-dd');
      headers = ['客户名称', '一级渠道', '二级渠道', '活动', '联系人', '电话', '产品', '状态', '创建时间'];
      break;
    case 'act':
      data = getFilteredActivities();
      filename = '活动列表_' + formatDate(new Date(), 'yyyy-MM-dd');
      headers = ['活动编码', '一级渠道', '二级渠道', '三级渠道', '四级渠道', '开始日期', '结束日期', '线索数', '客户数'];
      break;
    case 'revenue':
      data = getFilteredRevenue();
      filename = '营业额列表_' + formatDate(new Date(), 'yyyy-MM-dd');
      headers = ['客户', '一级渠道', '二级渠道', '三级渠道', '金额', '月份'];
      break;
    default:
      toast('当前页面不支持导出');
      return;
  }
  
  if (data.length === 0) {
    toast('没有可导出的数据');
    return;
  }
  
  // 生成CSV内容
  const csv = generateCSV(headers, data);
  
  // 下载文件
  downloadCSV(csv, filename + '.csv');
  
  toast(`已导出 ${data.length} 条记录`);
}

function getFilteredLeads() {
  if (!state.data || !state.data.leads) return [];
  
  let leads = state.data.leads;
  const filters = state.listUi?.lead || {};
  
  // 应用筛选器
  if (filters.tier1) leads = leads.filter(l => l.tier1_name === filters.tier1);
  if (filters.tier2) leads = leads.filter(l => l.tier2_name === filters.tier2);
  if (filters.activity) leads = leads.filter(l => l.activity_code === filters.activity);
  if (filters.status) leads = leads.filter(l => l.status === filters.status);
  if (filters.grade) leads = leads.filter(l => l.grade === filters.grade);
  
  // 应用搜索
  const searchTerm = document.querySelector('#global-search')?.value.trim().toLowerCase();
  if (searchTerm) {
    leads = leads.filter(l => 
      (l.company && l.company.toLowerCase().includes(searchTerm)) ||
      (l.contact && l.contact.toLowerCase().includes(searchTerm)) ||
      (l.phone && l.phone.toLowerCase().includes(searchTerm)) ||
      (l.email && l.email.toLowerCase().includes(searchTerm))
    );
  }
  
  return leads.map(l => [
    l.company || '',
    l.tier1_name || '',
    l.tier2_name || '',
    l.activity_name || '',
    l.contact || '',
    l.phone || '',
    l.email || '',
    l.status || '',
    l.grade || '',
    l.created_at || ''
  ]);
}

function getFilteredCustomers() {
  if (!state.data || !state.data.customers) return [];
  
  let customers = state.data.customers;
  const filters = state.listUi?.customer || {};
  
  if (filters.tier1) customers = customers.filter(c => c.tier1_name === filters.tier1);
  if (filters.tier2) customers = customers.filter(c => c.tier2_name === filters.tier2);
  if (filters.activity) customers = customers.filter(c => c.activity_code === filters.activity);
  if (filters.status) customers = customers.filter(c => c.status === filters.status);
  
  const searchTerm = document.querySelector('#global-search')?.value.trim().toLowerCase();
  if (searchTerm) {
    customers = customers.filter(c => 
      (c.customer && c.customer.toLowerCase().includes(searchTerm)) ||
      (c.contact && c.contact.toLowerCase().includes(searchTerm)) ||
      (c.phone && c.phone.toLowerCase().includes(searchTerm))
    );
  }
  
  return customers.map(c => [
    c.customer || '',
    c.tier1_name || '',
    c.tier2_name || '',
    c.activity_name || '',
    c.contact || '',
    c.phone || '',
    c.product || '',
    c.status || '',
    c.created_at || ''
  ]);
}

function getFilteredActivities() {
  if (!state.data || !state.data.activities) return [];
  
  let activities = state.data.activities;
  const filters = state.listUi?.activity || {};
  
  if (filters.tier1) activities = activities.filter(a => a.tier1_name === filters.tier1);
  if (filters.tier2) activities = activities.filter(a => a.tier2_name === filters.tier2);
  if (filters.tier3) activities = activities.filter(a => a.tier3_name === filters.tier3);
  if (filters.tier4) activities = activities.filter(a => a.tier4_name === filters.tier4);
  
  return activities.map(a => [
    a.code || '',
    a.tier1_name || '',
    a.tier2_name || '',
    a.tier3_name || '',
    a.tier4_name || '',
    a.start_date || '',
    a.end_date || '',
    a.lead_count || 0,
    a.customer_count || 0
  ]);
}

function getFilteredRevenue() {
  if (!state.data || !state.data.revenue) return [];
  
  let revenue = state.data.revenue;
  const filters = state.listUi?.revenue || {};
  
  if (filters.tier1) revenue = revenue.filter(r => r.tier1_name === filters.tier1);
  if (filters.tier2) revenue = revenue.filter(r => r.tier2_name === filters.tier2);
  if (filters.tier3) revenue = revenue.filter(r => r.tier3_name === filters.tier3);
  
  return revenue.map(r => [
    r.customer || '',
    r.tier1_name || '',
    r.tier2_name || '',
    r.tier3_name || '',
    r.amount || 0,
    r.month || ''
  ]);
}

function generateCSV(headers, data) {
  const rows = [headers, ...data];
  return rows.map(row => 
    row.map(cell => {
      // 转义包含逗号、引号、换行的单元格
      const str = String(cell);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return '"' + str.replace(/"/g, '""') + '"';
      }
      return str;
    }).join(',')
  ).join('\n');
}

function downloadCSV(content, filename) {
  // 添加UTF-8 BOM以支持中文
  const BOM = '\uFEFF';
  const blob = new Blob([BOM + content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  
  URL.revokeObjectURL(url);
}

// ========== 2. 待办提醒功能 ==========
let todoList = [];
let todoPanel = null;

function initTodoReminder() {
  loadTodoList();
  renderTodoPanel();
  startTodoCheck();
}

function loadTodoList() {
  try {
    const saved = localStorage.getItem(TODO_LIST_KEY);
    todoList = saved ? JSON.parse(saved) : [];
    
    // 清理过期的已完成待办（7天前）
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    todoList = todoList.filter(t => !t.completed || t.completedAt > weekAgo);
    
    saveTodoList();
  } catch(e) {
    console.warn('待办列表加载失败:', e);
    todoList = [];
  }
}

function saveTodoList() {
  try {
    localStorage.setItem(TODO_LIST_KEY, JSON.stringify(todoList));
  } catch(e) {
    console.warn('待办列表保存失败:', e);
  }
}

function renderTodoPanel() {
  if (todoPanel) {
    todoPanel.remove();
  }
  
  todoPanel = document.createElement('div');
  todoPanel.className = 'todo-reminder-panel';
  todoPanel.innerHTML = `
    <div class="todo-reminder-header">
      <h4>待办提醒</h4>
      <button class="todo-add-btn" onclick="dashboardOptimizationP1.showTodoForm()">+</button>
    </div>
    <div class="todo-reminder-list" id="todo-list">
      ${renderTodoList()}
    </div>
  `;
  
  document.body.appendChild(todoPanel);
}

function renderTodoList() {
  if (todoList.length === 0) {
    return '<div class="recent-views-empty">暂无待办事项</div>';
  }
  
  const now = Date.now();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStart = today.getTime();
  const todayEnd = todayStart + 24 * 60 * 60 * 1000;
  
  // 按优先级和时间排序
  const sorted = [...todoList].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    if (a.dueDate && b.dueDate) {
      const aDue = new Date(a.dueDate).getTime();
      const bDue = new Date(b.dueDate).getTime();
      return aDue - bDue;
    }
    return 0;
  });
  
  return sorted.map(todo => {
    const dueDate = todo.dueDate ? new Date(todo.dueDate).getTime() : null;
    let itemClass = 'todo-item';
    let dateClass = 'todo-item-date';
    
    if (!todo.completed && dueDate) {
      if (dueDate < now) {
        itemClass += ' overdue';
        dateClass += ' overdue';
      } else if (dueDate >= todayStart && dueDate < todayEnd) {
        itemClass += ' today';
        dateClass += ' today';
      }
    }
    
    if (todo.completed) {
      itemClass += ' completed';
    }
    
    const dateStr = todo.dueDate ? formatDate(new Date(todo.dueDate), 'MM/dd') : '';
    const checkboxClass = todo.completed ? 'todo-checkbox checked' : 'todo-checkbox';
    
    return `
      <div class="${itemClass}" onclick="dashboardOptimizationP1.toggleTodo('${todo.id}')">
        <div class="todo-item-header">
          <div class="${checkboxClass}"></div>
          <div class="todo-item-title">${escapeHtml(todo.title)}</div>
        </div>
        <div class="todo-item-meta">
          ${dateStr ? `<span class="${dateClass}">📅 ${dateStr}</span>` : ''}
          ${todo.relatedType ? `<span>🔗 ${todo.relatedType}</span>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function showTodoForm(editId = null) {
  const todo = editId ? todoList.find(t => t.id === editId) : null;
  
  const overlay = document.createElement('div');
  overlay.className = 'todo-form-overlay';
  overlay.innerHTML = `
    <div class="todo-form-dialog">
      <h3>${editId ? '编辑待办' : '新增待办'}</h3>
      <div class="todo-form-field">
        <label>待办事项 *</label>
        <input type="text" id="todo-title" value="${todo ? escapeHtml(todo.title) : ''}" placeholder="例如：回访A级线索" />
      </div>
      <div class="todo-form-field">
        <label>截止日期</label>
        <input type="date" id="todo-due-date" value="${todo && todo.dueDate ? todo.dueDate : ''}" />
      </div>
      <div class="todo-form-field">
        <label>关联类型</label>
        <select id="todo-related-type">
          <option value="">无关联</option>
          <option value="线索" ${todo && todo.relatedType === '线索' ? 'selected' : ''}>线索</option>
          <option value="客户" ${todo && todo.relatedType === '客户' ? 'selected' : ''}>客户</option>
          <option value="活动" ${todo && todo.relatedType === '活动' ? 'selected' : ''}>活动</option>
        </select>
      </div>
      <div class="todo-form-field">
        <label>备注</label>
        <textarea id="todo-note" placeholder="补充说明（选填）">${todo && todo.note ? escapeHtml(todo.note) : ''}</textarea>
      </div>
      <div class="todo-form-actions">
        <button class="todo-form-cancel" onclick="this.closest('.todo-form-overlay').remove()">取消</button>
        <button class="todo-form-save" onclick="dashboardOptimizationP1.saveTodo('${editId || ''}')">保存</button>
      </div>
    </div>
  `;
  
  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      overlay.remove();
    }
  });
  
  document.body.appendChild(overlay);
  document.getElementById('todo-title').focus();
}

function saveTodo(editId) {
  const title = document.getElementById('todo-title').value.trim();
  const dueDate = document.getElementById('todo-due-date').value;
  const relatedType = document.getElementById('todo-related-type').value;
  const note = document.getElementById('todo-note').value.trim();
  
  if (!title) {
    toast('请输入待办事项');
    return;
  }
  
  if (editId) {
    // 编辑现有待办
    const todo = todoList.find(t => t.id === editId);
    if (todo) {
      todo.title = title;
      todo.dueDate = dueDate;
      todo.relatedType = relatedType;
      todo.note = note;
    }
  } else {
    // 新增待办
    todoList.push({
      id: 'todo-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9),
      title: title,
      dueDate: dueDate,
      relatedType: relatedType,
      note: note,
      completed: false,
      createdAt: Date.now()
    });
  }
  
  saveTodoList();
  refreshTodoList();
  
  document.querySelector('.todo-form-overlay').remove();
  toast(editId ? '待办已更新' : '待办已添加');
}

function toggleTodo(id) {
  const todo = todoList.find(t => t.id === id);
  if (!todo) return;
  
  todo.completed = !todo.completed;
  if (todo.completed) {
    todo.completedAt = Date.now();
  } else {
    delete todo.completedAt;
  }
  
  saveTodoList();
  refreshTodoList();
}

function refreshTodoList() {
  const listContainer = document.getElementById('todo-list');
  if (listContainer) {
    listContainer.innerHTML = renderTodoList();
  }
}

function startTodoCheck() {
  // 每小时检查一次待办提醒
  setInterval(() => {
    checkOverdueTodos();
  }, 60 * 60 * 1000);
  
  // 立即检查一次
  setTimeout(checkOverdueTodos, 5000);
}

function checkOverdueTodos() {
  const now = Date.now();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayStart = today.getTime();
  
  const overdue = todoList.filter(t => {
    if (t.completed || !t.dueDate) return false;
    const dueDate = new Date(t.dueDate).getTime();
    return dueDate < now;
  });
  
  const dueToday = todoList.filter(t => {
    if (t.completed || !t.dueDate) return false;
    const dueDate = new Date(t.dueDate).getTime();
    return dueDate >= todayStart && dueDate < todayStart + 24 * 60 * 60 * 1000;
  });
  
  if (overdue.length > 0) {
    toast(`⚠️ 有 ${overdue.length} 个待办已逾期`, 'warning');
  } else if (dueToday.length > 0) {
    toast(`📌 今天有 ${dueToday.length} 个待办待处理`);
  }
}

// ========== 3. 渠道关联功能 ==========
let channelLinks = {};

function initChannelLinks() {
  loadChannelLinks();
  enhanceChannelDisplay();
}

function loadChannelLinks() {
  try {
    const saved = localStorage.getItem(CHANNEL_LINKS_KEY);
    channelLinks = saved ? JSON.parse(saved) : {};
  } catch(e) {
    console.warn('渠道关联数据加载失败:', e);
    channelLinks = {};
  }
}

function saveChannelLinks() {
  try {
    localStorage.setItem(CHANNEL_LINKS_KEY, JSON.stringify(channelLinks));
  } catch(e) {
    console.warn('渠道关联数据保存失败:', e);
  }
}

function linkChannel(type, id, activityCode) {
  const key = `${type}-${id}`;
  if (!channelLinks[key]) {
    channelLinks[key] = [];
  }
  
  if (!channelLinks[key].includes(activityCode)) {
    channelLinks[key].push(activityCode);
    saveChannelLinks();
  }
}

function enhanceChannelDisplay() {
  // 为线索和客户显示渠道关联标记
  document.addEventListener('dashboard:render-complete', () => {
    enhanceLeadChannelDisplay();
    enhanceCustomerChannelDisplay();
  });
}

function enhanceLeadChannelDisplay() {
  const leadRows = document.querySelectorAll('#lead-list tr');
  leadRows.forEach(row => {
    const id = row.dataset.id;
    if (!id) return;
    
    const key = `lead-${id}`;
    const linked = channelLinks[key];
    
    if (linked && linked.length > 0) {
      const activityCell = row.querySelector('td:nth-child(4)'); // 活动列
      if (activityCell && !activityCell.querySelector('.channel-link-badge')) {
        const badge = document.createElement('span');
        badge.className = 'channel-link-badge';
        badge.textContent = `${linked.length}个活动`;
        badge.title = '点击查看关联活动';
        badge.onclick = (e) => {
          e.stopPropagation();
          showChannelLinks('lead', id);
        };
        activityCell.appendChild(badge);
      }
    }
  });
}

function enhanceCustomerChannelDisplay() {
  const customerRows = document.querySelectorAll('#customer-list tr');
  customerRows.forEach(row => {
    const id = row.dataset.id;
    if (!id) return;
    
    const key = `customer-${id}`;
    const linked = channelLinks[key];
    
    if (linked && linked.length > 0) {
      const activityCell = row.querySelector('td:nth-child(4)'); // 活动列
      if (activityCell && !activityCell.querySelector('.channel-link-badge')) {
        const badge = document.createElement('span');
        badge.className = 'channel-link-badge';
        badge.textContent = `${linked.length}个活动`;
        badge.title = '点击查看关联活动';
        badge.onclick = (e) => {
          e.stopPropagation();
          showChannelLinks('customer', id);
        };
        activityCell.appendChild(badge);
      }
    }
  });
}

function showChannelLinks(type, id) {
  const key = `${type}-${id}`;
  const linked = channelLinks[key] || [];
  
  if (linked.length === 0) {
    toast('暂无关联活动');
    return;
  }
  
  // 获取活动详情
  const activities = linked.map(code => {
    return state.data.activities.find(a => a.code === code);
  }).filter(a => a);
  
  const content = activities.map(a => 
    `${a.tier1_name || ''} > ${a.tier2_name || ''} > ${a.tier3_name || ''}`
  ).join('\n');
  
  toast(`关联活动：\n${content}`, 'info', 5000);
}

// ========== 工具函数 ==========
function getCurrentView() {
  const activeTab = document.querySelector('.tabbar button.active');
  return activeTab ? activeTab.dataset.view : 'dash';
}

function formatDate(date, format) {
  const pad = n => String(n).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  
  return format
    .replace('yyyy', year)
    .replace('MM', month)
    .replace('dd', day);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function toast(message, type = 'success', duration = 3000) {
  // 使用主应用的 toast 函数
  if (window.toast) {
    window.toast(message, type, duration);
  } else {
    console.log(`[${type}] ${message}`);
  }
}

// ========== 初始化 ==========
function initP1Optimizations() {
  console.log('正在加载市场工作台P1优化模块...');
  
  // 1. 添加Excel导出按钮
  const topbar = document.querySelector('.apple-toolbar');
  if (topbar && !document.getElementById('btn-export-excel')) {
    const exportBtn = document.createElement('button');
    exportBtn.id = 'btn-export-excel';
    exportBtn.className = 'apple-command export';
    exportBtn.innerHTML = '<span>导出Excel</span>';
    exportBtn.onclick = exportToExcel;
    topbar.appendChild(exportBtn);
  }
  
  // 2. 初始化待办提醒
  initTodoReminder();
  
  // 3. 初始化渠道关联
  initChannelLinks();
  
  console.log('✓ 市场工作台P1优化模块加载完成');
}

// 延迟初始化，等待基础模块加载完成
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(initP1Optimizations, 1000);
  });
} else {
  setTimeout(initP1Optimizations, 1000);
}

// 导出函数供外部调用
window.dashboardOptimizationP1 = {
  exportToExcel,
  showTodoForm,
  saveTodo,
  toggleTodo,
  linkChannel,
  showChannelLinks
};

})();
