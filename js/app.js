(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { STORAGE_KEYS } = App.Config;

  let activeTab = 'today';

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    try {
      global.localStorage.setItem(STORAGE_KEYS.THEME, resolved);
    } catch (e) {}

    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.textContent = resolved === 'dark' ? 'Светлая тема' : 'Тёмная тема';
      btn.title = resolved === 'dark' ? 'Переключить на светлую тему' : 'Переключить на тёмную тему';
    }
  }

  function initTheme() {
    let saved = 'dark';
    try {
      const v = global.localStorage.getItem(STORAGE_KEYS.THEME);
      if (v === 'light' || v === 'dark') saved = v;
    } catch (e) {}
    applyTheme(saved);

    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.addEventListener('click', toggleTheme);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
    if (App.SettingsUI) App.SettingsUI.render();
  }

  function showTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-section').forEach((sec) => {
      sec.hidden = sec.dataset.tab !== tabName;
    });
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    renderAll();
  }

  function renderAll() {
    if (App.TodayUI) App.TodayUI.render();
    if (App.StockUI) App.StockUI.render();
    if (App.JournalUI) App.JournalUI.render();
    if (App.StatsUI) App.StatsUI.render();
    if (App.SettingsUI) App.SettingsUI.render();
  }

  function initHeaderSyncBadge() {
    const pill = document.getElementById('header-sync-pill');
    const textEl = document.getElementById('header-sync-text');
    if (!pill || !textEl) return;

    App.Sync.onStatusChange((st) => {
      pill.className = `sync-pill status-${st.status}`;
      textEl.textContent = st.text;
      pill.title = st.error
        ? `Ошибка: ${st.error}`
        : 'Нажмите для синхронизации или перехода в настройки БД';
    });

    pill.addEventListener('click', async () => {
      const cfg = App.State.getDbConfig();
      if (!App.Sync.isCloudConfigured(cfg)) {
        showTab('settings');
        return;
      }
      try {
        await App.Sync.pullFromCloud();
      } catch (err) {
        App.Utils.showErrorModal(
          'Ошибка синхронизации',
          'Не удалось синхронизировать данные с базой.',
          err.message
        );
      }
    });
  }

  function bootstrap() {
    App.Utils.installGlobalErrorHandlers();
    initTheme();
    App.Utils.initModalEvents();

    const dateEl = document.getElementById('header-date');
    if (dateEl) dateEl.textContent = App.Utils.formatHeaderDate();

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => showTab(btn.dataset.tab));
    });

    App.TodayUI.init();
    App.StockUI.init();
    App.JournalUI.init();
    App.StatsUI.init();
    App.SettingsUI.init();
    initHeaderSyncBadge();

    App.State.subscribe(() => {
      renderAll();
    });

    showTab(activeTab);
    App.Sync.init();
  }

  App.toggleTheme = toggleTheme;
  App.showTab = showTab;
  App.bootstrap = bootstrap;

  document.addEventListener('DOMContentLoaded', bootstrap);
})(window);
