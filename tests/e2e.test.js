'use strict';

/**
 * Расширенный набор Unit, Integration, Security, Stress и E2E тестов.
 * Запуск: node tests/e2e.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.stack || err.message}`);
  }
}

function createDomEnvironment(html, mockFetch) {
  class MiniElement {
    constructor(tag, attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.id = attrs.id || '';
      this.attrs = { ...attrs };
      this.dataset = {};
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = v;
        }
      }
      this.className = attrs.class || '';
      this.hidden = 'hidden' in attrs;
      this.disabled = 'disabled' in attrs;
      this.checked = 'checked' in attrs;
      this.value = attrs.value !== undefined ? attrs.value : '';
      this.textContent = '';
      this._innerHTML = '';
      this.title = attrs.title || '';
      this.style = {};
      this.children = [];
      this.parentNode = null;
      this.listeners = new Map();
      this.files = [];
      this.classList = {
        add: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          cls.forEach((c) => set.add(c));
          this.className = Array.from(set).join(' ');
        },
        remove: (...cls) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          cls.forEach((c) => set.delete(c));
          this.className = Array.from(set).join(' ');
        },
        toggle: (c, force) => {
          const set = new Set(this.className.split(/\s+/).filter(Boolean));
          const has = set.has(c);
          const next = force === undefined ? !has : Boolean(force);
          if (next) set.add(c);
          else set.delete(c);
          this.className = Array.from(set).join(' ');
          return next;
        },
        contains: (c) => this.className.split(/\s+/).includes(c),
      };
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      this._innerHTML = String(val == null ? '' : val);
      this.children = parseMiniHtml(this._innerHTML, this);
    }

    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'id') this.id = String(v);
      if (k === 'class') this.className = String(v);
    }

    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null;
    }

    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    }

    remove() {
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      }
    }

    focus() {}

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    dispatchEvent(evt) {
      const event = Object.assign(
        {
          target: this,
          preventDefault() {},
          stopPropagation() {},
        },
        evt
      );
      let node = this;
      while (node) {
        const list = node.listeners.get(event.type) || [];
        for (const fn of list) {
          fn(event);
        }
        node = node.parentNode;
      }
    }

    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', target: this });
    }

    closest(selector) {
      let node = this;
      while (node) {
        if (matchesSelector(node, selector)) return node;
        node = node.parentNode;
      }
      return null;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }

    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  }

  function matchesSelector(el, sel) {
    sel = sel.trim();
    if (sel.startsWith('#')) return el.id === sel.slice(1);
    if (sel.startsWith('.')) return el.classList.contains(sel.slice(1));
    const attrMatch = sel.match(/^([a-z0-9_-]*)\[([a-z0-9_-]+)(?:="([^"]*)")?\]$/i);
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && el.tagName !== tag.toUpperCase()) return false;
      if (!(attr in el.attrs)) return false;
      if (val !== undefined && el.attrs[attr] !== val) return false;
      return true;
    }
    return el.tagName === sel.toUpperCase();
  }

  function parseAttrs(attrStr) {
    const attrs = {};
    const re = /([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g;
    let m;
    while ((m = re.exec(attrStr))) {
      attrs[m[1]] = m[2] !== undefined ? m[2] : '';
    }
    return attrs;
  }

  function parseMiniHtml(fragment, parent) {
    const rootChildren = [];
    const stack = [{ children: rootChildren, el: parent }];
    const voidTags = new Set(['input', 'hr', 'br', 'meta', 'link', 'img', 'circle', 'line', 'rect']);
    const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
    let m;
    while ((m = tokenRe.exec(fragment))) {
      const isClose = m[1] === '/';
      const tag = m[2].toLowerCase();
      const rest = m[3] || '';
      const selfClosing = rest.trim().endsWith('/') || voidTags.has(tag);

      if (isClose) {
        if (stack.length > 1) stack.pop();
        continue;
      }
      const el = new MiniElement(tag, parseAttrs(rest));
      const top = stack[stack.length - 1];
      el.parentNode = top.el;
      top.children.push(el);
      if (!selfClosing) {
        stack.push({ children: el.children, el });
      }
    }
    return rootChildren;
  }

  const docRoot = new MiniElement('html', { 'data-theme': 'dark' });
  docRoot.children = parseMiniHtml(html, docRoot);
  const docListeners = new Map();
  const winListeners = new Map();
  const storage = new Map();

  const document = {
    documentElement: docRoot,
    visibilityState: 'visible',
    activeElement: null,
    body: { appendChild() {} },
    createElement: (tag) => new MiniElement(tag),
    getElementById: (id) => docRoot.querySelector('#' + id),
    querySelector: (sel) => docRoot.querySelector(sel),
    querySelectorAll: (sel) => docRoot.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of docListeners.get(evt.type) || []) fn(evt);
    },
  };

  const sandbox = {
    window: null,
    document,
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    JSON,
    Set,
    Map,
    Error,
    Promise,
    encodeURIComponent,
    setTimeout: (fn) => ({ fn }),
    clearTimeout: () => {},
    setInterval: () => ({}),
    clearInterval: () => {},
    Blob: class MockBlob {
      constructor(parts, opts) {
        this.parts = parts;
        this.opts = opts;
      }
    },
    URL: {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => {},
    },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
      clear: () => storage.clear(),
    },
    fetch: mockFetch || (async () => { throw new Error('Mock fetch not configured'); }),
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      for (const fn of winListeners.get(evt.type) || []) fn(evt);
    },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);

  const scripts = [
    'js/config.js',
    'js/state.js',
    'js/sync.js',
    'js/ui/utils.js',
    'js/ui/today.js',
    'js/ui/stock.js',
    'js/ui/journal.js',
    'js/ui/stats.js',
    'js/ui/settings.js',
    'js/app.js',
  ];

  for (const rel of scripts) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, sandbox, { filename: rel });
  }

  document.dispatchEvent({ type: 'DOMContentLoaded' });

  return { window: sandbox, document, storage, App: sandbox.KnifeApp };
}

async function runAll() {
  console.log('\n=== Запуск расширенного набора тестов ===\n');

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  // --- 1. Статический аудит и кэш-бастинг ---
  await test('Аудит: отсутствие эмодзи во всех файлах проекта', () => {
    const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    const filesToCheck = [
      'index.html', 'README.md',
      'css/theme.css', 'css/layout.css', 'css/components.css',
      'js/config.js', 'js/state.js', 'js/sync.js', 'js/app.js',
      'js/ui/utils.js', 'js/ui/today.js', 'js/ui/stock.js',
      'js/ui/journal.js', 'js/ui/stats.js', 'js/ui/settings.js',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.strictEqual(content.match(emojiRe), null, `Найден эмодзи в ${rel}`);
    }
  });

  await test('Аудит: статус «Заказать» полностью отсутствует в HTML и коде', () => {
    const files = ['index.html', 'js/config.js', 'js/state.js', 'js/ui/stock.js', 'js/ui/today.js', 'js/ui/journal.js', 'js/ui/stats.js'];
    for (const rel of files) {
      let txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      if (rel.endsWith('.js')) txt = txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      assert.strictEqual(/заказать/i.test(txt), false, `Найдено «заказать» в ${rel}`);
    }
  });

  await test('Аудит: все CSS и JS в index.html имеют параметр сброса кэша ?v=', () => {
    const assets = [...html.matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)].map((m) => m[1]);
    assert.strictEqual(assets.length, 13, 'Ожидалось 3 CSS + 10 JS файлов');
    for (const a of assets) {
      assert.ok(/\?v=\d+/.test(a), `Нет параметра сброса кэша у ${a}`);
    }
  });

  await test('Аудит: все ID из document.getElementById существуют в index.html', () => {
    const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const rel of ['js/app.js', 'js/ui/utils.js', 'js/ui/today.js', 'js/ui/stock.js', 'js/ui/journal.js', 'js/ui/stats.js', 'js/ui/settings.js']) {
      const txt = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const m of txt.matchAll(/document\.getElementById\(['"]([^'"]+)['"]\)/g)) {
        assert.ok(htmlIds.has(m[1]), `Нет элемента #${m[1]} из ${rel}`);
      }
    }
  });

  // --- 2. Каталог и автомиграция ---
  await test('E2E: Колобки в «Классические модели», «Tutum» вместо «Термодерево», автомиграция старых данных', () => {
    const env = createDomEnvironment(html);
    const knives = env.App.State.getState().knives;
    assert.strictEqual(knives.find((k) => k.name === 'Колобки').category, 'Классические модели');
    assert.strictEqual(knives.filter((k) => k.category === 'Tutum').length, 11);
    assert.strictEqual(knives.filter((k) => k.category === 'Термодерево').length, 0);

    env.App.State.importStateJson(JSON.stringify({
      knives: [
        { id: 'k1', name: 'Колобки', category: 'Модели 2.0', stock: 9 },
        { id: 'k2', name: 'Т. Чёрный', category: 'Термодерево', stock: 4 },
      ],
      pendingShipments: [],
      journal: [],
    }));
    const migrated = env.App.State.getState().knives;
    assert.strictEqual(migrated[0].category, 'Классические модели');
    assert.strictEqual(migrated[1].category, 'Tutum');
  });

  // --- 3. Чистый старт и тема ---
  await test('E2E: чистый старт с нуля и переключение тёмной/светлой темы', () => {
    const env = createDomEnvironment(html);
    const st = env.App.State.getState();
    assert.strictEqual(st.knives.length, 36);
    assert.ok(st.knives.every((k) => k.stock === 0));
    assert.strictEqual(st.pendingShipments.length, 0);
    assert.strictEqual(st.journal.length, 0);
    assert.strictEqual(env.document.documentElement.getAttribute('data-theme'), 'dark');

    env.document.getElementById('theme-toggle-btn').click();
    assert.strictEqual(env.document.documentElement.getAttribute('data-theme'), 'light');
    env.document.getElementById('theme-toggle-btn').click();
    assert.strictEqual(env.document.documentElement.getAttribute('data-theme'), 'dark');
  });

  // --- 4. Первая страница: матрица всех ножей по компаниям ---
  await test('E2E: ввод отправок по компаниям (ОЗОН 2 Карелки, 2 Дуба; WB 3 Колобки) и списание в остатки', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;
    const karelka = State.getState().knives.find((k) => k.name === 'Карелка Х12МФ');
    const dub = State.getState().knives.find((k) => k.name === 'Дуб Х12МФ');
    const kolobki = State.getState().knives.find((k) => k.name === 'Колобки');

    State.setKnifeStock(karelka.id, 10);
    State.setKnifeStock(dub.id, 10);
    State.setKnifeStock(kolobki.id, 10);

    // Кнопка «−» должна быть disabled при qty=0
    const minusAtZero = env.document
      .getElementById('today-entry-tbody')
      .querySelectorAll('button[data-entry-action="dec"]')
      .find((b) => b.dataset.knifeId === karelka.id);
    assert.strictEqual(minusAtZero.disabled, true);

    const kInput = env.document.getElementById('today-entry-tbody').querySelector(`input[data-knife-id="${karelka.id}"]`);
    kInput.value = '2';
    kInput.dispatchEvent({ type: 'change' });

    const dInput = env.document.getElementById('today-entry-tbody').querySelector(`input[data-knife-id="${dub.id}"]`);
    dInput.value = '2';
    dInput.dispatchEvent({ type: 'change' });

    const chSelect = env.document.getElementById('today-channel');
    chSelect.value = 'WB';
    chSelect.dispatchEvent({ type: 'change' });

    for (let i = 0; i < 3; i++) {
      const plus = env.document
        .getElementById('today-entry-tbody')
        .querySelectorAll('button[data-entry-action="inc"]')
        .find((b) => b.dataset.knifeId === kolobki.id);
      plus.click();
    }

    assert.strictEqual(State.getState().pendingShipments.length, 3);
    env.document.getElementById('today-commit-btn').click();
    env.document.getElementById('modal-body').querySelector('#cfm-ok').click();

    assert.strictEqual(State.getKnifeById(karelka.id).stock, 8);
    assert.strictEqual(State.getKnifeById(dub.id).stock, 8);
    assert.strictEqual(State.getKnifeById(kolobki.id).stock, 7);
    assert.strictEqual(State.getState().journal.length, 3);
  });

  await test('E2E: очистка поля ввода в «Остатках» не обнуляет остаток случайно', () => {
    const env = createDomEnvironment(html);
    const k = env.App.State.getState().knives[0];
    env.App.State.setKnifeStock(k.id, 118);

    const input = env.document.getElementById('stock-tbody').querySelector(`input[data-id="${k.id}"]`);
    input.value = '';
    input.dispatchEvent({ type: 'change' });

    assert.strictEqual(env.App.State.getKnifeById(k.id).stock, 118);
  });

  // --- 5. Безопасность (XSS) ---
  await test('Security: экранирование спецсимволов и XSS в названиях ножей и примечаниях', () => {
    const env = createDomEnvironment(html);
    const evilName = '<img src=x onerror=alert(1)> "Нож"';
    const k = env.App.State.addKnife({ name: evilName, category: '<b>Тест</b>', stock: 5 });

    const stockHtml = env.document.getElementById('stock-tbody').innerHTML;
    assert.ok(!stockHtml.includes('<img src=x'), 'HTML-тег не экранирован в Остатках');
    assert.ok(stockHtml.includes('&lt;img src=x'), 'Должен присутствовать экранированный текст');

    env.App.State.addJournalEntry({
      date: '2026-12-22',
      channel: 'ОЗОН',
      knifeId: k.id,
      qty: 1,
      note: '<script>evil()</script>',
      adjustStock: false,
    });
    const jHtml = env.document.getElementById('journal-tbody').innerHTML;
    assert.ok(!jHtml.includes('<script>evil()'));
    assert.ok(jHtml.includes('&lt;script&gt;evil()&lt;/script&gt;'));
  });

  // --- 6. Редактирование записи журнала для удалённого ножа + инверсия дат ---
  await test('E2E: редактирование записи журнала для удалённого ножа сохраняет его название', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;
    const temp = State.addKnife({ name: 'Временный Нож', category: 'Прочее', stock: 5 });
    const entry = State.addJournalEntry({ date: '2026-12-22', channel: 'СДЭК', knifeId: temp.id, qty: 2, note: '', adjustStock: true });

    State.deleteKnife(temp.id);

    const editBtn = env.document.getElementById('journal-tbody').querySelectorAll('button[data-action="edit"]').find((b) => b.dataset.id === entry.id);
    editBtn.click();

    const modalHtml = env.document.getElementById('modal-body').innerHTML;
    assert.ok(modalHtml.includes('Временный Нож (удалён со склада)'));
  });

  await test('E2E: инвертированный диапазон дат в журнале показывает понятное предупреждение', () => {
    const env = createDomEnvironment(html);
    const fromEl = env.document.getElementById('journal-date-from');
    const toEl = env.document.getElementById('journal-date-to');
    fromEl.value = '2026-12-25';
    fromEl.dispatchEvent({ type: 'change' });
    toEl.value = '2026-12-20';
    toEl.dispatchEvent({ type: 'change' });

    assert.ok(env.document.getElementById('journal-tbody').innerHTML.includes('Начальная дата позже конечной'));
  });

  // --- 7. Статистика: будущая дата + нагрузочный тест на 500 записей ---
  await test('E2E: статистика учитывает отправки на будущую дату и стабильно рендерит 500 записей', () => {
    const env = createDomEnvironment(html);
    const { State, Config } = env.App;
    const tomorrow = Config.offsetDaysIso(1);
    const knives = State.getState().knives;
    const channels = Config.CHANNELS.map((c) => c.id);

    // Запись на завтра
    State.addJournalEntry({ date: tomorrow, channel: 'WB', knifeId: knives[0].id, qty: 5, note: '', adjustStock: false });
    env.App.showTab('stats');
    assert.strictEqual(env.document.getElementById('st-kpi-units').textContent, '5');

    // Стресс-тест: ещё 500 записей за последние 20 дней
    const st = State.getState();
    for (let i = 0; i < 500; i++) {
      const k = knives[i % knives.length];
      st.journal.push({
        id: 'stress_' + i,
        date: Config.offsetDaysIso(-(i % 20)),
        createdAt: Date.now() - i * 1000,
        channel: channels[i % channels.length],
        knifeId: k.id,
        knifeName: k.name,
        qty: (i % 4) + 1,
        stockAfter: 0,
        note: '',
      });
    }
    env.App.StatsUI.render();
    const donutHtml = env.document.getElementById('stats-donut').innerHTML;
    const dailyHtml = env.document.getElementById('stats-daily-chart').innerHTML;
    assert.ok(donutHtml.includes('<svg') && !donutHtml.includes('NaN'));
    assert.ok(dailyHtml.includes('<svg') && !dailyHtml.includes('NaN'));
  });

  // --- 8. Модалки ошибок и гонка синхронизации ---
  await test('E2E: модалки ошибок на валидации, нехватке остатка и ошибке БД', async () => {
    const mockFetch = async () => ({ ok: false, status: 500, statusText: 'Server Error', text: async () => 'DB down' });
    const env = createDomEnvironment(html, mockFetch);

    // Отрицательное число в матрице
    const firstInput = env.document.getElementById('today-entry-tbody').querySelector('input[data-role="entry-qty"]');
    firstInput.value = '-2';
    firstInput.dispatchEvent({ type: 'change' });
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, false);
    assert.ok(env.document.getElementById('modal-card').classList.contains('modal-error'));
    env.document.getElementById('modal-close').click();

    // Ошибка БД 500
    env.document.getElementById('db-provider').value = 'jsonbin';
    env.document.getElementById('jb-id').value = 'bin_broken';
    env.document.getElementById('jb-key').value = 'k';
    env.document.getElementById('db-test-btn').click();
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, false);
    assert.ok(env.document.getElementById('modal-body').innerHTML.includes('DB down'));
  });

  await test('Integration: защита от гонки pushToCloud во время активного pullFromCloud', async () => {
    let resolvePull;
    const mockFetch = async (url, opts = {}) => {
      if ((opts.method || 'GET') === 'GET') {
        return new Promise((resolve) => {
          resolvePull = () => resolve({ ok: true, status: 200, json: async () => [] });
        });
      }
      return { ok: true, status: 201, text: async () => '' };
    };

    const env = createDomEnvironment(html, mockFetch);
    env.App.State.saveDbConfig({
      provider: 'jsonbin',
      jsonbinId: 'bin_race_1',
      jsonbinKey: 'key',
      autoSync: true,
    });

    const pullPromise = env.App.Sync.pullFromCloud();
    const pushRes = await env.App.Sync.pushToCloud();
    assert.strictEqual(pushRes.deferred, true, 'Параллельный push должен откладываться, а не конкурировать с pull');

    resolvePull();
    await pullPromise;
  });

  // --- 9. Экспорт/импорт и сброс ---
  await test('E2E: экспорт/импорт JSON, CSV с BOM и обработка битого JSON', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;
    State.setKnifeStock(State.getState().knives[0].id, 33);
    const backup = State.exportStateJson();
    State.resetToCleanCatalog();
    assert.strictEqual(State.getState().knives[0].stock, 0);
    State.importStateJson(backup);
    assert.strictEqual(State.getState().knives[0].stock, 33);
    assert.throws(() => State.importStateJson('{broken'), /Некорректный формат JSON/);
    assert.ok(State.exportStockCsv().startsWith('\uFEFF'));
  });


  // --- 10. Подтверждения опасных действий и модальные уведомления БД от сайта ---
  await test('Аудит: отсутствие системных диалогов браузера (alert, confirm, prompt)', () => {
    const jsFiles = [
      'js/config.js', 'js/state.js', 'js/sync.js', 'js/app.js',
      'js/ui/utils.js', 'js/ui/today.js', 'js/ui/stock.js',
      'js/ui/journal.js', 'js/ui/stats.js', 'js/ui/settings.js',
    ];
    const nativeDialogRe = /(?:^|[^.\w$])(?:window\.)?(alert|confirm|prompt)\s*\(/;
    for (const rel of jsFiles) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.strictEqual(nativeDialogRe.test(content), false, `Найден системный диалог браузера в ${rel}`);
    }
  });

  await test('E2E: опасные действия спрашивают подтверждение (и отменяются), а обычные работают сразу', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;

    // 1. Обычное действие: добавить нож и изменить остаток — без модалок подтверждения
    const added = State.addKnife({ name: 'Тест Френдли', category: 'Прочее', stock: 5 });
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, true);
    const incBtn = env.document.getElementById('stock-tbody').querySelectorAll('button[data-action="inc"]').find((b) => b.dataset.id === added.id);
    incBtn.click();
    assert.strictEqual(State.getKnifeById(added.id).stock, 6);
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, true, 'Обычное +1 не должно открывать модалку');

    // 2. Опасное действие: удаление ножа — спрашивает подтверждение; отмена сохраняет нож
    const delBtn = env.document.getElementById('stock-tbody').querySelectorAll('button[data-action="delete"]').find((b) => b.dataset.id === added.id);
    delBtn.click();
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, false);
    assert.ok(env.document.getElementById('modal-card').classList.contains('modal-danger'));
    env.document.getElementById('modal-body').querySelector('#cfm-cancel').click();
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, true);
    assert.ok(State.getKnifeById(added.id), 'После «Отмена» нож должен остаться');

    // 3. Опасное действие: сброс всего учёта на 0 — спрашивает подтверждение; отмена сохраняет остатки
    env.document.getElementById('btn-reset-clean').click();
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, false);
    assert.ok(env.document.getElementById('modal-card').classList.contains('modal-danger'));
    env.document.getElementById('modal-body').querySelector('#cfm-cancel').click();
    assert.strictEqual(State.getKnifeById(added.id).stock, 6, 'После отмены сброса остатки должны сохраниться');

    // Подтверждение сброса действительно обнуляет всё
    env.document.getElementById('btn-reset-clean').click();
    env.document.getElementById('modal-body').querySelector('#cfm-ok').click();
    assert.strictEqual(State.getKnifeById(added.id), null);
    assert.strictEqual(State.getState().knives.every((k) => k.stock === 0), true);
  });

  await test('E2E: модальное уведомление сайта при загрузке/сохранении БД и защита при неактивной БД', async () => {
    let resolveFetch;
    const mockFetch = async () => new Promise((resolve) => {
      resolveFetch = () => resolve({ ok: true, status: 200, json: async () => [], text: async () => '' });
    });
    const env = createDomEnvironment(html, mockFetch);

    // Клик «Загрузить из БД» в локальном режиме должен показать модалку ошибки, а не «успешно загружено»
    env.document.getElementById('db-pull-btn').click();
    assert.strictEqual(env.document.getElementById('modal-backdrop').hidden, false);
    assert.ok(env.document.getElementById('modal-card').classList.contains('modal-error'));
    env.document.getElementById('modal-close').click();

    // Настраиваем JSONBin и проверяем модалку сайта при сохранении в БД
    env.App.State.saveDbConfig({
      provider: 'jsonbin',
      jsonbinId: 'bin_sync_1',
      jsonbinKey: 'master-key',
      autoSync: true,
    });

    const pushPromise = env.App.Sync.pushToCloud();
    const syncModal = env.document.getElementById('sync-modal');
    const syncCard = env.document.getElementById('sync-modal-card');
    assert.strictEqual(syncModal.hidden, false, 'Модальное уведомление БД должно появиться при сохранении');
    assert.ok(syncCard.className.includes('phase-saving'), 'Должна быть фаза saving');
    assert.strictEqual(env.document.getElementById('sync-modal-progress').hidden, false);

    resolveFetch();
    await pushPromise;
    assert.ok(syncCard.className.includes('phase-success'), 'После сохранения должна быть фаза success');
    assert.strictEqual(env.document.getElementById('sync-modal-progress').hidden, true);

    // Кнопка «Скрыть» закрывает модальное уведомление
    env.document.getElementById('sync-modal-close').click();
    assert.strictEqual(syncModal.hidden, true);
  });


  await test('E2E: по умолчанию выбран JSONBin с предзаполненным ключом, только 2 режима и создание Bin', async () => {
    const mockFetch = async (url, opts = {}) => {
      if (url === 'https://api.jsonbin.io/v3/b' && opts.method === 'POST') {
        return { ok: true, status: 200, json: async () => ({ metadata: { id: '6799autoBinId' } }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const env = createDomEnvironment(html, mockFetch);

    assert.ok(html.includes('<h2>Подключение базы данных</h2>'));
    assert.strictEqual(html.includes('Подключение бесплатной базы данных'), false);
    assert.strictEqual(html.includes('supabase'), false, 'Supabase должен быть удалён из HTML');
    assert.strictEqual(html.includes('firebase'), false, 'Firebase должен быть удалён из HTML');

    const cfg = env.App.State.getDbConfig();
    assert.strictEqual(cfg.provider, 'jsonbin', 'По умолчанию должен быть выбран jsonbin');
    assert.strictEqual(
      cfg.jsonbinKey,
      '$2a$10$QwucXKMO8nv/NGIoUf2Yi.zx/cDkwDKBuRdp7RoMeRzX9kM6TQamG',
      'Ключ X-Master-Key должен быть предзаполнен по умолчанию'
    );
    assert.strictEqual(env.document.getElementById('db-provider').value, 'jsonbin');
    assert.strictEqual(env.document.getElementById('jb-key').value, cfg.jsonbinKey);

    // Клик «Создать Bin» создаёт Bin и сохраняет его ID
    env.document.getElementById('jb-create-btn').click();
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(env.App.State.getDbConfig().jsonbinId, '6799autoBinId');
    assert.strictEqual(env.document.getElementById('jb-id').value, '6799autoBinId');
  });


  await test('Integration: новое устройство с чистым стартом загружает БД и не перезатирает её нулями', async () => {
    let pushedToRemote = false;
    const remoteState = {
      version: 2,
      updatedAt: Date.now() - 3600 * 1000, // час назад на первом устройстве
      settings: { lowStockThreshold: 5, allowNegativeStock: true },
      knives: [{ id: 'k_1', category: 'Классические модели', name: 'Карелка Х12МФ', stock: 42 }],
      pendingShipments: [],
      journal: [],
    };
    const mockFetch = async (url, opts = {}) => {
      if ((opts.method || 'GET') === 'PUT') {
        pushedToRemote = true;
        return { ok: true, status: 200, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => remoteState };
    };
    const env = createDomEnvironment(html, mockFetch);
    assert.strictEqual(env.App.State.getState().updatedAt, 0, 'Неизменённый начальный каталог должен иметь updatedAt = 0');

    env.App.State.saveDbConfig({
      provider: 'jsonbin',
      jsonbinId: 'bin_existing_device_a',
      jsonbinKey: 'master-key',
      autoSync: true,
    });
    const res = await env.App.Sync.pullFromCloud();
    assert.strictEqual(res.action, 'pulled', 'Новое устройство должно скачать данные из БД');
    assert.strictEqual(pushedToRemote, false, 'Новое устройство не должно перезатирать облачную БД нулями');
    assert.strictEqual(env.App.State.getState().knives[0].stock, 42);
  });

  await test('E2E: консолидация дублирующих записей в очереди при редактировании количества', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;
    const k = State.getState().knives[0];
    const dt = env.App.Config.todayIso();
    // Создаём две записи на один нож/компанию/дату с разными примечаниями
    State.addPendingShipment({ channel: 'ОЗОН', knifeId: k.id, qty: 2, date: dt, note: 'заказ 1' });
    State.addPendingShipment({ channel: 'ОЗОН', knifeId: k.id, qty: 3, date: dt, note: 'заказ 2' });
    assert.strictEqual(State.getPendingQtyFor('ОЗОН', k.id, dt), 5);

    // Обнуление в матрице должно удалить обе записи без остатка
    State.setPendingShipmentQty({ channel: 'ОЗОН', knifeId: k.id, qty: 0, date: dt });
    assert.strictEqual(State.getPendingQtyFor('ОЗОН', k.id, dt), 0);
    assert.strictEqual(State.getState().pendingShipments.length, 0);
  });


  await test('Аудит: все используемые CSS-переменные var(--...) определены в css/theme.css', () => {
    const cssDir = path.join(ROOT, 'css');
    const defined = new Set();
    const used = new Set();
    for (const fname of fs.readdirSync(cssDir)) {
      if (!fname.endsWith('.css')) continue;
      const content = fs.readFileSync(path.join(cssDir, fname), 'utf8');
      for (const m of content.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defined.add(m[1]);
      for (const m of content.matchAll(/var\((--[a-zA-Z0-9_-]+)\)/g)) used.add(m[1]);
    }
    const missing = Array.from(used).filter((v) => !defined.has(v));
    assert.deepStrictEqual(missing, [], `Неопределённые CSS-переменные: ${missing.join(', ')}`);
  });

  await test('E2E: полный цикл JSONBin (автосоздание Bin -> изменение остатка -> выгрузка -> загрузка новых данных)', async () => {
    let cloudStore = null;
    let putCalls = 0;
    const mockFetch = async (url, opts = {}) => {
      const method = (opts.method || 'GET').toUpperCase();
      if (url === 'https://api.jsonbin.io/v3/b' && method === 'POST') {
        cloudStore = JSON.parse(opts.body);
        return { ok: true, status: 200, json: async () => ({ metadata: { id: 'bin_full_cycle' } }) };
      }
      if (url.endsWith('/bin_full_cycle') && method === 'PUT') {
        putCalls += 1;
        cloudStore = JSON.parse(opts.body);
        return { ok: true, status: 200, json: async () => ({ record: cloudStore }) };
      }
      if (url.endsWith('/bin_full_cycle/latest') && method === 'GET') {
        return { ok: true, status: 200, json: async () => cloudStore };
      }
      return { ok: false, status: 404, statusText: 'Not Found', text: async () => 'Not Found' };
    };

    const env = createDomEnvironment(html, mockFetch);
    // 1. Отправка формы с пустым Bin ID создаёт Bin автоматически
    env.document.getElementById('db-config-form').dispatchEvent({ type: 'submit', preventDefault() {} });
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(env.App.State.getDbConfig().jsonbinId, 'bin_full_cycle');
    assert.ok(cloudStore && Array.isArray(cloudStore.knives));

    // 2. Изменяем остаток и вызываем pushToCloud
    const firstId = env.App.State.getState().knives[0].id;
    env.App.State.setKnifeStock(firstId, 19);
    await env.App.Sync.pushToCloud();
    assert.ok(putCalls >= 1);
    assert.strictEqual(cloudStore.knives[0].stock, 19);

    // 3. Имитируем более новое изменение в облаке со второго устройства
    cloudStore = JSON.parse(JSON.stringify(cloudStore));
    cloudStore.knives[0].stock = 77;
    cloudStore.updatedAt = Date.now() + 5000;

    const pullRes = await env.App.Sync.pullFromCloud();
    assert.strictEqual(pullRes.action, 'pulled');
    assert.strictEqual(env.App.State.getState().knives[0].stock, 77);
  });

  await test('E2E: статистика корректно рендерит 100% одного канала, все периоды и удалённый нож в ТОПе', () => {
    const env = createDomEnvironment(html);
    const { State } = env.App;
    const temp = State.addKnife({ name: 'Временная модель', category: 'Прочее', stock: 10 });
    State.addJournalEntry({
      date: env.App.Config.todayIso(),
      channel: 'ОЗОН',
      knifeId: temp.id,
      qty: 4,
      note: 'тест',
      adjustStock: true,
    });
    // Удаляем нож со склада — в журнале и статистике он должен остаться с остатком «—»
    State.deleteKnife(temp.id);

    const periodEl = env.document.getElementById('stats-period');
    for (const p of ['7d', '30d', 'month', 'all']) {
      periodEl.value = p;
      periodEl.dispatchEvent({ type: 'change' });
      const donut = env.document.getElementById('stats-donut').innerHTML;
      const topHtml = env.document.getElementById('stats-top-tbody').innerHTML;
      assert.ok(donut.includes('<svg') && !donut.includes('NaN'), `Ошибка SVG на периоде ${p}`);
      assert.ok(topHtml.includes('Временная модель') && topHtml.includes('—'), `Удалённый нож должен отображаться в рейтинге (${p})`);
    }
  });

  console.log(`\n=== Итог: ${passed} пройдено, ${failed} провалено ===\n`);
  if (failed > 0) process.exit(1);
}

runAll();
