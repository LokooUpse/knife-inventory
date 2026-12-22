(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { getStockStatus } = App.Config;
  const {
    esc,
    formatNumber,
    formatDateTime,
    toast,
    openModal,
    showErrorModal,
    showConfirmModal,
  } = App.Utils;

  const filters = {
    search: '',
    category: '',
    status: '',
  };

  function init() {
    const searchEl = document.getElementById('stock-filter-search');
    const catEl = document.getElementById('stock-filter-category');
    const statusEl = document.getElementById('stock-filter-status');
    const resetEl = document.getElementById('stock-filter-reset');
    const addBtn = document.getElementById('stock-add-btn');
    const tbody = document.getElementById('stock-tbody');

    if (searchEl) {
      searchEl.addEventListener('input', () => {
        filters.search = searchEl.value.trim().toLowerCase();
        renderTable();
      });
    }

    if (catEl) {
      catEl.addEventListener('change', () => {
        filters.category = catEl.value;
        renderTable();
      });
    }

    if (statusEl) {
      statusEl.addEventListener('change', () => {
        filters.status = statusEl.value;
        renderTable();
      });
    }

    if (resetEl) {
      resetEl.addEventListener('click', () => {
        filters.search = '';
        filters.category = '';
        filters.status = '';
        if (searchEl) searchEl.value = '';
        if (catEl) catEl.value = '';
        if (statusEl) statusEl.value = '';
        renderTable();
      });
    }

    if (addBtn) {
      addBtn.addEventListener('click', () => openKnifeModal(null));
    }

    if (tbody) {
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const id = btn.dataset.id;
        const action = btn.dataset.action;

        try {
          if (action === 'dec') App.State.adjustKnifeStock(id, -1);
          if (action === 'inc') App.State.adjustKnifeStock(id, 1);
          if (action === 'inc5') App.State.adjustKnifeStock(id, 5);
          if (action === 'edit') {
            const knife = App.State.getKnifeById(id);
            if (knife) openKnifeModal(knife);
          }
          if (action === 'delete') {
            const knife = App.State.getKnifeById(id);
            if (!knife) return;
            showConfirmModal({
              title: 'Удалить модель ножа',
              message: `Удалить «${knife.name}» со склада? История в журнале отправок при этом сохранится.`,
              confirmText: 'Удалить',
              danger: true,
              onConfirm() {
                try {
                  App.State.deleteKnife(id);
                  toast(`Модель «${knife.name}» удалена`, 'warn');
                } catch (err) {
                  showErrorModal('Ошибка удаления', err.message);
                }
              },
            });
          }
        } catch (err) {
          showErrorModal('Ошибка изменения остатка', err.message);
        }
      });

      tbody.addEventListener('change', (e) => {
        const input = e.target.closest('input[data-role="stock-input"]');
        if (!input) return;
        // Защита от случайного обнуления остатка, если пользователь стёр поле и закрыл клавиатуру
        if (String(input.value).trim() === '') {
          renderTable();
          return;
        }
        const id = input.dataset.id;
        const val = Number(input.value);
        try {
          App.State.setKnifeStock(id, val);
        } catch (err) {
          renderTable();
          showErrorModal('Некорректный остаток', err.message);
        }
      });
    }
  }

  function openKnifeModal(knife) {
    const isEdit = Boolean(knife);
    const categories = App.State.getCategories();
    const catOptions = categories
      .map((c) => `<option value="${esc(c)}"></option>`)
      .join('');

    openModal({
      title: isEdit ? `Редактировать: ${knife.name}` : 'Новая модель ножа',
      bodyHtml: `
        <form id="knife-modal-form" class="modal-body" novalidate>
          <div class="field">
            <label for="km-name">Название модели</label>
            <input type="text" id="km-name" value="${esc(isEdit ? knife.name : '')}" placeholder="Например, 2.0 Карелка Elmax">
          </div>
          <div class="field">
            <label for="km-category">Категория</label>
            <input type="text" id="km-category" list="km-cat-list" value="${esc(isEdit ? knife.category : categories[0] || 'Классические модели')}" placeholder="Классические модели">
            <datalist id="km-cat-list">${catOptions}</datalist>
          </div>
          <div class="field">
            <label for="km-stock">Количество на складе (шт.)</label>
            <input type="number" id="km-stock" value="${isEdit ? knife.stock : 0}" step="1">
          </div>
          <div class="modal-actions">
            <button type="button" class="btn" id="km-cancel">Отмена</button>
            <button type="submit" class="btn btn-primary">${isEdit ? 'Сохранить' : 'Добавить'}</button>
          </div>
        </form>
      `,
      onMount(bodyEl, close) {
        const form = bodyEl.querySelector('#knife-modal-form');
        const cancelBtn = bodyEl.querySelector('#km-cancel');
        const nameInput = bodyEl.querySelector('#km-name');
        if (nameInput && typeof nameInput.focus === 'function') nameInput.focus();
        if (cancelBtn) cancelBtn.addEventListener('click', close);

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const name = bodyEl.querySelector('#km-name').value;
          const category = bodyEl.querySelector('#km-category').value;
          const rawStock = String(bodyEl.querySelector('#km-stock').value).trim();
          const stock = rawStock === '' ? NaN : Number(rawStock);
          try {
            if (isEdit) {
              App.State.updateKnife(knife.id, { name, category, stock });
              toast('Модель обновлена', 'ok');
            } else {
              App.State.addKnife({ name, category, stock });
              toast(`Нож «${name.trim()}» добавлен`, 'ok');
            }
            close();
          } catch (err) {
            showErrorModal('Ошибка сохранения модели', err.message);
          }
        });
      },
    });
  }

  function populateCategoryFilter() {
    const catEl = document.getElementById('stock-filter-category');
    if (!catEl) return;
    const prev = filters.category;
    const cats = App.State.getCategories();
    catEl.innerHTML =
      '<option value="">Все категории</option>' +
      cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (cats.includes(prev)) {
      catEl.value = prev;
    } else {
      filters.category = '';
      catEl.value = '';
    }
  }

  function renderTable() {
    const tbody = document.getElementById('stock-tbody');
    const updatedEl = document.getElementById('stock-updated-at');
    const summaryEl = document.getElementById('stock-summary');
    if (!tbody) return;

    const st = App.State.getState();
    const threshold = st.settings.lowStockThreshold;

    if (updatedEl) {
      updatedEl.textContent = st.updatedAt ? `Обновлено ${formatDateTime(st.updatedAt)}` : 'Начальный каталог';
    }

    const filtered = st.knives.filter((k) => {
      if (filters.category && k.category !== filters.category) return false;
      if (filters.search) {
        const hay = `${k.name} ${k.category}`.toLowerCase();
        if (!hay.includes(filters.search)) return false;
      }
      if (filters.status) {
        const status = getStockStatus(k.stock, threshold);
        if (status.key !== filters.status) return false;
      }
      return true;
    });

    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="4" class="empty-state">По заданным фильтрам ножей не найдено.</td></tr>';
    } else {
      const groups = new Map();
      filtered.forEach((k) => {
        if (!groups.has(k.category)) groups.set(k.category, []);
        groups.get(k.category).push(k);
      });

      const rows = [];
      groups.forEach((items, category) => {
        const catTotal = items.reduce((s, x) => s + x.stock, 0);
        rows.push(
          `<tr class="grp-row"><td colspan="4">${esc(category)}<span class="grp-meta">${items.length} мод. · ${formatNumber(catTotal)} шт.</span></td></tr>`
        );
        items.forEach((k) => {
          const status = getStockStatus(k.stock, threshold);
          rows.push(`
            <tr>
              <td class="col-name">${esc(k.name)}</td>
              <td>
                <div class="qty-stepper">
                  <button type="button" class="btn btn-icon" data-action="dec" data-id="${esc(k.id)}" aria-label="Убавить 1">−</button>
                  <input type="number" data-role="stock-input" data-id="${esc(k.id)}" value="${k.stock}" step="1" aria-label="Остаток ${esc(k.name)}">
                  <button type="button" class="btn btn-icon" data-action="inc" data-id="${esc(k.id)}" aria-label="Прибавить 1">+</button>
                  <button type="button" class="btn btn-sm" data-action="inc5" data-id="${esc(k.id)}">+5</button>
                </div>
              </td>
              <td><span class="pill ${status.cssClass}">${esc(status.label)}</span></td>
              <td>
                <div class="row-actions">
                  <button type="button" class="btn btn-sm btn-ghost" data-action="edit" data-id="${esc(k.id)}">Изменить</button>
                  <button type="button" class="btn btn-sm btn-danger" data-action="delete" data-id="${esc(k.id)}">Удалить</button>
                </div>
              </td>
            </tr>
          `);
        });
      });

      tbody.innerHTML = rows.join('');
    }

    if (summaryEl) {
      const shownQty = filtered.reduce((s, k) => s + k.stock, 0);
      const totalQty = st.knives.reduce((s, k) => s + k.stock, 0);
      summaryEl.innerHTML = `Показано моделей: <strong>${filtered.length}</strong> из ${st.knives.length} · Остаток: <strong>${formatNumber(shownQty)}</strong> шт. (всего: ${formatNumber(totalQty)} шт.)`;
    }
  }

  function render() {
    populateCategoryFilter();
    renderTable();
  }

  App.StockUI = { init, render };
})(window);
