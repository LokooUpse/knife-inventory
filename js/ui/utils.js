(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { CHANNEL_MAP, CHANNELS } = App.Config;

  let syncModalTimer = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('ru-RU');
  }

  function formatDateRu(isoDate) {
    if (!isoDate) return '—';
    const parts = String(isoDate).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}.${parts[1]}.${parts[0]}`;
  }

  function formatDateShort(isoDate) {
    if (!isoDate) return '—';
    const parts = String(isoDate).split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}.${parts[1]}`;
  }

  function formatDateTime(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
  }

  function formatHeaderDate() {
    const d = new Date();
    return d.toLocaleDateString('ru-RU', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  function renderChannelPill(channelId) {
    const ch = CHANNEL_MAP[channelId];
    const css = ch ? ch.cssClass : 'c-ozon';
    const label = ch ? ch.label : channelId;
    return `<span class="pill ${css}">${esc(label)}</span>`;
  }

  function renderChannelOptions(selected, includeAll) {
    const opts = [];
    if (includeAll) {
      opts.push('<option value="">Все компании</option>');
    }
    CHANNELS.forEach((ch) => {
      const sel = ch.id === selected ? ' selected' : '';
      opts.push(`<option value="${esc(ch.id)}"${sel}>${esc(ch.label)}</option>`);
    });
    return opts.join('');
  }

  function toast(message, type) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type || 'ok'}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2800);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // --- Модальные окна ---

  function openModal({ title, bodyHtml, isError, isDanger, onMount }) {
    const backdrop = document.getElementById('modal-backdrop');
    const card = document.getElementById('modal-card');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    if (!backdrop || !card || !titleEl || !bodyEl) return;

    card.classList.toggle('modal-error', Boolean(isError));
    card.classList.toggle('modal-danger', Boolean(isDanger && !isError));
    card.setAttribute('role', isError || isDanger ? 'alertdialog' : 'dialog');
    titleEl.textContent = title;
    bodyEl.innerHTML = bodyHtml;
    backdrop.hidden = false;

    if (typeof onMount === 'function') {
      onMount(bodyEl, closeModal);
    }
  }

  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    const card = document.getElementById('modal-card');
    const bodyEl = document.getElementById('modal-body');
    if (backdrop) backdrop.hidden = true;
    if (card) {
      card.classList.remove('modal-error');
      card.classList.remove('modal-danger');
    }
    if (bodyEl) bodyEl.innerHTML = '';
  }

  /**
   * Модальное окно ошибки — используется при любых ошибках валидации, БД, импорта и сбоях.
   */
  function showErrorModal(title, message, details) {
    const cleanTitle = title || 'Ошибка';
    const cleanMsg = message || 'Произошла непредвиденная ошибка.';
    const detailsHtml = details
      ? `<div class="error-details-box">${esc(details)}</div>`
      : '';

    openModal({
      title: cleanTitle,
      isError: true,
      bodyHtml: `
        <div class="modal-body">
          <p class="error-message-text">${esc(cleanMsg)}</p>
          ${detailsHtml}
          <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="err-modal-ok">Понятно</button>
          </div>
        </div>
      `,
      onMount(bodyEl, close) {
        const okBtn = bodyEl.querySelector('#err-modal-ok');
        if (okBtn) {
          okBtn.addEventListener('click', close);
          if (typeof okBtn.focus === 'function') okBtn.focus();
        }
      },
    });
  }

  /**
   * Минималистичное модальное окно подтверждения (вместо системного confirm).
   */
  function showConfirmModal({
    title,
    message,
    confirmText,
    danger,
    checkboxLabel,
    checkboxChecked,
    onConfirm,
  }) {
    const checkboxHtml = checkboxLabel
      ? `<label class="checkbox-row"><input type="checkbox" id="cfm-check"${checkboxChecked ? ' checked' : ''}><span>${esc(checkboxLabel)}</span></label>`
      : '';

    openModal({
      title: title || 'Подтверждение',
      isError: false,
      isDanger: Boolean(danger),
      bodyHtml: `
        <div class="modal-body">
          <p class="error-message-text">${esc(message || '')}</p>
          ${checkboxHtml}
          <div class="modal-actions">
            <button type="button" class="btn" id="cfm-cancel">Отмена</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="cfm-ok">${esc(confirmText || 'Подтвердить')}</button>
          </div>
        </div>
      `,
      onMount(bodyEl, close) {
        const cancelBtn = bodyEl.querySelector('#cfm-cancel');
        const okBtn = bodyEl.querySelector('#cfm-ok');
        if (cancelBtn) cancelBtn.addEventListener('click', close);
        if (okBtn) {
          okBtn.addEventListener('click', () => {
            const checkEl = bodyEl.querySelector('#cfm-check');
            const checked = checkEl ? checkEl.checked : false;
            close();
            if (typeof onConfirm === 'function') {
              onConfirm(checked);
            }
          });
        }
        // На опасных действиях по умолчанию фокус на «Отмена», чтобы случайный Enter не удалил данные
        const focusTarget = danger ? cancelBtn : okBtn;
        if (focusTarget && typeof focusTarget.focus === 'function') {
          focusTarget.focus();
        }
      },
    });
  }

  /**
   * Модальное уведомление от самого сайта для статуса загрузки и сохранения в БД.
   */
  function showSyncModal({ phase, title, message, autoCloseMs }) {
    const wrap = document.getElementById('sync-modal');
    const card = document.getElementById('sync-modal-card');
    const titleEl = document.getElementById('sync-modal-title');
    const textEl = document.getElementById('sync-modal-text');
    const progressEl = document.getElementById('sync-modal-progress');
    if (!wrap || !card || !titleEl || !textEl) return;

    if (syncModalTimer) {
      clearTimeout(syncModalTimer);
      syncModalTimer = null;
    }

    const safePhase = phase || 'loading';
    card.className = `sync-modal-card phase-${safePhase}`;
    titleEl.textContent = title || 'Синхронизация с БД';
    textEl.textContent = message || '';
    if (progressEl) {
      progressEl.hidden = safePhase !== 'loading' && safePhase !== 'saving';
    }
    wrap.hidden = false;

    if (autoCloseMs && autoCloseMs > 0) {
      syncModalTimer = setTimeout(() => {
        hideSyncModal();
      }, autoCloseMs);
    }
  }

  function hideSyncModal() {
    if (syncModalTimer) {
      clearTimeout(syncModalTimer);
      syncModalTimer = null;
    }
    const wrap = document.getElementById('sync-modal');
    if (wrap) wrap.hidden = true;
  }

  function initModalEvents() {
    const backdrop = document.getElementById('modal-backdrop');
    const closeBtn = document.getElementById('modal-close');
    const syncCloseBtn = document.getElementById('sync-modal-close');
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (syncCloseBtn) syncCloseBtn.addEventListener('click', hideSyncModal);
    if (backdrop) {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && backdrop && !backdrop.hidden) {
        closeModal();
      }
    });
  }

  function installGlobalErrorHandlers() {
    global.addEventListener('error', (event) => {
      if (event && event.message) {
        showErrorModal('Непредвиденная ошибка', event.message);
      }
    });
    global.addEventListener('unhandledrejection', (event) => {
      const reason = event && event.reason;
      const msg = reason && reason.message ? reason.message : String(reason || 'Ошибка выполнения запроса');
      showErrorModal('Ошибка операции', msg);
    });
  }

  App.Utils = {
    esc,
    formatNumber,
    formatDateRu,
    formatDateShort,
    formatDateTime,
    formatHeaderDate,
    renderChannelPill,
    renderChannelOptions,
    toast,
    downloadFile,
    openModal,
    closeModal,
    showErrorModal,
    showConfirmModal,
    showSyncModal,
    hideSyncModal,
    initModalEvents,
    installGlobalErrorHandlers,
  };
})(window);
