(function (global) {
  'use strict';

  const App = (global.KnifeApp = global.KnifeApp || {});

  const STORAGE_KEYS = {
    STATE: 'knife_inventory_v2_state',
    DB_CONFIG: 'knife_inventory_v2_db_config',
    THEME: 'knife_inventory_v2_theme',
  };

  const DEFAULT_JSONBIN_KEY =
    '$2a$10$QwucXKMO8nv/NGIoUf2Yi.zx/cDkwDKBuRdp7RoMeRzX9kM6TQamG';

  const CHANNELS = [
    { id: 'ОЗОН', label: 'ОЗОН', cssClass: 'c-ozon', color: '#4f9cf9' },
    { id: 'WB', label: 'WB', cssClass: 'c-wb', color: '#e456a5' },
    { id: 'Почта России', label: 'Почта России', cssClass: 'c-post', color: '#3fb977' },
    { id: 'СДЭК', label: 'СДЭК', cssClass: 'c-cdek', color: '#22c5b8' },
    { id: 'Яндекс.Маркет', label: 'Яндекс.Маркет', cssClass: 'c-ya', color: '#f59e42' },
    { id: 'Авито', label: 'Авито', cssClass: 'c-avito', color: '#8b94fa' },
  ];

  const CHANNEL_MAP = CHANNELS.reduce((acc, ch) => {
    acc[ch.id] = ch;
    return acc;
  }, {});

  const DEFAULT_CATEGORIES = [
    'Классические модели',
    'Модели 2.0',
    'Стабилизированная рукоять Х12МФ',
    'Tutum',
    'Прочее',
  ];

  /**
   * Начальный каталог ножей — все остатки строго по 0 единиц.
   */
  function buildInitialKnives() {
    const raw = [
      // Классические модели
      ['Классические модели', 'Карелка Х12МФ'],
      ['Классические модели', 'Карелка 95х18'],
      ['Классические модели', 'Дуб Х12МФ'],
      ['Классические модели', 'Дуб 95х18'],
      ['Классические модели', 'Ясень D2'],
      ['Классические модели', 'Х12МФ Цельник'],
      ['Классические модели', '95х18 Цельник'],
      ['Классические модели', 'Колобки'],

      // Модели 2.0
      ['Модели 2.0', '2.0 Карелка Х12МФ'],
      ['Модели 2.0', '2.0 Карелка 95х18'],
      ['Модели 2.0', '2.0 Дуб Х12МФ'],
      ['Модели 2.0', '2.0 Дуб 95х18'],

      // Стабилизированная рукоять Х12МФ
      ['Стабилизированная рукоять Х12МФ', 'Зелёная стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', 'Синяя стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', 'Красная стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', 'Фиолетовая стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', 'Коричневая стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', 'Бесцветная стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Зелёная стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Синяя стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Красная стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Фиолетовая стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Коричневая стаб Х12МФ'],
      ['Стабилизированная рукоять Х12МФ', '2.0 Бесцветная стаб Х12МФ'],

      // Tutum
      ['Tutum', 'Т. Чёрный'],
      ['Tutum', 'Т. Коричневый'],
      ['Tutum', 'Т. Жёлтый'],
      ['Tutum', 'Т. Розовый'],
      ['Tutum', 'Т. Горчичный'],
      ['Tutum', 'Т. Бордо'],
      ['Tutum', 'Т. Красный'],
      ['Tutum', 'Т. Белый'],
      ['Tutum', 'Т. Бирюзовый'],
      ['Tutum', 'Т. Синий'],
      ['Tutum', 'Т. Зелёный'],

      // Прочее
      ['Прочее', 'Орех'],
    ];

    return raw.map((item, idx) => ({
      id: 'k_' + (idx + 1),
      category: item[0],
      name: item[1],
      stock: 0,
    }));
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function offsetDaysIso(offsetDays) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Чистый старт с нуля: каталог ножей по 0 шт., пустые доставки и пустой журнал.
   */
  function createInitialState() {
    return {
      version: 2,
      updatedAt: 0,
      settings: {
        lowStockThreshold: 5,
        allowNegativeStock: true,
      },
      knives: buildInitialKnives(),
      pendingShipments: [],
      journal: [],
    };
  }

  function createDefaultDbConfig() {
    return {
      provider: 'jsonbin', // 'jsonbin' | 'local'
      autoSync: true,
      pollIntervalSec: 30,
      jsonbinId: '',
      jsonbinKey: DEFAULT_JSONBIN_KEY,
    };
  }

  /**
   * Доступные статусы остатков: «в наличии», «мало», «нет».
   */
  function getStockStatus(stock, lowThreshold) {
    const qty = Number(stock) || 0;
    const limit = Math.max(1, Number(lowThreshold) || 5);
    if (qty <= 0) {
      return { key: 'zero', label: 'нет', cssClass: 'st-zero' };
    }
    if (qty <= limit) {
      return { key: 'low', label: 'мало', cssClass: 'st-low' };
    }
    return { key: 'ok', label: 'в наличии', cssClass: 'st-ok' };
  }

  App.Config = {
    STORAGE_KEYS,
    DEFAULT_JSONBIN_KEY,
    CHANNELS,
    CHANNEL_MAP,
    DEFAULT_CATEGORIES,
    todayIso,
    offsetDaysIso,
    createInitialState,
    createDefaultDbConfig,
    getStockStatus,
  };
})(window);
