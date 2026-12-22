(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { CHANNELS, getStockStatus, todayIso } = App.Config;
  const {
    esc,
    formatNumber,
    formatDateRu,
    renderChannelPill,
    renderChannelOptions,
    toast,
    showErrorModal,
    showConfirmModal,
  } = App.Utils;

  const uiState = {
    selectedChannel: 'ОЗОН',
    selectedDate: todayIso(),
    entrySearch: '',
    filterSearch: '',
    filterChannel: '',
  };

  function init() {
    const channelSelect = document.getElementById('today-channel');
    const dateInput = document.getElementById('today-date');
    const entrySearch = document.getElementById('today-entry-search');
    const entryTbody = document.getElementById('today-entry-tbody');

    const filterChannel = document.getElementById('today-filter-channel');
    const filterSearch = document.getElementById('today-filter-search');
    const filterReset = document.getElementById('today-filter-reset');
    const commitBtn = document.getElementById('today-commit-btn');
    const tbody = document.getElementById('today-tbody');

    if (channelSelect) {
      channelSelect.innerHTML = renderChannelOptions(uiState.selectedChannel, false);
      channelSelect.value = uiState.selectedChannel;
      channelSelect.addEventListener('change', () => {
        uiState.selectedChannel = channelSelect.value || 'ОЗОН';
        renderEntryTable();
      });
    }

    if (dateInput) {
      dateInput.value = uiState.selectedDate;
      dateInput.addEventListener('change', () => {
        uiState.selectedDate = dateInput.value || todayIso();
        renderEntryTable();
      });
    }

    if (entrySearch) {
      entrySearch.addEventListener('input', () => {
        uiState.entrySearch = entrySearch.value.trim().toLowerCase();
        renderEntryTable();
      });
    }

    if (entryTbody) {
      entryTbody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-entry-action]');
        if (!btn || btn.disabled) return;
        const knifeId = btn.dataset.knifeId;
        const action = btn.dataset.entryAction;
        const delta = action === 'inc' ? 1 : action === 'dec' ? -1 : 0;
        if (!delta) return;
        try {
          App.State.adjustPendingForKnife({
            channel: uiState.selectedChannel,
            knifeId,
            delta,
            date: uiState.selectedDate,
          });
        } catch (err) {
          showErrorModal('Ошибка ввода отправки', err.message);
        }
      });

      entryTbody.addEventListener('change', (e) => {
        const input = e.target.closest('input[data-role="entry-qty"]');
        if (!input) return;
        const knifeId = input.dataset.knifeId;
        const raw = String(input.value).trim();
        const val = raw === '' ? 0 : Number(raw);
        try {
          App.State.setPendingShipmentQty({
            channel: uiState.selectedChannel,
            knifeId,
            qty: val,
            date: uiState.selectedDate,
          });
        } catch (err) {
          renderEntryTable();
          showErrorModal('Некорректное количество', err.message);
        }
      });
    }

    if (filterChannel) {
      filterChannel.innerHTML = renderChannelOptions('', true);
      filterChannel.value = '';
      filterChannel.addEventListener('change', () => {
        uiState.filterChannel = filterChannel.value;
        renderQueueTable();
      });
    }

    if (filterSearch) {
      filterSearch.addEventListener('input', () => {
        uiState.filterSearch = filterSearch.value.trim().toLowerCase();
        renderQueueTable();
      });
    }

    if (filterReset) {
      filterReset.addEventListener('click', () => {
        uiState.filterSearch = '';
        uiState.filterChannel = '';
        if (filterSearch) filterSearch.value = '';
        if (filterChannel) filterChannel.value = '';
        renderQueueTable();
      });
    }

    if (commitBtn) {
      commitBtn.addEventListener('click', () => {
        const pending = App.State.getState().pendingShipments;
        if (!pending.length) {
          showErrorModal(
            'Нет данных для проведения',
            'Список отправок пуст. Укажите количество хотя бы по одной модели.'
          );
          return;
        }
        const total = pending.reduce((sum, p) => sum + p.qty, 0);
        showConfirmModal({
          title: 'Провести отправки за день',
          message: `Будет проведено позиций: ${pending.length} (${total} шт.). Указанное количество спишется из остатков на складе и запишется в журнал.`,
          confirmText: 'Провести и списать',
          onConfirm() {
            try {
              const res = App.State.commitPendingDay();
              toast(`Проведено ${res.committedCount} поз. (${res.totalUnits} шт.)`, 'ok');
            } catch (err) {
              showErrorModal('Ошибка проведения дня', err.message);
            }
          },
        });
      });
    }

    if (tbody) {
      tbody.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-action]');
        if (!btn) return;
        const id = btn.dataset.id;
        const action = btn.dataset.action;
        try {
          if (action === 'inc') App.State.updatePendingQty(id, 1);
          if (action === 'dec') App.State.updatePendingQty(id, -1);
          if (action === 'remove') {
            App.State.removePendingShipment(id);
            toast('Позиция убрана из очереди', 'warn');
          }
        } catch (err) {
          showErrorModal('Ошибка изменения очереди', err.message);
        }
      });
    }
  }

  function renderKpis() {
    const st = App.State.getState();
    const today = todayIso();

    const pendingUnits = st.pendingShipments.reduce((s, p) => s + p.qty, 0);
    const committedTodayUnits = st.journal
      .filter((j) => j.date === today)
      .reduce((s, j) => s + j.qty, 0);
    const totalStock = st.knives.reduce((s, k) => s + Math.max(0, k.stock), 0);
    const inStockModels = st.knives.filter((k) => {
      const status = getStockStatus(k.stock, st.settings.lowStockThreshold);
      return status.key === 'ok';
    }).length;
    const lowOrZeroCount = st.knives.length - inStockModels;

    const elToday = document.getElementById('kpi-today');
    const elTodaySub = document.getElementById('kpi-today-sub');
    const elStock = document.getElementById('kpi-stock');
    const elLow = document.getElementById('kpi-low');
    const elChannels = document.getElementById('kpi-channels');
    const navBadge = document.getElementById('nav-today-badge');

    if (elToday) elToday.textContent = formatNumber(pendingUnits + committedTodayUnits);
    if (elTodaySub) {
      elTodaySub.textContent = `В очереди: ${pendingUnits} · Проведено: ${committedTodayUnits}`;
    }
    if (elStock) elStock.textContent = formatNumber(totalStock);
    if (elLow) elLow.textContent = formatNumber(lowOrZeroCount);
    if (elChannels) elChannels.textContent = String(CHANNELS.length);
    if (navBadge) {
      navBadge.textContent = String(st.pendingShipments.length);
      navBadge.hidden = st.pendingShipments.length === 0;
    }
  }

  function renderEntryTable() {
    const tbody = document.getElementById('today-entry-tbody');
    const channelSumEl = document.getElementById('today-channel-sum');
    if (!tbody) return;

    const st = App.State.getState();
    const ch = uiState.selectedChannel;
    const dt = uiState.selectedDate;
    const query = uiState.entrySearch;

    const channelTotal = st.pendingShipments
      .filter((p) => p.channel === ch && p.date === dt)
      .reduce((s, p) => s + p.qty, 0);

    if (channelSumEl) {
      channelSumEl.innerHTML = `${renderChannelPill(ch)} <span class="panel-meta">за ${esc(formatDateRu(dt))}: <strong>${formatNumber(channelTotal)}</strong> шт.</span>`;
    }

    const filtered = query
      ? st.knives.filter(
          (k) =>
            k.name.toLowerCase().includes(query) ||
            k.category.toLowerCase().includes(query)
        )
      : st.knives;

    if (!filtered.length) {
      tbody.innerHTML =
        '<tr><td colspan="3" class="empty-state">По запросу модели не найдены.</td></tr>';
      return;
    }

    const groups = new Map();
    filtered.forEach((k) => {
      if (!groups.has(k.category)) groups.set(k.category, []);
      groups.get(k.category).push(k);
    });

    const rows = [];
    groups.forEach((items, category) => {
      const catSelected = items.reduce(
        (s, k) => s + App.State.getPendingQtyFor(ch, k.id, dt),
        0
      );
      rows.push(
        `<tr class="grp-row"><td colspan="3">${esc(category)}<span class="grp-meta">${items.length} мод.${catSelected > 0 ? ` · к отправке: ${catSelected} шт.` : ''}</span></td></tr>`
      );

      items.forEach((k) => {
        const qty = App.State.getPendingQtyFor(ch, k.id, dt);
        const totalPendingAllChannels = App.State.getTotalPendingQtyForKnife(k.id);
        const afterStock = k.stock - totalPendingAllChannels;
        const rowClass = qty > 0 ? 'row-selected' : '';
        const stockNote =
          totalPendingAllChannels > 0
            ? `${k.stock} → <strong class="${afterStock < 0 ? 'num-neg' : ''}">${afterStock}</strong>`
            : `${k.stock}`;

        rows.push(`
          <tr class="${rowClass}">
            <td class="col-name">${esc(k.name)}</td>
            <td>
              <div class="qty-stepper">
                <button type="button" class="btn btn-icon" data-entry-action="dec" data-knife-id="${esc(k.id)}" aria-label="Уменьшить"${qty <= 0 ? ' disabled' : ''}>−</button>
                <input type="number" data-role="entry-qty" data-knife-id="${esc(k.id)}" value="${qty}" min="0" step="1" aria-label="Отправка ${esc(k.name)}">
                <button type="button" class="btn btn-icon" data-entry-action="inc" data-knife-id="${esc(k.id)}" aria-label="Увеличить">+</button>
              </div>
            </td>
            <td style="color:var(--muted);white-space:nowrap">${stockNote}</td>
          </tr>
        `);
      });
    });

    tbody.innerHTML = rows.join('');
  }

  function renderQueueTable() {
    const tbody = document.getElementById('today-tbody');
    const summaryEl = document.getElementById('today-summary');
    const commitBtn = document.getElementById('today-commit-btn');
    if (!tbody) return;

    const st = App.State.getState();
    const allPending = st.pendingShipments;

    const filtered = allPending.filter((item) => {
      if (uiState.filterChannel && item.channel !== uiState.filterChannel) return false;
      if (uiState.filterSearch) {
        const hay = `${item.knifeName} ${item.channel} ${item.note || ''}`.toLowerCase();
        if (!hay.includes(uiState.filterSearch)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      const msg = allPending.length
        ? 'По заданным фильтрам отправок не найдено.'
        : 'Пока ничего не выбрано. Укажите количество ножей по нужной компании выше.';
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">${esc(msg)}</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map((item) => {
          const knife = App.State.getKnifeById(item.knifeId);
          const stockText = knife ? `${knife.stock} шт.` : '—';
          return `
            <tr>
              <td>${esc(formatDateRu(item.date))}</td>
              <td>${renderChannelPill(item.channel)}</td>
              <td class="col-name">${esc(item.knifeName)}</td>
              <td>
                <div class="qty-stepper">
                  <button type="button" class="btn btn-icon" data-action="dec" data-id="${esc(item.id)}" aria-label="Уменьшить">−</button>
                  <strong style="min-width:24px;display:inline-block">${item.qty}</strong>
                  <button type="button" class="btn btn-icon" data-action="inc" data-id="${esc(item.id)}" aria-label="Увеличить">+</button>
                </div>
              </td>
              <td style="color:var(--muted)">${esc(stockText)}</td>
              <td>
                <button type="button" class="btn btn-sm btn-danger" data-action="remove" data-id="${esc(item.id)}">Удалить</button>
              </td>
            </tr>
          `;
        })
        .join('');
    }

    const shownUnits = filtered.reduce((s, p) => s + p.qty, 0);
    const totalUnits = allPending.reduce((s, p) => s + p.qty, 0);

    if (summaryEl) {
      summaryEl.innerHTML =
        filtered.length !== allPending.length
          ? `Показано: <strong>${filtered.length}</strong> из ${allPending.length} поз. (<strong>${shownUnits}</strong> из ${totalUnits} шт.)`
          : `В очереди к списанию: <strong>${allPending.length}</strong> поз. · <strong>${totalUnits}</strong> шт.`;
    }
    if (commitBtn) {
      commitBtn.disabled = allPending.length === 0;
    }
  }

  function render() {
    renderKpis();
    renderEntryTable();
    renderQueueTable();
  }

  App.TodayUI = { init, render };
})(window);
