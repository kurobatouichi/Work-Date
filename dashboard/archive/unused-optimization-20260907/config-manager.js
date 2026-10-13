/*
 * Config Manager — Marketing Dashboard
 * 统一的配置管理模块，处理云端/本地模式判断和配置读写
 * 保持所有云端 API 和全局变量不变
 */

(function() {
  'use strict';

  // ============ 云端模式判断 ============
  
  function isCloudMode() {
    return !!(window.DASHBOARD_CLOUD && typeof cloudRequest === 'function');
  }

  function isCloudAuthenticated() {
    return !!(
      window.DASHBOARD_CLOUD &&
      typeof cloudRequest === 'function' &&
      typeof cloudSession !== 'undefined' &&
      cloudSession?.user?.id
    );
  }

  // ============ 配置存储 ============
  
  const CONFIG_KEYS = {
    AI: 'dashboard_ai_config',
    THEME: 'dashboard-theme',
    VIEW: 'dashboard_view_preferences'
  };

  function readConfig(key, defaultValue = null) {
    if (isCloudMode()) {
      // 云端模式：从内存缓存或云端读取
      const cacheKey = `cloud_cache_${key}`;
      if (window[cacheKey]) {
        return window[cacheKey];
      }
      return defaultValue;
    } else {
      // 本地模式：从 localStorage 读取
      try {
        const value = localStorage.getItem(key);
        return value ? JSON.parse(value) : defaultValue;
      } catch (e) {
        console.error(`[Config Manager] Failed to read ${key}:`, e);
        return defaultValue;
      }
    }
  }

  function writeConfig(key, value, remember = false) {
    if (isCloudMode()) {
      // 云端模式：写入内存缓存
      window[`cloud_cache_${key}`] = value;
      console.log(`[Config Manager] Saved ${key} to cloud cache`);
    } else {
      // 本地模式：根据 remember 决定是否持久化
      try {
        if (remember) {
          localStorage.setItem(key, JSON.stringify(value));
          console.log(`[Config Manager] Saved ${key} to localStorage`);
        } else {
          sessionStorage.setItem(key, JSON.stringify(value));
          console.log(`[Config Manager] Saved ${key} to sessionStorage (ephemeral)`);
        }
      } catch (e) {
        console.error(`[Config Manager] Failed to write ${key}:`, e);
      }
    }
  }

  function clearConfig(key) {
    if (isCloudMode()) {
      delete window[`cloud_cache_${key}`];
    } else {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
  }

  // ============ 云端事件监听 ============
  
  if (isCloudMode()) {
    window.addEventListener('dashboard:cloud-ready', () => {
      console.log('[Config Manager] Cloud session ready');
    });

    window.addEventListener('dashboard:cloud-logout', () => {
      console.log('[Config Manager] Cloud session logout, clearing cache');
      // 清理所有云端缓存
      Object.keys(CONFIG_KEYS).forEach(k => {
        delete window[`cloud_cache_${CONFIG_KEYS[k]}`];
      });
    });
  }

  // ============ 导出全局 API ============
  
  window.ConfigManager = {
    isCloudMode,
    isCloudAuthenticated,
    readConfig,
    writeConfig,
    clearConfig,
    KEYS: CONFIG_KEYS
  };

  console.log('[Config Manager] Initialized', {
    mode: isCloudMode() ? 'cloud' : 'local',
    authenticated: isCloudAuthenticated()
  });
})();
