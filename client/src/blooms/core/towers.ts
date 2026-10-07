import { MAGIC } from './towers/magic';
import { MILITARY } from './towers/military';
import { PRIMARY } from './towers/primary';
import { SUPPORT } from './towers/support';
import type { Category, TowerDef } from './types';

export const TOWERS: TowerDef[] = [...PRIMARY, ...MILITARY, ...MAGIC, ...SUPPORT];

export const CATEGORY_NAMES: Record<Category, string> = {
  primary: 'Основные',
  military: 'Военные',
  magic: 'Магия',
  support: 'Поддержка',
  hero: 'Герои',
};
