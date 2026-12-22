(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});
  const { STORAGE_KEYS, createInitialState, createDefaultDbConfig, todayIso } = App.Config;

  let state = loadLocalState();
  let dbConfig = loadDbConfig();
  const listeners = new Set();

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function loadLocalState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEYS.STATE);
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch (e) {
      console.warn('Ошибка чтения localStorage:', e);
    }
    return createInitialState();
  }

  function loadDbConfig() {
    const defaults = createDefaultDbConfig();
    try {
      const raw = global.localStorage.getItem(STORAGE_KEYS.DB_CONFIG);
      if (raw) {
        const merged = Object.assign({}, defaults, JSON.parse(raw));
        if (merged.provider !== 'jsonbin' && merged.provider !== 'local') {
          merged.provider = 'jsonbin';
        }
        if (!String(merged.jsonbinKey || '').trim()) {
          merged.jsonbinKey = defaults.jsonbinKey;
        }
        return merged;
      }
    } catch (e) {
      console.warn('Ошибка чтения настроек БД:', e);
    }
    return defaults;
  }

  function normalizeState(raw) {
    const fallback = createInitialState();
    if (!raw || typeof raw !== 'object') return fallback;

    const knives = Array.isArray(raw.knives)
      ? raw.knives
          .map((k) => {
            let cat = String(k.category || 'Прочее').trim() || 'Прочее';
            const name = String(k.name || '').trim();
            // Автомиграция категорий из предыдущей версии
            if (cat === 'Термодерево') cat = 'Tutum';
            if (name === 'Колобки' && cat === 'Модели 2.0') cat = 'Классические модели';
            return {
              id: String(k.id || uid('k')),
              category: cat,
              name,
              stock: Number.isFinite(Number(k.stock)) ? Math.trunc(Number(k.stock)) : 0,
            };
          })
          .filter((k) => k.name.length > 0)
      : fallback.knives;

    return {
      version: 2,
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
      settings: Object.assign(
        { lowStockThreshold: 5, allowNegativeStock: true },
        raw.settings || {}
      ),
      knives,
      pendingShipments: Array.isArray(raw.pendingShipments)
        ? raw.pendingShipments.map((p) => ({
            id: String(p.id || uid('p')),
            date: String(p.date || todayIso()),
            channel: String(p.channel || 'ОЗОН'),
            knifeId: String(p.knifeId || ''),
            knifeName: String(p.knifeName || ''),
            qty: Math.max(1, Math.trunc(Number(p.qty) || 1)),
            note: String(p.note || ''),
          }))
        : [],
      journal: Array.isArray(raw.journal)
        ? raw.journal.map((j) => ({
            id: String(j.id || uid('j')),
            date: String(j.date || todayIso()),
            createdAt: Number(j.createdAt) || Date.now(),
            channel: String(j.channel || 'ОЗОН'),
            knifeId: String(j.knifeId || ''),
            knifeName: String(j.knifeName || ''),
            qty: Math.max(1, Math.trunc(Number(j.qty) || 1)),
            stockAfter: Number.isFinite(Number(j.stockAfter)) ? Math.trunc(Number(j.stockAfter)) : 0,
            note: String(j.note || ''),
          }))
        : [],
    };
  }

  function persistLocal() {
    try {
      global.localStorage.setItem(STORAGE_KEYS.STATE, JSON.stringify(state));
    } catch (e) {
      throw new Error('Не удалось сохранить данные в локальное хранилище браузера: ' + e.message);
    }
  }

  function notify(source) {
    listeners.forEach((fn) => {
      try {
        fn(state, source);
      } catch (err) {
        console.error('Ошибка обновления интерфейса:', err);
      }
    });
  }

  function commitChange(options) {
    const opts = options || {};
    if (!opts.preserveTimestamp) {
      state.updatedAt = Date.now();
    }
    persistLocal();
    notify(opts.source || 'local');
    if (opts.sync !== false && App.Sync && typeof App.Sync.schedulePush === 'function') {
      App.Sync.schedulePush();
    }
  }

  function getState() {
    return state;
  }

  function getDbConfig() {
    return dbConfig;
  }

  function saveDbConfig(partial) {
    dbConfig = Object.assign({}, dbConfig, partial);
    try {
      global.localStorage.setItem(STORAGE_KEYS.DB_CONFIG, JSON.stringify(dbConfig));
    } catch (e) {
      throw new Error('Не удалось сохранить настройки БД: ' + e.message);
    }
    notify('dbConfig');
    return dbConfig;
  }

  function replaceStateFromRemote(remoteData) {
    state = normalizeState(remoteData);
    persistLocal();
    notify('remote');
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function getKnifeById(id) {
    return state.knives.find((k) => k.id === id) || null;
  }

  function getCategories() {
    const set = new Set(App.Config.DEFAULT_CATEGORIES);
    state.knives.forEach((k) => {
      if (k.category) set.add(k.category);
    });
    return Array.from(set);
  }

  // --- CRUD: Ножи ---

  function addKnife({ name, category, stock }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new Error('Введите название модели ножа.');
    }
    const duplicate = state.knives.some(
      (k) => k.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      throw new Error(`Модель «${cleanName}» уже существует на складе.`);
    }

    const parsedStock = Number(stock);
    if (!Number.isFinite(parsedStock)) {
      throw new Error('Количество на складе должно быть корректным числом.');
    }
    const intStock = Math.trunc(parsedStock);
    if (!state.settings.allowNegativeStock && intStock < 0) {
      throw new Error('Отрицательные остатки отключены в настройках.');
    }

    const cleanCat = String(category || 'Прочее').trim() || 'Прочее';
    const knife = {
      id: uid('k'),
      name: cleanName,
      category: cleanCat,
      stock: intStock,
    };
    state.knives.push(knife);
    commitChange();
    return knife;
  }

  function updateKnife(id, { name, category, stock }) {
    const knife = getKnifeById(id);
    if (!knife) throw new Error('Модель ножа не найдена.');

    if (name !== undefined) {
      const cleanName = String(name).trim();
      if (!cleanName) throw new Error('Название модели не может быть пустым.');
      const duplicate = state.knives.some(
        (k) => k.id !== id && k.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) throw new Error(`Модель «${cleanName}» уже существует.`);
      knife.name = cleanName;
      state.pendingShipments.forEach((p) => {
        if (p.knifeId === id) p.knifeName = cleanName;
      });
    }
    if (category !== undefined) {
      knife.category = String(category).trim() || 'Прочее';
    }
    if (stock !== undefined) {
      const parsed = Number(stock);
      if (!Number.isFinite(parsed)) {
        throw new Error('Остаток должен быть корректным числом.');
      }
      const intVal = Math.trunc(parsed);
      if (!state.settings.allowNegativeStock && intVal < 0) {
        throw new Error('Отрицательные остатки отключены в настройках.');
      }
      knife.stock = intVal;
    }
    commitChange();
    return knife;
  }

  function adjustKnifeStock(id, delta) {
    const knife = getKnifeById(id);
    if (!knife) throw new Error('Модель ножа не найдена.');
    const next = knife.stock + Math.trunc(Number(delta) || 0);
    if (!state.settings.allowNegativeStock && next < 0) {
      throw new Error('Нельзя уменьшить остаток ниже нуля (отключено в настройках).');
    }
    knife.stock = next;
    commitChange();
    return knife;
  }

  function setKnifeStock(id, value) {
    const knife = getKnifeById(id);
    if (!knife) throw new Error('Модель ножа не найдена.');
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      throw new Error('Введите корректное целое число.');
    }
    const intVal = Math.trunc(parsed);
    if (!state.settings.allowNegativeStock && intVal < 0) {
      throw new Error('Отрицательные остатки отключены в настройках.');
    }
    knife.stock = intVal;
    commitChange();
    return knife;
  }

  function deleteKnife(id) {
    const idx = state.knives.findIndex((k) => k.id === id);
    if (idx === -1) throw new Error('Модель ножа не найдена.');
    state.knives.splice(idx, 1);
    state.pendingShipments = state.pendingShipments.filter((p) => p.knifeId !== id);
    commitChange();
    return true;
  }

  // --- CRUD: Очередь отправок («Сегодня») ---

  function getPendingQtyFor(channel, knifeId, date) {
    const cleanDate = date || todayIso();
    return state.pendingShipments
      .filter((p) => p.channel === channel && p.knifeId === knifeId && p.date === cleanDate)
      .reduce((sum, p) => sum + p.qty, 0);
  }

  function getTotalPendingQtyForKnife(knifeId) {
    return state.pendingShipments
      .filter((p) => p.knifeId === knifeId)
      .reduce((sum, p) => sum + p.qty, 0);
  }

  /**
   * Устанавливает точное количество к отправке для пары (компания, нож, дата).
   * При 0 удаляет позицию из очереди.
   */
  function setPendingShipmentQty({ channel, knifeId, qty, date }) {
    const knife = getKnifeById(knifeId);
    if (!knife) throw new Error('Модель ножа не найдена.');

    const parsed = Number(qty);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new Error('Количество к отправке не может быть отрицательным.');
    }
    const intQty = Math.trunc(parsed);
    const cleanDate = date || todayIso();
    const cleanChannel = channel || 'ОЗОН';

    const matches = state.pendingShipments.filter(
      (p) => p.channel === cleanChannel && p.knifeId === knife.id && p.date === cleanDate
    );

    if (intQty === 0) {
      if (matches.length > 0) {
        state.pendingShipments = state.pendingShipments.filter(
          (p) => !(p.channel === cleanChannel && p.knifeId === knife.id && p.date === cleanDate)
        );
        commitChange();
      }
      return null;
    }

    if (matches.length > 0) {
      const primary = matches[0];
      primary.qty = intQty;
      primary.knifeName = knife.name;
      if (matches.length > 1) {
        const dupIds = new Set(matches.slice(1).map((m) => m.id));
        state.pendingShipments = state.pendingShipments.filter((p) => !dupIds.has(p.id));
      }
      commitChange();
      return primary;
    }

    const item = {
      id: uid('p'),
      date: cleanDate,
      channel: cleanChannel,
      knifeId: knife.id,
      knifeName: knife.name,
      qty: intQty,
      note: '',
    };
    state.pendingShipments.unshift(item);
    commitChange();
    return item;
  }

  function adjustPendingForKnife({ channel, knifeId, delta, date }) {
    const current = getPendingQtyFor(channel, knifeId, date);
    const next = Math.max(0, current + Math.trunc(Number(delta) || 0));
    return setPendingShipmentQty({ channel, knifeId, qty: next, date });
  }

  function addPendingShipment({ channel, knifeId, qty, date, note }) {
    const knife = getKnifeById(knifeId);
    if (!knife) throw new Error('Выберите существующую модель ножа.');

    const parsedQty = Number(qty);
    if (!Number.isFinite(parsedQty) || Math.trunc(parsedQty) < 1) {
      throw new Error('Количество для отправки должно быть не меньше 1.');
    }
    const amount = Math.trunc(parsedQty);
    const cleanDate = date || todayIso();
    const cleanNote = String(note || '').trim();

    const existing = state.pendingShipments.find(
      (p) =>
        p.channel === channel &&
        p.knifeId === knife.id &&
        p.date === cleanDate &&
        p.note === cleanNote
    );

    if (existing) {
      existing.qty += amount;
      commitChange();
      return existing;
    }

    const item = {
      id: uid('p'),
      date: cleanDate,
      channel: channel || 'ОЗОН',
      knifeId: knife.id,
      knifeName: knife.name,
      qty: amount,
      note: cleanNote,
    };
    state.pendingShipments.unshift(item);
    commitChange();
    return item;
  }

  function updatePendingQty(id, delta) {
    const item = state.pendingShipments.find((p) => p.id === id);
    if (!item) return null;
    const next = item.qty + Math.trunc(Number(delta) || 0);
    if (next <= 0) {
      return removePendingShipment(id);
    }
    item.qty = next;
    commitChange();
    return item;
  }

  function removePendingShipment(id) {
    const before = state.pendingShipments.length;
    state.pendingShipments = state.pendingShipments.filter((p) => p.id !== id);
    if (state.pendingShipments.length !== before) {
      commitChange();
      return true;
    }
    return false;
  }

  function commitPendingDay() {
    if (!state.pendingShipments.length) {
      throw new Error('Список отправок пуст. Нечего проводить.');
    }

    if (!state.settings.allowNegativeStock) {
      const needed = new Map();
      state.pendingShipments.forEach((p) => {
        needed.set(p.knifeId, (needed.get(p.knifeId) || 0) + p.qty);
      });
      for (const [kId, reqQty] of needed.entries()) {
        const knife = getKnifeById(kId);
        if (knife && knife.stock < reqQty) {
          throw new Error(
            `Недостаточно на складе для модели «${knife.name}»: нужно ${reqQty} шт., доступно ${knife.stock} шт.`
          );
        }
      }
    }

    const now = Date.now();
    let totalUnits = 0;
    const committedCount = state.pendingShipments.length;

    const items = [...state.pendingShipments].reverse();
    items.forEach((p, idx) => {
      const knife = getKnifeById(p.knifeId);
      let stockAfter = 0;
      if (knife) {
        knife.stock -= p.qty;
        stockAfter = knife.stock;
      }
      totalUnits += p.qty;
      state.journal.unshift({
        id: uid('j'),
        date: p.date || todayIso(),
        createdAt: now + idx,
        channel: p.channel,
        knifeId: p.knifeId,
        knifeName: knife ? knife.name : p.knifeName,
        qty: p.qty,
        stockAfter,
        note: p.note || '',
      });
    });

    state.pendingShipments = [];
    commitChange();
    return { committedCount, totalUnits };
  }

  // --- CRUD: Журнал отправок ---

  function addJournalEntry({ date, channel, knifeId, qty, note, adjustStock }) {
    const knife = getKnifeById(knifeId);
    if (!knife) throw new Error('Выберите модель ножа.');
    const parsedQty = Number(qty);
    if (!Number.isFinite(parsedQty) || Math.trunc(parsedQty) < 1) {
      throw new Error('Количество должно быть не меньше 1.');
    }
    const amount = Math.trunc(parsedQty);

    if (adjustStock && !state.settings.allowNegativeStock && knife.stock < amount) {
      throw new Error(
        `Недостаточно на складе для «${knife.name}»: доступно ${knife.stock} шт.`
      );
    }

    let stockAfter = knife.stock;
    if (adjustStock) {
      knife.stock -= amount;
      stockAfter = knife.stock;
    }

    const entry = {
      id: uid('j'),
      date: date || todayIso(),
      createdAt: Date.now(),
      channel: channel || 'ОЗОН',
      knifeId: knife.id,
      knifeName: knife.name,
      qty: amount,
      stockAfter,
      note: String(note || '').trim(),
    };
    state.journal.unshift(entry);
    commitChange();
    return entry;
  }

  function updateJournalEntry(id, { date, channel, knifeId, qty, note, adjustStock }) {
    const entry = state.journal.find((j) => j.id === id);
    if (!entry) throw new Error('Запись журнала не найдена.');

    const parsedQty = Number(qty);
    if (!Number.isFinite(parsedQty) || Math.trunc(parsedQty) < 1) {
      throw new Error('Количество должно быть не меньше 1.');
    }
    const newQty = Math.trunc(parsedQty);
    const newKnife = getKnifeById(knifeId) || getKnifeById(entry.knifeId);

    if (adjustStock) {
      const oldKnife = getKnifeById(entry.knifeId);
      const projected =
        newKnife && oldKnife && newKnife.id === oldKnife.id
          ? oldKnife.stock + entry.qty - newQty
          : newKnife
            ? newKnife.stock - newQty
            : 0;

      if (!state.settings.allowNegativeStock && projected < 0) {
        throw new Error(
          `После пересчёта остаток «${newKnife ? newKnife.name : ''}» станет отрицательным (${projected}).`
        );
      }

      if (oldKnife) oldKnife.stock += entry.qty;
      if (newKnife) {
        newKnife.stock -= newQty;
        entry.stockAfter = newKnife.stock;
      }
    }

    entry.date = date || entry.date;
    entry.channel = channel || entry.channel;
    if (newKnife) {
      entry.knifeId = newKnife.id;
      entry.knifeName = newKnife.name;
    }
    entry.qty = newQty;
    entry.note = String(note || '').trim();

    commitChange();
    return entry;
  }

  function deleteJournalEntry(id, restoreStock) {
    const idx = state.journal.findIndex((j) => j.id === id);
    if (idx === -1) throw new Error('Запись журнала не найдена.');
    const entry = state.journal[idx];
    if (restoreStock) {
      const knife = getKnifeById(entry.knifeId);
      if (knife) knife.stock += entry.qty;
    }
    state.journal.splice(idx, 1);
    commitChange();
    return true;
  }

  // --- Настройки, экспорт и импорт ---

  function updateSettings(partial) {
    if (partial.lowStockThreshold !== undefined) {
      const n = Number(partial.lowStockThreshold);
      if (!Number.isFinite(n) || n < 1) {
        throw new Error('Порог статуса «мало» должен быть числом не меньше 1.');
      }
      partial.lowStockThreshold = Math.trunc(n);
    }
    state.settings = Object.assign({}, state.settings, partial);
    commitChange();
    return state.settings;
  }

  function resetToCleanCatalog() {
    state = createInitialState();
    commitChange();
    return state;
  }

  function clearJournal() {
    state.journal = [];
    commitChange();
  }

  function exportStateJson() {
    return JSON.stringify(state, null, 2);
  }

  function importStateJson(jsonString) {
    let parsed;
    try {
      parsed = JSON.parse(jsonString);
    } catch (e) {
      throw new Error('Некорректный формат JSON-файла: ' + e.message);
    }
    if (!parsed || !Array.isArray(parsed.knives)) {
      throw new Error('Файл не является резервной копией учёта ножей (отсутствует раздел knives).');
    }
    state = normalizeState(parsed);
    commitChange();
    return state;
  }

  function escapeCsvCell(val) {
    const s = String(val == null ? '' : val);
    if (/[";,\n\r]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function exportStockCsv() {
    const threshold = state.settings.lowStockThreshold;
    const rows = [['Категория', 'Модель', 'Остаток', 'Статус']];
    state.knives.forEach((k) => {
      const st = App.Config.getStockStatus(k.stock, threshold);
      rows.push([k.category, k.name, k.stock, st.label]);
    });
    return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  }

  function exportJournalCsv() {
    const rows = [['Дата', 'Компания', 'Модель', 'Количество', 'Остаток после', 'Примечание']];
    state.journal.forEach((j) => {
      rows.push([j.date, j.channel, j.knifeName, j.qty, j.stockAfter, j.note || '']);
    });
    return '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  }

  App.State = {
    getState,
    getDbConfig,
    saveDbConfig,
    replaceStateFromRemote,
    subscribe,
    getKnifeById,
    getCategories,
    addKnife,
    updateKnife,
    adjustKnifeStock,
    setKnifeStock,
    deleteKnife,
    getPendingQtyFor,
    getTotalPendingQtyForKnife,
    setPendingShipmentQty,
    adjustPendingForKnife,
    addPendingShipment,
    updatePendingQty,
    removePendingShipment,
    commitPendingDay,
    addJournalEntry,
    updateJournalEntry,
    deleteJournalEntry,
    updateSettings,
    resetToCleanCatalog,
    clearJournal,
    exportStateJson,
    importStateJson,
    exportStockCsv,
    exportJournalCsv,
  };
})(window);
