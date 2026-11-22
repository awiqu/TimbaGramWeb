import { db } from '../src/db.js';
import { stockGiftSeed } from '../src/gifts/migration.js';

export function seedLegacyGiftFixtures() {
  db.exec(stockGiftSeed);
  db.exec(`
    INSERT INTO gift_release_versions (release_id, version, terms)
      SELECT release_id, 2, json_set(terms, '$.upgradePrice', json_extract(terms, '$.price') + 1)
      FROM gift_release_versions
      WHERE version = 1 AND json_extract(terms, '$.upgradePrice') <= json_extract(terms, '$.price');
    UPDATE gift_releases SET active_version = 2 WHERE EXISTS (
      SELECT 1 FROM gift_release_versions WHERE release_id = gift_releases.id AND version = 2
    );
  `);
}
