import type { GiftReleaseTerms, GiftTrait } from '@timba/shared';

export const STOCK_GIFTS = [
  { key: 'lantern', title: 'Тёплый огонёк', price: 10, supply: null, upgrade: null },
  { key: 'jam', title: 'Северная ягода', price: 25, supply: null, upgrade: null },
  { key: 'thermos', title: 'Какао в пути', price: 50, supply: null, upgrade: null },
  { key: 'fox', title: 'Лисий сон', price: 80, supply: 100, upgrade: 25 },
  { key: 'compass', title: 'Полярный компас', price: 150, supply: 50, upgrade: 50 },
  { key: 'observatory', title: 'Обсерватория', price: 300, supply: 20, upgrade: 100 },
] as const;

const modelNames = [
  ['Медный лис', 'Лунный лис', 'Лиловый лис'],
  ['Северный ветер', 'Янтарная стрелка', 'Полярная ночь'],
  ['Звездочёт', 'Медный купол', 'Лунный купол'],
];
const backgroundNames = [
  ['Хвоя', 'Мох', 'Сумерки'],
  ['Ледник', 'Рассвет', 'Сияние'],
  ['Синяя ночь', 'Туманность', 'Затмение'],
];
const patternNames = [
  ['Листопад', 'Еловые ветви', 'Лисьи следы'],
  ['Снежные звёзды', 'Течения', 'Кристаллы'],
  ['Орбиты', 'Созвездия', 'Падающие звёзды'],
];

function traits(release: string, kind: string, names: string[]): GiftTrait[] {
  return names.map((name, i) => ({
    name, key: `${kind}-${i + 1}`, weight: [70, 25, 5][i]!,
    image: `/gifts/${release}-${kind}-${i + 1}.webp`,
  }));
}

const sqlString = (value: string) => "'" + value.replaceAll("'", "''") + "'";

export const stockGiftSeed = STOCK_GIFTS.map((item, i) => {
  const terms: GiftReleaseTerms = {
    title: item.title, image: `/gifts/${item.key}.webp`, price: item.price, supply: item.supply,
    upgradePrice: item.upgrade, buyerLimit: null,
    traits: i < 3 ? null : {
      model: traits(item.key, 'model', modelNames[i - 3]!),
      background: traits(item.key, 'background', backgroundNames[i - 3]!),
      pattern: traits(item.key, 'pattern', patternNames[i - 3]!),
    },
  };
  return `INSERT INTO gift_releases (id, active_version) VALUES ('${item.key}', 1);
          INSERT INTO gift_release_versions (release_id, version, terms) VALUES ('${item.key}', 1, ${sqlString(JSON.stringify(terms))});`;
}).join('\n');

export const giftsMigration = `
  CREATE TABLE gift_releases (
    id TEXT PRIMARY KEY, active_version INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published', 'paused')),
    published_at INTEGER,
    sold INTEGER NOT NULL DEFAULT 0 CHECK(sold >= 0),
    numbered INTEGER NOT NULL DEFAULT 0 CHECK(numbered BETWEEN 0 AND sold)
  );
  CREATE TABLE gift_release_versions (
    release_id TEXT NOT NULL REFERENCES gift_releases(id), version INTEGER NOT NULL, terms TEXT NOT NULL,
    PRIMARY KEY (release_id, version)
  );
  CREATE TABLE gift_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    chat_id INTEGER UNIQUE REFERENCES chats(id) ON DELETE CASCADE,
    preferences TEXT NOT NULL,
    CHECK((user_id IS NULL) != (chat_id IS NULL))
  );
  CREATE TABLE gift_instances (
    id TEXT PRIMARY KEY, release_id TEXT NOT NULL, version INTEGER NOT NULL,
    buyer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    profile_id INTEGER REFERENCES gift_profiles(id) ON DELETE SET NULL,
    bought_at INTEGER NOT NULL, prepaid INTEGER NOT NULL, anonymous INTEGER NOT NULL,
    greeting TEXT NOT NULL DEFAULT '',
    number INTEGER, traits TEXT, destroyed_at INTEGER,
    visible INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0,
    listing_revision INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(release_id, version) REFERENCES gift_release_versions(release_id, version),
    UNIQUE(release_id, number),
    CHECK((number IS NULL) = (traits IS NULL))
  );
  CREATE INDEX gift_inventory ON gift_instances(profile_id, destroyed_at, pinned DESC, bought_at DESC, id);
  CREATE INDEX gift_buyer_limit ON gift_instances(release_id, buyer_id);
  CREATE TABLE gift_collections (
    id TEXT PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES gift_profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE, UNIQUE(profile_id, name)
  );
  CREATE TABLE gift_collection_items (
    collection_id TEXT NOT NULL REFERENCES gift_collections(id) ON DELETE CASCADE,
    gift_id TEXT NOT NULL REFERENCES gift_instances(id) ON DELETE CASCADE,
    PRIMARY KEY(collection_id, gift_id)
  );
  CREATE INDEX gift_collection_membership ON gift_collection_items(gift_id, collection_id);
  CREATE TABLE gift_listings (
    id TEXT PRIMARY KEY, gift_id TEXT NOT NULL UNIQUE REFERENCES gift_instances(id) ON DELETE CASCADE,
    seller_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 1000000000),
    revision INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX gift_market_new ON gift_listings(updated_at DESC, id);
  CREATE INDEX gift_market_price ON gift_listings(price, id);
  CREATE TABLE gift_operations (
    actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT NOT NULL, fingerprint TEXT NOT NULL, receipt TEXT NOT NULL,
    PRIMARY KEY(actor_id, request_id)
  );
  CREATE TABLE gift_deliveries (
    message_id INTEGER PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    gift_id TEXT NOT NULL REFERENCES gift_instances(id),
    viewers TEXT NOT NULL, recipient TEXT NOT NULL, kind TEXT NOT NULL, greeting TEXT NOT NULL,
    debited INTEGER CHECK(debited > 0)
  );
  CREATE INDEX gift_delivery_instance ON gift_deliveries(gift_id);
  CREATE TABLE gift_assets (
    id TEXT PRIMARY KEY, content BLOB NOT NULL
  );
  CREATE TRIGGER gift_channel_owner_changed AFTER UPDATE OF owner_id ON chats
  WHEN OLD.owner_id IS NOT NEW.owner_id AND OLD.type = 'channel'
  BEGIN
    DELETE FROM gift_listings WHERE gift_id IN (
      SELECT i.id FROM gift_instances i JOIN gift_profiles p ON p.id = i.profile_id WHERE p.chat_id = NEW.id
    );
  END;
  CREATE TRIGGER gift_left_inventory AFTER UPDATE OF profile_id, destroyed_at ON gift_instances
  WHEN OLD.profile_id IS NOT NEW.profile_id OR (OLD.destroyed_at IS NULL AND NEW.destroyed_at IS NOT NULL)
  BEGIN
    DELETE FROM gift_collection_items WHERE gift_id = NEW.id;
    DELETE FROM gift_listings WHERE gift_id = NEW.id;
    UPDATE gift_instances SET visible = 0, pinned = 0 WHERE id = NEW.id;
  END;
  INSERT INTO app_settings(key, value) VALUES ('gifts', '{"mode":"off","testers":[]}');
  ${stockGiftSeed}
`;
