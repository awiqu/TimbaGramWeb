import type { AttackMode, AttackSpec, BlastSpec, ProjLook, ProjSpec, TowerStats } from './types';

/** a projectile with sensible defaults: one sharp hit, flies half a second */
export const P = (look: ProjLook, o: Partial<ProjSpec> = {}): ProjSpec => ({
  look,
  damage: 1,
  pierce: 1,
  speed: 800,
  life: 0.5,
  size: 6,
  type: 'sharp',
  ...o,
});

export const A = (id: string, mode: AttackMode, rate: number, proj: ProjSpec, o: Partial<AttackSpec> = {}): AttackSpec => ({ id, mode, rate, proj, ...o });

export const B = (radius: number, damage: number, pierce: number, o: Partial<BlastSpec> = {}): BlastSpec => ({ radius, damage, pierce, type: 'explosion', look: 'boom', ...o });

/** the attack with this id (upgrades change it); a missing one is a mistake in the data */
export function atk(s: TowerStats, id: string): AttackSpec {
  const a = s.attacks.find((x) => x.id === id);
  if (!a) throw new Error(`no attack ${id}`);
  return a;
}

/** every attack of the tower */
export const all = (s: TowerStats, fn: (a: AttackSpec) => void) => s.attacks.forEach(fn);

/** a faster attack: the interval × k */
export const faster = (s: TowerStats, k: number, id?: string) => s.attacks.forEach((a) => (!id || a.id === id) && (a.rate *= k));
