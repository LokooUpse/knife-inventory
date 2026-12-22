(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { toast, downloadFile, formatDateTime, showErrorModal, showConfirmModal } = App.Utils;

  function init() {
    const providerSelect = document.getElementById('db-provider');
    const dbForm = document.getElementById('db-config-form');
    const createBinBtn = document.getElementById('jb-create-btn');
    const testBtn = document.getElementById('db-test-btn');
    const pullBtn = document.getElementById('db-pull-btn');
    const pushBtn = document.getElementById('db-push-btn');

    const generalForm = document.getElementById('general-settings-form');
    const themeToggleBtn = document.getElementById('settings-theme-btn');

    const exportJsonBtn = document.getElementById('btn-export-json');
    const exportStockCsvBtn = document.getElementById('btn-export-stock-csv');
    const exportJournalCsvBtn = document.getElementById('btn-export-journal-csv');
    const importInput = document.getElementById('input-import-json');
    const importBtn = document.getElementById('btn-import-json');
    const resetCleanBtn = document.getElementById('btn-reset-clean');
    const clearJournalBtn = document.getElementById('btn-clear-journal');

    if (providerSelect) {
      providerSelect.addEventListener('change', () => {
        toggleProviderFields(providerSelect.value);
      });
    }

    if (createBinBtn) {
      createBinBtn.addEventListener('click', async () => {
        const cfg = readDbForm();
        try {
          createBinBtn.disabled = true;
          const binId = await App.Sync.createJsonBin(cfg);
          const idInput = document.getElementById('jb-id');
          if (idInput) idInput.value = binId;
        } catch (err) {
          showErrorModal(
            'Не удалось создать Bin',
            'Проверьте X-Master-Key и подключение к интернету.',
            err.message
          );
        } finally {
          createBinBtn.disabled = false;
        }
      });
    }

    if (dbForm) {
      dbForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cfg = readDbForm();
        try {
          App.State.saveDbConfig(cfg);
          App.Sync.restartPolling();
        } catch (err) {
          showErrorModal('Ошибка сохранения настроек БД', err.message);
          return;
        }

        if (cfg.provider === 'local') {
          toast('Включён локальный режим', 'ok');
          return;
        }
        if (!cfg.jsonbinKey) {
          showErrorModal(
            'Не указан ключ доступа',
            'Введите X-Master-Key из личного кабинета JSONBin.io.'
          );
          return;
        }
        if (!cfg.jsonbinId) {
          try {
            const binId = await App.Sync.createJsonBin(cfg);
            const idInput = document.getElementById('jb-id');
            if (idInput) idInput.value = binId;
          } catch (err) {
            showErrorModal(
              'Ошибка создания базы данных',
              'Не удалось автоматически создать Bin в JSONBin.io.',
              err.message
            );
          }
          return;
        }
        try {
          await App.Sync.pullFromCloud();
        } catch (err) {
          showErrorModal(
            'Ошибка синхронизации с базой данных',
            'Настройки сохранены, но подключиться к JSONBin.io не удалось. Проверьте Bin ID и X-Master-Key.',
            err.message
          );
        }
      });
    }

    if (testBtn) {
      testBtn.addEventListener('click', async () => {
        const cfg = readDbForm();
        try {
          testBtn.disabled = true;
          await App.Sync.testConnection(cfg);
        } catch (err) {
          showErrorModal(
            'Ошибка подключения к базе данных',
            'Не удалось установить связь с JSONBin.io.',
            err.message
          );
        } finally {
          testBtn.disabled = false;
        }
      });
    }

    if (pullBtn) {
      pullBtn.addEventListener('click', () => {
        const cfg = readDbForm();
        if (!App.Sync.isCloudConfigured(cfg)) {
          showErrorModal(
            'База данных не подключена',
            'Выберите JSONBin.io и укажите Bin ID (или нажмите «Создать Bin»).'
          );
          return;
        }
        showConfirmModal({
          title: 'Загрузить данные из БД',
          message: 'Текущие локальные данные в браузере будут заменены данными из облачной базы. Продолжить?',
          confirmText: 'Загрузить из БД',
          danger: true,
          async onConfirm() {
            try {
              App.State.saveDbConfig(cfg);
              pullBtn.disabled = true;
              await App.Sync.pullFromCloud({ force: true });
            } catch (err) {
              showErrorModal('Ошибка загрузки из БД', 'Не удалось получить данные из облачной базы.', err.message);
            } finally {
              pullBtn.disabled = false;
            }
          },
        });
      });
    }

    if (pushBtn) {
      pushBtn.addEventListener('click', () => {
        const cfg = readDbForm();
        if (!App.Sync.isCloudConfigured(cfg)) {
          showErrorModal(
            'База данных не подключена',
            'Выберите JSONBin.io и укажите Bin ID (или нажмите «Создать Bin»).'
          );
          return;
        }
        showConfirmModal({
          title: 'Перезаписать данные в БД',
          message: 'Текущие локальные данные полностью перезапишут содержимое облачной базы. Продолжить?',
          confirmText: 'Отправить в БД',
          danger: true,
          async onConfirm() {
            try {
              App.State.saveDbConfig(cfg);
              pushBtn.disabled = true;
              await App.Sync.pushToCloud();
            } catch (err) {
              showErrorModal('Ошибка отправки в БД', 'Не удалось записать данные в облачную базу.', err.message);
            } finally {
              pushBtn.disabled = false;
            }
          },
        });
      });
    }

    if (generalForm) {
      generalForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const threshold = Number(document.getElementById('set-low-threshold').value);
        const allowNegative = document.getElementById('set-allow-negative').checked;
        try {
          App.State.updateSettings({
            lowStockThreshold: threshold,
            allowNegativeStock: allowNegative,
          });
          toast('Параметры сохранены', 'ok');
        } catch (err) {
          showErrorModal('Ошибка параметров склада', err.message);
        }
      });
    }

    if (themeToggleBtn) {
      themeToggleBtn.addEventListener('click', () => {
        App.toggleTheme();
        render();
      });
    }

    if (exportJsonBtn) {
      exportJsonBtn.addEventListener('click', () => {
        try {
          const date = App.Config.todayIso();
          downloadFile(
            `knife-inventory-backup-${date}.json`,
            App.State.exportStateJson(),
            'application/json;charset=utf-8'
          );
          toast('Резервная копия JSON скачана', 'ok');
        } catch (err) {
          showErrorModal('Ошибка экспорта JSON', err.message);
        }
      });
    }

    if (exportStockCsvBtn) {
      exportStockCsvBtn.addEventListener('click', () => {
        try {
          const date = App.Config.todayIso();
          downloadFile(
            `ostatki-nozhey-${date}.csv`,
            App.State.exportStockCsv(),
            'text/csv;charset=utf-8'
          );
          toast('Таблица остатков CSV скачана', 'ok');
        } catch (err) {
          showErrorModal('Ошибка экспорта остатков', err.message);
        }
      });
    }

    if (exportJournalCsvBtn) {
      exportJournalCsvBtn.addEventListener('click', () => {
        try {
          const date = App.Config.todayIso();
          downloadFile(
            `zhurnal-otpravok-${date}.csv`,
            App.State.exportJournalCsv(),
            'text/csv;charset=utf-8'
          );
          toast('Журнал отправок CSV скачан', 'ok');
        } catch (err) {
          showErrorModal('Ошибка экспорта журнала', err.message);
        }
      });
    }

    if (importBtn && importInput) {
      importBtn.addEventListener('click', () => importInput.click());
      importInput.addEventListener('change', () => {
        const file = importInput.files && importInput.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const content = String(reader.result || '');
          importInput.value = '';
          showConfirmModal({
            title: 'Импорт резервной копии',
            message: `Импортировать данные из файла «${file.name}»? Все текущие данные будут заменены и отправлены в подключённую БД.`,
            confirmText: 'Импортировать',
            danger: true,
            onConfirm() {
              try {
                App.State.importStateJson(content);
                toast('Данные успешно импортированы', 'ok');
              } catch (err) {
                showErrorModal('Ошибка импорта файла', err.message);
              }
            },
          });
        };
        reader.onerror = () => {
          importInput.value = '';
          showErrorModal('Ошибка чтения файла', 'Не удалось прочитать выбранный файл.');
        };
        reader.readAsText(file, 'utf-8');
      });
    }

    if (resetCleanBtn) {
      resetCleanBtn.addEventListener('click', () => {
        showConfirmModal({
          title: 'Сброс всего учёта на 0',
          message: 'Все остатки моделей будут обнулены (по 0 шт.), очередь доставок и журнал отправок полностью удалятся. Если подключена облачная БД, изменения синхронизируются с ней.',
          confirmText: 'Сбросить всё на 0',
          danger: true,
          onConfirm() {
            try {
              App.State.resetToCleanCatalog();
              toast('Учёт сброшен на 0', 'warn');
            } catch (err) {
              showErrorModal('Ошибка сброса', err.message);
            }
          },
        });
      });
    }

    if (clearJournalBtn) {
      clearJournalBtn.addEventListener('click', () => {
        showConfirmModal({
          title: 'Очистить журнал отправок',
          message: 'Все записи в журнале отправок будут удалены (включая подключённую БД). Текущие остатки на складе при этом не изменятся.',
          confirmText: 'Очистить журнал',
          danger: true,
          onConfirm() {
            try {
              App.State.clearJournal();
              toast('Журнал очищен', 'warn');
            } catch (err) {
              showErrorModal('Ошибка очистки журнала', err.message);
            }
          },
        });
      });
    }

    App.Sync.onStatusChange(updateSyncInfoBox);
  }

  function toggleProviderFields(provider) {
    document.querySelectorAll('[data-provider-group]').forEach((el) => {
      el.hidden = el.dataset.providerGroup !== provider;
    });
  }

  function readDbForm() {
    return {
      provider: document.getElementById('db-provider').value,
      autoSync: document.getElementById('db-auto-sync').checked,
      pollIntervalSec: Math.max(10, Number(document.getElementById('db-poll-sec').value) || 30),
      jsonbinId: document.getElementById('jb-id').value.trim(),
      jsonbinKey: document.getElementById('jb-key').value.trim(),
    };
  }

  function updateSyncInfoBox(syncStatus) {
    const el = document.getElementById('settings-sync-status');
    if (!el) return;
    const atText = syncStatus.at ? ` · последняя синхронизация: ${formatDateTime(syncStatus.at)}` : '';
    const errText = syncStatus.error ? ` — ${syncStatus.error}` : '';
    el.textContent = `Статус: ${syncStatus.text}${atText}${errText}`;
  }

  function render() {
    const cfg = App.State.getDbConfig();
    const st = App.State.getState();

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) el.value = val == null ? '' : val;
    };

    setVal('db-provider', cfg.provider === 'local' ? 'local' : 'jsonbin');
    const autoEl = document.getElementById('db-auto-sync');
    if (autoEl) autoEl.checked = Boolean(cfg.autoSync);
    setVal('db-poll-sec', cfg.pollIntervalSec || 30);

    setVal('jb-id', cfg.jsonbinId);
    setVal('jb-key', cfg.jsonbinKey);

    toggleProviderFields(cfg.provider === 'local' ? 'local' : 'jsonbin');

    setVal('set-low-threshold', st.settings.lowStockThreshold);
    const negEl = document.getElementById('set-allow-negative');
    if (negEl) negEl.checked = Boolean(st.settings.allowNegativeStock);

    const themeBtn = document.getElementById('settings-theme-btn');
    if (themeBtn) {
      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      themeBtn.textContent = isDark ? 'Переключить на светлую тему' : 'Переключить на тёмную тему';
    }
  }

  App.SettingsUI = { init, render };
})(window);
