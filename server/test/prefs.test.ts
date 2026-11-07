import { describe, expect, it } from 'vitest';
import { prefsSchema } from '../../shared/src/schemas.js';

describe('colorful section icons preference', () => {
  it('accepts both enabled and disabled without losing the theme', () => {
    for (const colorfulIcons of [true, false]) {
      const prefs = { theme: 'dark', colorTheme: 'slate', colorfulIcons };
      expect(prefsSchema.parse(prefs)).toEqual(prefs);
    }
  });

  it('keeps old preferences valid and does not opt users in implicitly', () => {
    expect(prefsSchema.parse({ colorTheme: 'classic' })).toEqual({ colorTheme: 'classic' });
    expect(prefsSchema.parse({}).colorfulIcons).toBeUndefined();
  });

  it('rejects non-boolean values instead of silently treating them as enabled', () => {
    for (const colorfulIcons of ['false', 'true', 0, 1, null, {}]) {
      expect(prefsSchema.safeParse({ colorfulIcons }).success).toBe(false);
    }
  });
});
