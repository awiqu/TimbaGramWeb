import { STOCK_GIFTS } from './migration.js';
import { GIFT_DEFAULT_TRAIT_WEIGHTS, type GiftReleaseTerms, type GiftTraitKind } from '@timba/shared';

type Names = readonly [string, string, string, string];
type Order = readonly [number, number, number, number];

const designs = [
  {
    id: 'timba-crest', title: 'Золотой логотип',
    model: ['Золото', 'Серебро', 'Аметист', 'Медь'], byRarity: [3, 1, 0, 2],
    background: ['Черничные сумерки', 'Полярная бирюза', 'Лавандовое небо', 'Гранатовый вечер'],
    pattern: ['Облачка ТГ', 'Всходы', 'Грани', 'Вспышки'],
  },
  {
    id: 'timba-cup', title: 'Кубок ТГ',
    model: ['Золото', 'Серебро', 'Медь', 'Графит'], byRarity: [2, 1, 0, 3],
    background: ['Вечерний стадион', 'Ледовая арена', 'Коралловые трибуны', 'Ультрамарин'],
    pattern: ['Лавровые венки', 'Шевроны', 'Щиты', 'Подиум'],
  },
  {
    id: 'timba-coin', title: 'ТимбаКоин',
    model: ['Золото', 'Серебро', 'Медь', 'Аметист'], byRarity: [2, 1, 0, 3],
    background: ['Малахит', 'Волна', 'Пыльная роза', 'Аметист'],
    pattern: ['Печати', 'Насечки', 'Звенья', 'Слитки'],
  },
  {
    id: 'timba-cap', title: 'Кепка ТГ',
    model: ['Синяя', 'Белая', 'Бордовая', 'Зелёная'], byRarity: [0, 3, 2, 1],
    background: ['Яблоневый сад', 'Голубой лён', 'Персиковый закат', 'Зелёный чай'],
    pattern: ['Стежки', 'Вывески', 'Зигзаги', 'Еловые ветви'],
  },
  {
    id: 'timba-crystal', title: 'Кристалл',
    model: ['Аквамарин', 'Янтарь', 'Аметист', 'Изумруд'], byRarity: [2, 1, 0, 3],
    background: ['Зимний рассвет', 'Терракота', 'Лунный туман', 'Хвойный склон'],
    pattern: ['Снежинки', 'Осколки', 'Гало', 'Горные вершины'],
  },
  {
    id: 'timba-medal', title: 'Медаль ТГ',
    model: ['Золото', 'Серебро', 'Медь', 'Аметист'], byRarity: [2, 1, 0, 3],
    background: ['Синий бархат', 'Стальной туман', 'Бордовый зал', 'Зелёная аврора'],
    pattern: ['Звёзды эстафеты', 'Ленты', 'Дубовые ветви', 'Розетки'],
  },
] satisfies Array<Record<GiftTraitKind, Names> & { id: string; title: string; byRarity: Order }>;

function traits(id: string, kind: GiftTraitKind, names: Names, order: Order = [0, 1, 2, 3]) {
  return order.map((index, rank) => {
    const key = `${kind}-${index + 1}`;
    return { key, name: names[index]!, weight: GIFT_DEFAULT_TRAIT_WEIGHTS[rank]!, image: `/gifts/${id}-${key}.webp` };
  });
}

export const timbaDrafts = designs.map(({ id, title, model, background, pattern, byRarity }) => {
  const models = traits(id, 'model', model, byRarity);
  const terms = {
    title, image: `/gifts/${id}-model-1.webp`, price: 100, supply: 100, upgradePrice: 101, buyerLimit: null,
    traits: {
      model: models,
      background: traits(id, 'background', background),
      pattern: traits(id, 'pattern', pattern),
    },
  } satisfies GiftReleaseTerms;
  return { id, terms };
});

export const timbaDraftsMigration = timbaDrafts.map(({ id, terms }) => {
  const json = JSON.stringify(terms).replaceAll("'", "''");
  return `INSERT INTO gift_releases (id, active_version) VALUES ('${id}', 1) ON CONFLICT(id) DO NOTHING;
          INSERT INTO gift_release_versions (release_id, version, terms) SELECT '${id}', 1, '${json}' WHERE changes() = 1;`;
}).join('\n');

const oldStock = STOCK_GIFTS.map(({ key }) => `'${key}'`).join(', ');
export const retireStockGiftDrafts = `
  CREATE TEMP TABLE retired_gift_drafts AS
    SELECT id FROM gift_releases r WHERE r.id IN (${oldStock}) AND r.status = 'draft' AND r.sold = 0
      AND NOT EXISTS (SELECT 1 FROM gift_instances WHERE release_id = r.id)
      AND NOT EXISTS (SELECT 1 FROM gift_bot_orders WHERE release_id = r.id);
  DELETE FROM gift_bot_drafts WHERE release_id IN (SELECT id FROM retired_gift_drafts);
  DELETE FROM gift_release_versions WHERE release_id IN (SELECT id FROM retired_gift_drafts);
  DELETE FROM gift_releases WHERE id IN (SELECT id FROM retired_gift_drafts);
  DROP TABLE retired_gift_drafts;
`;
