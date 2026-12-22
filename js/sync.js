(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});

  let pushTimer = null;
  let pollTimer = null;
  let isSyncing = false;
  let lastSyncStatus = { status: 'local', text: 'Локально', at: null, error: '' };
  const statusListeners = new Set();

  function showSyncNotice(payload) {
    if (App.Utils && typeof App.Utils.showSyncModal === 'function') {
      App.Utils.showSyncModal(payload);
    }
  }

  function hideSyncNotice() {
    if (App.Utils && typeof App.Utils.hideSyncModal === 'function') {
      App.Utils.hideSyncModal();
    }
  }

  function setStatus(status, text, error) {
    lastSyncStatus = {
      status,
      text,
      at: status === 'synced' ? Date.now() : lastSyncStatus.at,
      error: error || '',
    };
    statusListeners.forEach((fn) => {
      try {
        fn(lastSyncStatus);
      } catch (e) {
        console.error(e);
      }
    });
  }

  function onStatusChange(fn) {
    statusListeners.add(fn);
    fn(lastSyncStatus);
    return () => statusListeners.delete(fn);
  }

  function getStatus() {
    return lastSyncStatus;
  }

  function isCloudConfigured(cfg) {
    if (!cfg || cfg.provider !== 'jsonbin') return false;
    return Boolean(String(cfg.jsonbinId || '').trim() && String(cfg.jsonbinKey || '').trim());
  }

  const jsonbinAdapter = {
    async create(cfg, payload) {
      const key = String(cfg.jsonbinKey || '').trim();
      if (!key) throw new Error('Укажите X-Master-Key для JSONBin.io.');
      const res = await fetch('https://api.jsonbin.io/v3/b', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Master-Key': key,
          'X-Bin-Name': 'knife-inventory',
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => res.statusText);
        throw new Error(`JSONBin (${res.status}): ${msg}`);
      }
      const data = await res.json();
      const id = data && data.metadata && data.metadata.id;
      if (!id) throw new Error('JSONBin не вернул Bin ID.');
      return String(id);
    },

    async pull(cfg) {
      const binId = encodeURIComponent(String(cfg.jsonbinId || '').trim());
      const key = String(cfg.jsonbinKey || '').trim();
      const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}/latest`, {
        method: 'GET',
        headers: {
          'X-Master-Key': key,
          'X-Bin-Meta': 'false',
        },
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => res.statusText);
        throw new Error(`JSONBin (${res.status}): ${msg}`);
      }
      const data = await res.json();
      if (data && data.record) return data.record;
      return data && typeof data === 'object' ? data : null;
    },

    async push(cfg, payload) {
      const binId = encodeURIComponent(String(cfg.jsonbinId || '').trim());
      const key = String(cfg.jsonbinKey || '').trim();
      const res = await fetch(`https://api.jsonbin.io/v3/b/${binId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Master-Key': key,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => res.statusText);
        throw new Error(`JSONBin (${res.status}): ${msg}`);
      }
      return true;
    },
  };

  async function createJsonBin(tempCfg) {
    const cfg = tempCfg || App.State.getDbConfig();
    const key = String(cfg.jsonbinKey || '').trim();
    if (!key) {
      throw new Error('Укажите X-Master-Key для создания Bin в JSONBin.io.');
    }
    showSyncNotice({
      phase: 'saving',
      title: 'Создание базы данных',
      message: 'Создаём новый Bin в JSONBin.io и сохраняем текущие данные...',
    });
    try {
      const binId = await jsonbinAdapter.create(cfg, App.State.getState());
      App.State.saveDbConfig(Object.assign({}, cfg, { provider: 'jsonbin', jsonbinId: binId }));
      setStatus('synced', 'Синхр. (JSONBin)');
      showSyncNotice({
        phase: 'success',
        title: 'База данных создана',
        message: `Bin ID: ${binId}. Данные успешно сохранены в JSONBin.`,
        autoCloseMs: 3200,
      });
      restartPolling();
      return binId;
    } catch (err) {
      hideSyncNotice();
      setStatus('error', 'Ошибка БД', err.message);
      throw err;
    }
  }

  async function pullFromCloud(options) {
    const opts = options || {};
    const silent = Boolean(opts.silent);
    const cfg = App.State.getDbConfig();
    if (!isCloudConfigured(cfg)) {
      if (cfg && cfg.provider === 'jsonbin') {
        setStatus('local', 'Укажите Bin ID');
      } else {
        setStatus('local', 'Локально');
      }
      return { skipped: true };
    }

    if (isSyncing && !opts.force) return { busy: true };
    isSyncing = true;
    const providerName = providerLabel(cfg.provider);
    setStatus('syncing', 'Загрузка из БД...');
    if (!silent) {
      showSyncNotice({
        phase: 'loading',
        title: 'Загрузка из базы данных',
        message: `Получаем актуальные данные из ${providerName}...`,
      });
    }

    try {
      const remote = await jsonbinAdapter.pull(cfg);
      const local = App.State.getState();

      if (!remote || !Array.isArray(remote.knives)) {
        if (!silent) {
          showSyncNotice({
            phase: 'saving',
            title: 'Сохранение в базу данных',
            message: `Записываем текущие данные в ${providerName}...`,
          });
        }
        await jsonbinAdapter.push(cfg, local);
        setStatus('synced', `Синхр. (${providerName})`);
        showSyncNotice({
          phase: 'success',
          title: 'Данные сохранены в БД',
          message: `База ${providerName} синхронизирована.`,
          autoCloseMs: 2200,
        });
        return { action: 'initialized_remote' };
      }

      const remoteTs = Number(remote.updatedAt) || 0;
      const localTs = Number(local.updatedAt) || 0;

      if (opts.force || remoteTs > localTs) {
        App.State.replaceStateFromRemote(remote);
        setStatus('synced', `Синхр. (${providerName})`);
        showSyncNotice({
          phase: 'success',
          title: 'Данные загружены из БД',
          message: `Актуальные данные из ${providerName} применены.`,
          autoCloseMs: 2200,
        });
        return { action: 'pulled' };
      }

      if (localTs > remoteTs) {
        if (!silent) {
          showSyncNotice({
            phase: 'saving',
            title: 'Сохранение в базу данных',
            message: `Отправляем локальные изменения в ${providerName}...`,
          });
        }
        await jsonbinAdapter.push(cfg, local);
        setStatus('synced', `Синхр. (${providerName})`);
        showSyncNotice({
          phase: 'success',
          title: 'Данные сохранены в БД',
          message: `Локальные изменения записаны в ${providerName}.`,
          autoCloseMs: 2200,
        });
        return { action: 'pushed_newer_local' };
      }

      setStatus('synced', `Синхр. (${providerName})`);
      if (!silent) {
        showSyncNotice({
          phase: 'success',
          title: 'База данных актуальна',
          message: `Новых изменений в ${providerName} нет.`,
          autoCloseMs: 1800,
        });
      }
      return { action: 'up_to_date' };
    } catch (err) {
      setStatus('error', 'Ошибка БД', err.message);
      if (opts.showErrorInSyncModal) {
        showSyncNotice({
          phase: 'error',
          title: 'Ошибка загрузки из БД',
          message: err.message,
        });
      } else {
        hideSyncNotice();
      }
      throw err;
    } finally {
      isSyncing = false;
    }
  }

  async function pushToCloud(options) {
    const opts = options || {};
    const cfg = App.State.getDbConfig();
    if (!isCloudConfigured(cfg)) {
      if (cfg && cfg.provider === 'jsonbin') {
        setStatus('local', 'Укажите Bin ID');
      } else {
        setStatus('local', 'Локально');
      }
      return { skipped: true };
    }

    if (isSyncing) {
      schedulePush();
      return { deferred: true };
    }

    isSyncing = true;
    const providerName = providerLabel(cfg.provider);
    setStatus('syncing', 'Сохранение в БД...');
    showSyncNotice({
      phase: 'saving',
      title: 'Сохранение в базу данных',
      message: `Отправляем изменения в ${providerName}...`,
    });

    try {
      await jsonbinAdapter.push(cfg, App.State.getState());
      setStatus('synced', `Синхр. (${providerName})`);
      showSyncNotice({
        phase: 'success',
        title: 'Сохранено в базу данных',
        message: `Изменения записаны в ${providerName}.`,
        autoCloseMs: 2000,
      });
      return { ok: true };
    } catch (err) {
      setStatus('error', 'Ошибка БД', err.message);
      if (opts.showErrorInSyncModal) {
        showSyncNotice({
          phase: 'error',
          title: 'Не удалось сохранить в БД',
          message: err.message,
        });
      } else {
        hideSyncNotice();
      }
      throw err;
    } finally {
      isSyncing = false;
    }
  }

  function schedulePush() {
    const cfg = App.State.getDbConfig();
    if (!isCloudConfigured(cfg) || !cfg.autoSync) {
      if (!isCloudConfigured(cfg)) {
        setStatus('local', cfg && cfg.provider === 'jsonbin' ? 'Укажите Bin ID' : 'Локально');
      }
      return;
    }
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      pushToCloud({ showErrorInSyncModal: true }).catch((err) => {
        console.warn('Автоотправка в БД не удалась:', err.message);
      });
    }, 450);
  }

  async function testConnection(tempCfg) {
    const cfg = tempCfg || App.State.getDbConfig();
    if (!isCloudConfigured(cfg)) {
      throw new Error('Заполните Bin ID и X-Master-Key для подключения к JSONBin.io');
    }
    showSyncNotice({
      phase: 'loading',
      title: 'Проверка подключения к БД',
      message: 'Проверяем связь с JSONBin...',
    });
    try {
      await jsonbinAdapter.pull(cfg);
      showSyncNotice({
        phase: 'success',
        title: 'Подключение работает',
        message: 'Связь с JSONBin успешно установлена.',
        autoCloseMs: 2000,
      });
      return true;
    } catch (err) {
      hideSyncNotice();
      throw err;
    }
  }

  function providerLabel(provider) {
    if (provider === 'jsonbin') return 'JSONBin';
    return 'Локально';
  }

  function restartPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    const cfg = App.State.getDbConfig();
    if (!isCloudConfigured(cfg)) {
      setStatus('local', cfg && cfg.provider === 'jsonbin' ? 'Укажите Bin ID' : 'Локально');
      return;
    }
    if (!cfg.autoSync) {
      setStatus('synced', `${providerLabel(cfg.provider)} (вручную)`);
      return;
    }
    const sec = Math.max(10, Number(cfg.pollIntervalSec) || 30);
    pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        pullFromCloud({ silent: true }).catch(() => {});
      }
    }, sec * 1000);
  }

  function init() {
    restartPolling();
    const cfg = App.State.getDbConfig();
    if (isCloudConfigured(cfg) && cfg.autoSync) {
      pullFromCloud({ showErrorInSyncModal: true }).catch((err) => {
        console.warn('Стартовая синхронизация не удалась:', err.message);
      });
    }
    global.addEventListener('online', () => {
      const c = App.State.getDbConfig();
      if (isCloudConfigured(c) && c.autoSync) {
        pullFromCloud({ silent: true }).catch(() => {});
      }
    });
  }

  App.Sync = {
    init,
    restartPolling,
    schedulePush,
    createJsonBin,
    pullFromCloud,
    pushToCloud,
    testConnection,
    isCloudConfigured,
    onStatusChange,
    getStatus,
    providerLabel,
  };
})(window);
