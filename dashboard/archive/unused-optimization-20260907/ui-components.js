/*
 * UI Components — Marketing Dashboard
 * 通用 UI 组件库：表格、筛选器、分页、对话框
 */

(function() {
  'use strict';

  // ============ 表格组件 ============
  
  const TableComponent = {
    /**
     * 创建标准表格
     * @param {Object} options
     * @param {Array} options.columns - 列定义 [{key, label, render?, width?}]
     * @param {Array} options.data - 数据数组
     * @param {Function} options.onRowClick - 行点击回调
     * @param {String} options.emptyMessage - 空数据提示
     */
    create(options) {
      const { columns, data, onRowClick, emptyMessage = '暂无数据' } = options;
      
      const table = document.createElement('table');
      table.className = 'data-table';
      
      // 表头
      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');
      columns.forEach(col => {
        const th = document.createElement('th');
        th.textContent = col.label;
        if (col.width) th.style.width = col.width;
        headerRow.appendChild(th);
      });
      thead.appendChild(headerRow);
      table.appendChild(thead);
      
      // 表体
      const tbody = document.createElement('tbody');
      if (data.length === 0) {
        const emptyRow = document.createElement('tr');
        const emptyCell = document.createElement('td');
        emptyCell.colSpan = columns.length;
        emptyCell.textContent = emptyMessage;
        emptyCell.style.textAlign = 'center';
        emptyCell.style.padding = '2rem';
        emptyCell.style.color = 'var(--text-tertiary)';
        emptyRow.appendChild(emptyCell);
        tbody.appendChild(emptyRow);
      } else {
        data.forEach((row, idx) => {
          const tr = document.createElement('tr');
          if (onRowClick) {
            tr.style.cursor = 'pointer';
            tr.addEventListener('click', () => onRowClick(row, idx));
          }
          
          columns.forEach(col => {
            const td = document.createElement('td');
            if (col.render) {
              const rendered = col.render(row[col.key], row, idx);
              if (typeof rendered === 'string') {
                td.innerHTML = rendered;
              } else {
                td.appendChild(rendered);
              }
            } else {
              td.textContent = row[col.key] ?? '—';
            }
            tr.appendChild(td);
          });
          
          tbody.appendChild(tr);
        });
      }
      table.appendChild(tbody);
      
      return table;
    }
  };

  // ============ 筛选器组件 ============
  
  const FilterComponent = {
    /**
     * 创建筛选器面板
     * @param {Object} options
     * @param {Array} options.filters - 筛选项 [{key, label, type, options?}]
     * @param {Function} options.onChange - 筛选变化回调
     */
    create(options) {
      const { filters, onChange } = options;
      
      const panel = document.createElement('div');
      panel.className = 'filter-panel';
      
      const state = {};
      
      filters.forEach(filter => {
        const group = document.createElement('div');
        group.className = 'filter-group';
        
        const label = document.createElement('label');
        label.textContent = filter.label;
        group.appendChild(label);
        
        let input;
        
        switch (filter.type) {
          case 'select':
            input = document.createElement('select');
            filter.options.forEach(opt => {
              const option = document.createElement('option');
              option.value = opt.value;
              option.textContent = opt.label;
              input.appendChild(option);
            });
            break;
            
          case 'date':
            input = document.createElement('input');
            input.type = 'date';
            break;
            
          case 'text':
          default:
            input = document.createElement('input');
            input.type = 'text';
            input.placeholder = filter.placeholder || '';
            break;
        }
        
        input.addEventListener('change', () => {
          state[filter.key] = input.value;
          onChange(state);
        });
        
        group.appendChild(input);
        panel.appendChild(group);
      });
      
      return panel;
    }
  };

  // ============ 分页组件 ============
  
  const PaginationComponent = {
    /**
     * 创建分页控件
     * @param {Object} options
     * @param {Number} options.total - 总条数
     * @param {Number} options.pageSize - 每页条数
     * @param {Number} options.currentPage - 当前页（从 1 开始）
     * @param {Function} options.onPageChange - 页码变化回调
     */
    create(options) {
      const { total, pageSize, currentPage, onPageChange } = options;
      
      const totalPages = Math.ceil(total / pageSize);
      
      const nav = document.createElement('nav');
      nav.className = 'pagination';
      
      // 上一页
      const prevBtn = document.createElement('button');
      prevBtn.textContent = '上一页';
      prevBtn.disabled = currentPage === 1;
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) onPageChange(currentPage - 1);
      });
      nav.appendChild(prevBtn);
      
      // 页码信息
      const info = document.createElement('span');
      info.className = 'page-info';
      info.textContent = `第 ${currentPage} / ${totalPages} 页（共 ${total} 条）`;
      nav.appendChild(info);
      
      // 下一页
      const nextBtn = document.createElement('button');
      nextBtn.textContent = '下一页';
      nextBtn.disabled = currentPage === totalPages;
      nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) onPageChange(currentPage + 1);
      });
      nav.appendChild(nextBtn);
      
      return nav;
    }
  };

  // ============ 对话框组件 ============
  
  const DialogComponent = {
    /**
     * 显示确认对话框
     * @param {Object} options
     * @param {String} options.title - 标题
     * @param {String} options.message - 消息
     * @param {Function} options.onConfirm - 确认回调
     * @param {Function} options.onCancel - 取消回调
     */
    confirm(options) {
      const { title, message, onConfirm, onCancel } = options;
      
      const overlay = document.createElement('div');
      overlay.className = 'dialog-overlay';
      
      const dialog = document.createElement('div');
      dialog.className = 'dialog';
      
      const header = document.createElement('h3');
      header.textContent = title;
      dialog.appendChild(header);
      
      const body = document.createElement('p');
      body.textContent = message;
      dialog.appendChild(body);
      
      const footer = document.createElement('div');
      footer.className = 'dialog-footer';
      
      const cancelBtn = document.createElement('button');
      cancelBtn.textContent = '取消';
      cancelBtn.className = 'btn-secondary';
      cancelBtn.addEventListener('click', () => {
        document.body.removeChild(overlay);
        if (onCancel) onCancel();
      });
      
      const confirmBtn = document.createElement('button');
      confirmBtn.textContent = '确定';
      confirmBtn.className = 'btn-primary';
      confirmBtn.addEventListener('click', () => {
        document.body.removeChild(overlay);
        if (onConfirm) onConfirm();
      });
      
      footer.appendChild(cancelBtn);
      footer.appendChild(confirmBtn);
      dialog.appendChild(footer);
      
      overlay.appendChild(dialog);
      document.body.appendChild(overlay);
    },
    
    /**
     * 显示提示对话框
     */
    alert(title, message) {
      this.confirm({
        title,
        message,
        onConfirm: () => {}
      });
    }
  };

  // ============ Toast 组件 ============
  
  const ToastComponent = {
    show(message, type = 'info') {
      const toast = document.createElement('div');
      toast.className = `toast toast-${type}`;
      toast.textContent = message;
      
      document.body.appendChild(toast);
      
      setTimeout(() => {
        toast.classList.add('show');
      }, 10);
      
      setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => {
          document.body.removeChild(toast);
        }, 300);
      }, 3000);
    }
  };

  // ============ 导出全局 API ============
  
  window.UIComponents = {
    Table: TableComponent,
    Filter: FilterComponent,
    Pagination: PaginationComponent,
    Dialog: DialogComponent,
    Toast: ToastComponent
  };

  console.log('[UI Components] Initialized');
})();
