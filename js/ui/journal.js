(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { todayIso, offsetDaysIso } = App.Config;
  const {
    esc,
    formatNumber,
    formatDateRu,
    renderChannelPill,
    renderChannelOptions,
    toast,
    openModal,
    showErrorModal,
    showConfirmModal,
  } = App.Utils;

  const filters = {
    dateFrom: '',
    dateTo: '',
    channel: '',
    modelSearch: '',
  };

  function init() {
    const fromEl = document.getElementById('journal-date-from');
    const toEl = document.getElementById('journal-date-to');
    const channelEl = document.getElementById('journal-filter-channel');
    const modelEl = document.getElementById('journal-filter-model');
    const resetEl = document.getElementById('journal-filter-reset');
    const addBtn = document.getElementById('journal-add-btn');
    const tbody = document.getElementById('journal-tbody');
    const presets = document.getElementById('journal-presets');

    if (channelEl) channelEl.innerHTML = renderChannelOptions('', true);

    const syncFilterInputs = () => {
      if (fromEl) fromEl.value = filters.dateFrom;
      if (toEl) toEl.value = filters.dateTo;
      if (channelEl) channelEl.value = filters.channel;
      if (modelEl) modelEl.value = filters.modelSearch;
    };

    if (fromEl) {
      fromEl.addEventListener('change', () => {
        filters.dateFrom = fromEl.value;
        renderTable();
      });
    }
    if (toEl) {
      toEl.addEventListener('change', () => {
        filters.dateTo = toEl.value;
        renderTable();
      });
    }
    if (channelEl) {
      channelEl.addEventListener('change', () => {
        filters.channel = channelEl.value;
        renderTable();
      });
    }
    if (modelEl) {
      modelEl.addEventListener('input', () => {
        filters.modelSearch = modelEl.value.trim().toLowerCase();
        renderTable();
      });
    }
    if (resetEl) {
      resetEl.addEventListener('click', () => {
        filters.dateFrom = '';
        filters.dateTo = '';
        filters.channel = '';
        filters.modelSearch = '';
        syncFilterInputs();
        renderTable();
      });
    }

    if (presets) {
      presets.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-preset]');
        if (!btn) return;
        const p = btn.dataset.preset;
        const today = todayIso();
        if (p === 'today') {
          filters.dateFrom = today;
          filters.dateTo = today;
        } else if (p === '7d') {
          filters.dateFrom = offsetDaysIso(-6);
          filters.dateTo = today;
        } else if (p === '30d') {
          filters.dateFrom = offsetDaysIso(-29);
          filters.dateTo = today;
        } else if (p === 'all') {
          filters.dateFrom = '';
          filters.dateTo = '';
        }
        syncFilterInputs();
        renderTable();
      });
    }

    if (addBtn) {
      addBtn.addEventListener('click', () => openJournalModal(null));
    }

    if (tbody) {
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const id = btn.dataset.id;
        const action = btn.dataset.action;
        const entry = App.State.getState().journal.find((j) => j.id === id);
        if (!entry) return;

        if (action === 'edit') {
          openJournalModal(entry);
        } else if (action === 'delete') {
          showConfirmModal({
            title: 'Удалить запись из журнала',
            message: `${formatDateRu(entry.date)} · ${entry.channel} · ${entry.knifeName} (${entry.qty} шт.)`,
            confirmText: 'Удалить',
            danger: true,
            checkboxLabel: `Вернуть ${entry.qty} шт. обратно на склад`,
            checkboxChecked: true,
            onConfirm(restoreStock) {
              try {
                App.State.deleteJournalEntry(entry.id, restoreStock);
                toast(
                  restoreStock ? 'Запись удалена, остаток возвращён' : 'Запись удалена из журнала',
                  'warn'
                );
              } catch (err) {
                showErrorModal('Ошибка удаления записи', err.message);
              }
            },
          });
        }
      });
    }
  }

  function openJournalModal(entry) {
    const isEdit = Boolean(entry);
    const knives = App.State.getState().knives;
    if (!knives.length && !isEdit) {
      showErrorModal('Каталог пуст', 'Добавьте хотя бы одну модель ножа в разделе «Остатки».');
      return;
    }

    const existsInCatalog = isEdit && knives.some((k) => k.id === entry.knifeId);
    const deletedOpt =
      isEdit && !existsInCatalog
        ? `<option value="${esc(entry.knifeId)}" selected>${esc(entry.knifeName)} (удалён со склада)</option>`
        : '';

    const knifeOpts =
      deletedOpt +
      knives
        .map((k) => {
          const sel = isEdit && k.id === entry.knifeId ? ' selected' : '';
          return `<option value="${esc(k.id)}"${sel}>${esc(k.name)} (остаток: ${k.stock})</option>`;
        })
        .join('');

    openModal({
      title: isEdit ? 'Редактировать запись журнала' : 'Новая запись в журнале',
      bodyHtml: `
        <form id="journal-modal-form" class="modal-body" novalidate>
          <div class="field">
            <label for="jm-date">Дата отправки</label>
            <input type="date" id="jm-date" value="${esc(isEdit ? entry.date : todayIso())}">
          </div>
          <div class="field">
            <label for="jm-channel">Компания отправки</label>
            <select id="jm-channel">${renderChannelOptions(isEdit ? entry.channel : 'ОЗОН', false)}</select>
          </div>
          <div class="field">
            <label for="jm-knife">Модель ножа</label>
            <select id="jm-knife">${knifeOpts}</select>
          </div>
          <div class="field">
            <label for="jm-qty">Количество (шт.)</label>
            <input type="number" id="jm-qty" min="1" step="1" value="${isEdit ? entry.qty : 1}">
          </div>
          <div class="field">
            <label for="jm-note">Примечание</label>
            <input type="text" id="jm-note" value="${esc(isEdit ? entry.note || '' : '')}" placeholder="Номер заказа или комментарий">
          </div>
          <label class="checkbox-row">
            <input type="checkbox" id="jm-adjust" checked>
            <span>${isEdit ? 'Пересчитать остаток на складе с учётом изменений' : 'Списать указанное количество со склада'}</span>
          </label>
          <div class="modal-actions">
            <button type="button" class="btn" id="jm-cancel">Отмена</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Сохранить' : 'Добавить'}</button>
          </div>
        </form>
      `,
      onMount(bodyEl, close) {
        const form = bodyEl.querySelector('#journal-modal-form');
        bodyEl.querySelector('#jm-cancel').addEventListener('click', close);

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const payload = {
            date: bodyEl.querySelector('#jm-date').value,
            channel: bodyEl.querySelector('#jm-channel').value,
            knifeId: bodyEl.querySelector('#jm-knife').value,
            qty: Number(bodyEl.querySelector('#jm-qty').value),
            note: bodyEl.querySelector('#jm-note').value,
            adjustStock: bodyEl.querySelector('#jm-adjust').checked,
          };
          try {
            if (isEdit) {
              App.State.updateJournalEntry(entry.id, payload);
              toast('Запись журнала обновлена', 'ok');
            } else {
              App.State.addJournalEntry(payload);
              toast('Запись добавлена в журнал', 'ok');
            }
            close();
          } catch (err) {
            showErrorModal('Ошибка сохранения записи', err.message);
          }
        });
      },
    });
  }

  function renderTable() {
    const tbody = document.getElementById('journal-tbody');
    const summaryEl = document.getElementById('journal-summary');
    if (!tbody) return;

    const all = App.State.getState().journal;
    const invalidDateRange =
      Boolean(filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo);

    const filtered = invalidDateRange
      ? []
      : all
          .filter((item) => {
            if (filters.dateFrom && item.date < filters.dateFrom) return false;
            if (filters.dateTo && item.date > filters.dateTo) return false;
            if (filters.channel && item.channel !== filters.channel) return false;
            if (filters.modelSearch) {
              const hay = `${item.knifeName} ${item.channel} ${item.note || ''}`.toLowerCase();
              if (!hay.includes(filters.modelSearch)) return false;
            }
            return true;
          })
          .sort((a, b) => {
            if (a.date !== b.date) return b.date.localeCompare(a.date);
            return (b.createdAt || 0) - (a.createdAt || 0);
          });

    if (!filtered.length) {
      const msg = invalidDateRange
        ? 'Начальная дата позже конечной — проверьте период фильтра.'
        : all.length
          ? 'По выбранным фильтрам записей нет.'
          : 'Журнал отправок пуст. Проведите отправки на вкладке «Сегодня и доставки» или добавьте запись вручную.';
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${esc(msg)}</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map((j) => {
          const negClass = j.stockAfter < 0 ? 'num-neg' : '';
          return `
            <tr>
              <td>${esc(formatDateRu(j.date))}</td>
              <td>${renderChannelPill(j.channel)}</td>
              <td class="col-name">
                ${esc(j.knifeName)}
                ${j.note ? `<div class="note-sub">${esc(j.note)}</div>` : ''}
              </td>
              <td><strong>${formatNumber(j.qty)}</strong></td>
              <td class="${negClass}">${formatNumber(j.stockAfter)}</td>
              <td>
                <div class="row-actions">
                  <button type="button" class="btn btn-sm btn-ghost" data-action="edit" data-id="${esc(j.id)}">Изменить</button>
                  <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${esc(j.id)}">Удалить</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    if (summaryEl) {
      const shownUnits = filtered.reduce((s, j) => s + j.qty, 0);
      const totalUnits = all.reduce((s, j) => s + j.qty, 0);
      summaryEl.innerHTML = `Найдено записей: <strong>${filtered.length}</strong> из ${all.length} · Отправлено по фильтру: <strong>${formatNumber(shownUnits)}</strong> шт. (всего: ${formatNumber(totalUnits)} шт.)`;
    }
  }

  function render() {
    renderTable();
  }

  App.JournalUI = { init, render };
})(window);
