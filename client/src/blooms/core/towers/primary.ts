import { A, B, P, faster } from '../build';
import type { AbilitySpec, TowerDef, TowerStats, Upgrade } from '../types';

export const U = (name: string, cost: number, desc: string, apply: (s: TowerStats) => void, ability?: AbilitySpec): Upgrade => ({ name, cost, desc, apply, ability });

const main = (s: TowerStats) => s.attacks[0]!;

export const DART: TowerDef = {
  id: 'dart',
  name: 'Обезьяна с дротиками',
  desc: 'Дешёвая и надёжная: бросает дротик в ближайший шарик',
  cat: 'primary',
  cost: 200,
  size: 13,
  unlock: 1,
  color: '#a0672e',
  accent: '#e8352e',
  icon: '🎯',
  base: () => ({ range: 110, camo: false, attacks: [A('dart', 'aim', 0.95, P('dart', { damage: 1, pierce: 2, speed: 900, life: 0.42 }))] }),
  paths: [
    [
      U('Острые дротики', 140, 'Каждый дротик пробивает на 1 шарик больше', (s) => (main(s).proj.pierce += 1)),
      U('Бритвенные дротики', 220, 'Ещё +2 к пробиванию', (s) => (main(s).proj.pierce += 2)),
      U('Шипомёт', 300, 'Бросает огромный шипастый шар, который пробивает 18 шариков', (s) => {
        const a = main(s);
        a.proj = { ...a.proj, look: 'ball', pierce: a.proj.pierce + 13, damage: 2, speed: 600, life: 0.9, size: 10 };
        a.rate = 1.15;
      }),
      U('Джаггернаут', 1800, 'Гигантский шар лопает свинец и керамику, 50 пробиваний', (s) => {
        const p = main(s).proj;
        Object.assign(p, { pierce: p.pierce + 32, damage: 3, type: 'normal', bonus: { ceramic: 4 }, scale: 1.6, size: 14 });
      }),
      U('Ультра-джаггернаут', 15000, 'Шар разлетается на шесть мини-джаггернаутов', (s) => {
        const p = main(s).proj;
        Object.assign(p, { pierce: p.pierce + 150, damage: 6, bonus: { ceramic: 10, moab: 6 }, scale: 2.1, size: 18 });
        p.frags = { count: 6, spec: P('ball', { damage: 3, pierce: 30, speed: 500, life: 0.7, type: 'normal', size: 9, bonus: { ceramic: 5 } }) };
      }),
    ],
    [
      U('Быстрые броски', 100, 'Бросает на 15% быстрее', (s) => faster(s, 0.85)),
      U('Очень быстрые броски', 190, 'Ещё на 20% быстрее', (s) => faster(s, 0.8)),
      U('Тройной бросок', 400, 'Три дротика за раз', (s) => {
        main(s).count = 3;
        main(s).spread = 12;
      }),
      U(
        'Фан-клуб супер-обезьян',
        8000,
        'Способность: на 15 с бросает в 15 раз быстрее',
        (s) => faster(s, 0.9),
        { id: 'fanclub', name: 'Фан-клуб', icon: '⭐', desc: '15 секунд сверхскорости', cooldown: 50, fx: [{ k: 'rate', mul: 0.07, dur: 15, scope: 'self', pierce: 2 }] },
      ),
      U(
        'Фан-клуб плазменных обезьян',
        45000,
        'Способность: плазменные дротики с бешеной скоростью',
        (s) => {
          faster(s, 0.8);
          main(s).proj.damage += 1;
        },
        { id: 'plasmaclub', name: 'Плазма-клуб', icon: '💫', desc: '15 секунд плазмы', cooldown: 45, fx: [{ k: 'rate', mul: 0.03, dur: 15, scope: 'self', pierce: 5, damage: 2 }] },
      ),
    ],
    [
      U('Дальние дротики', 90, 'Видит и бросает дальше', (s) => {
        s.range += 25;
        main(s).proj.life *= 1.2;
      }),
      U('Острое зрение', 200, 'Ещё дальше и замечает камуфляж', (s) => {
        s.range += 20;
        s.camo = true;
        main(s).proj.life *= 1.15;
      }),
      U('Арбалет', 575, 'Тяжёлые болты: 3 урона', (s) => {
        s.range += 25;
        const p = main(s).proj;
        Object.assign(p, { damage: 3, pierce: p.pierce + 1, speed: 1200, look: p.look === 'dart' ? 'arrow' : p.look });
      }),
      U('Меткий стрелок', 2000, 'Каждый 10-й выстрел — критический, ×5 урона', (s) => {
        const p = main(s).proj;
        p.damage = Math.max(p.damage, 6);
        p.crit = { every: 10, mult: 5 };
        faster(s, 0.75);
      }),
      U('Мастер арбалета', 25000, 'Пулемётные болты, крит каждые 5 выстрелов', (s) => {
        const p = main(s).proj;
        p.damage = Math.max(p.damage, 8);
        p.pierce += 6;
        p.crit = { every: 5, mult: 6 };
        faster(s, 0.25);
      }),
    ],
  ],
};

export const BOOMERANG: TowerDef = {
  id: 'boomerang',
  name: 'Бумерангер',
  desc: 'Бумеранг летит по дуге и возвращается, лопая всё на пути',
  cat: 'primary',
  cost: 325,
  size: 14,
  unlock: 2,
  color: '#a0672e',
  accent: '#ffb02e',
  icon: '🪃',
  base: () => ({ range: 130, camo: false, attacks: [A('rang', 'aim', 1.2, P('boomerang', { damage: 1, pierce: 4, speed: 520, life: 1.2, boomer: true, size: 9 }))] }),
  paths: [
    [
      U('Улучшенный бумеранг', 200, '+4 к пробиванию', (s) => (main(s).proj.pierce += 4)),
      U('Глефы', 280, 'Острые глефы: +5 к пробиванию', (s) => {
        const p = main(s).proj;
        p.pierce += 5;
        p.look = 'glaive';
      }),
      U('Рикошет', 1300, 'Глефа прыгает от шарика к шарику', (s) => {
        const p = main(s).proj;
        Object.assign(p, { boomer: false, bounce: 30, pierce: p.pierce + 20, speed: 700, life: 1.4 });
        main(s).rate *= 0.8;
      }),
      U('Повелитель глеф', 3000, 'Две вращающиеся глефы вокруг и мощные броски', (s) => {
        const p = main(s).proj;
        p.damage = 2;
        p.pierce += 40;
        faster(s, 0.7);
        s.attacks.push(A('orbit', 'pulse', 0.25, P('glaive', { damage: 2, pierce: 20, type: 'sharp' }), { range: 55 }));
      }),
      U('Император глеф', 32000, 'Двойные глефы и смертоносный вихрь вокруг', (s) => {
        const p = main(s).proj;
        p.damage = 4;
        p.pierce += 60;
        main(s).count = 2;
        main(s).spread = 20;
        const o = s.attacks.find((x) => x.id === 'orbit');
        if (o) Object.assign(o.proj, { damage: 6, pierce: 60 });
        else s.attacks.push(A('orbit', 'pulse', 0.2, P('glaive', { damage: 6, pierce: 60 }), { range: 60 }));
      }),
    ],
    [
      U('Быстрый бросок', 175, 'Бросает на 25% быстрее', (s) => faster(s, 0.75)),
      U('Быстрее быстрого', 250, 'Ещё на 25% быстрее', (s) => faster(s, 0.75)),
      U('Бионический бумеранг', 1450, 'Механическая рука: очень быстро, +урон по дирижаблям', (s) => {
        faster(s, 0.4);
        const p = main(s).proj;
        p.damage += 1;
        p.bonus = { ...p.bonus, moab: (p.bonus?.moab ?? 0) + 2 };
      }),
      U(
        'Турбо-заряд',
        3000,
        'Способность: 10 секунд невероятной скорости',
        (s) => (main(s).proj.damage += 1),
        { id: 'turbo', name: 'Турбо', icon: '⚡', desc: '10 с сверхскорости', cooldown: 45, fx: [{ k: 'rate', mul: 0.25, dur: 10, scope: 'self' }] },
      ),
      U('Вечный заряд', 35000, 'Турбо-заряд навсегда, +3 урона', (s) => {
        faster(s, 0.4);
        const p = main(s).proj;
        p.damage += 3;
        p.bonus = { ...p.bonus, moab: (p.bonus?.moab ?? 0) + 5 };
      }),
    ],
    [
      U('Дальний бросок', 100, '+30 к дальности', (s) => (s.range += 30)),
      U('Раскалённые бумеранги', 300, 'Лопают свинец, +2 урона по свинцу', (s) => {
        const p = main(s).proj;
        p.type = 'normal';
        p.bonus = { ...p.bonus, lead: 2 };
      }),
      U('Кайли', 1300, 'Огромный бумеранг: +20 пробиваний и 2 урона', (s) => {
        const p = main(s).proj;
        p.pierce += 20;
        p.damage = Math.max(2, p.damage);
        p.scale = 1.5;
        p.size = 12;
      }),
      U('Пресс для МОАБов', 2200, 'Отбрасывает дирижабли назад', (s) => {
        const p = main(s).proj;
        p.bonus = { ...p.bonus, moab: (p.bonus?.moab ?? 0) + 4 };
        p.fx = { ...p.fx, knock: { dist: 40, moab: true } };
      }),
      U('Господство над МОАБами', 60000, 'Сокрушает и отбрасывает даже ZOMG', (s) => {
        const p = main(s).proj;
        p.damage += 4;
        p.bonus = { ...p.bonus, moab: (p.bonus?.moab ?? 0) + 30 };
        p.fx = { ...p.fx, knock: { dist: 80, moab: true } };
      }),
    ],
  ],
};

export const BOMB: TowerDef = {
  id: 'bomb',
  name: 'Бомбомёт',
  desc: 'Взрывы лопают группы шариков. Чёрные к взрывам невосприимчивы',
  cat: 'primary',
  cost: 525,
  size: 15,
  unlock: 2,
  color: '#3a3f48',
  accent: '#ff7a2a',
  icon: '💣',
  base: () => ({ range: 120, camo: false, attacks: [A('bomb', 'aim', 1.5, P('bomb', { damage: 0, pierce: 1, speed: 500, life: 0.8, size: 8, blast: B(32, 1, 14) }))] }),
  paths: [
    [
      U('Большие бомбы', 350, 'Шире взрыв, больше шариков', (s) => Object.assign(main(s).proj.blast!, { radius: 42, pierce: 22 })),
      U('Тяжёлые бомбы', 650, '2 урона от взрыва', (s) => Object.assign(main(s).proj.blast!, { damage: 2, pierce: 28 })),
      U('Огромные бомбы', 1200, 'Очень большой взрыв, 3 урона', (s) => {
        Object.assign(main(s).proj.blast!, { radius: 60, damage: 3, pierce: 40 });
        main(s).proj.scale = 1.4;
      }),
      U('Удар по шарикам', 3600, 'Взрыв оглушает шарики', (s) => Object.assign(main(s).proj.blast!, { radius: 64, damage: 4, pierce: 60, fx: { stun: { dur: 1 } } })),
      U('Раздавитель', 55000, 'Колоссальные бомбы оглушают даже дирижабли', (s) => {
        Object.assign(main(s).proj.blast!, { radius: 85, damage: 10, pierce: 100, fx: { stun: { dur: 1.5, moab: true } }, bonus: { moab: 10, ceramic: 10 } });
        main(s).proj.scale = 1.9;
      }),
    ],
    [
      U('Быстрая перезарядка', 250, 'Стреляет на 25% быстрее', (s) => faster(s, 0.75)),
      U('Ракетница', 400, 'Быстрые ракеты, больше дальность', (s) => {
        const p = main(s).proj;
        p.look = 'missile';
        p.speed = 800;
        faster(s, 0.85);
        s.range += 20;
      }),
      U('Гроза МОАБов', 1100, '+18 урона по дирижаблям', (s) => {
        const b = main(s).proj.blast!;
        b.bonus = { ...b.bonus, moab: (b.bonus?.moab ?? 0) + 18 };
      }),
      U(
        'Убийца МОАБов',
        3200,
        'Способность: ракета на 750 урона по сильнейшему дирижаблю',
        (s) => {
          const b = main(s).proj.blast!;
          b.bonus = { ...b.bonus, moab: (b.bonus?.moab ?? 0) + 7 };
        },
        { id: 'assassin', name: 'Ракета', icon: '🚀', desc: '750 урона по дирижаблю', cooldown: 30, fx: [{ k: 'snipe', damage: 750, count: 1 }] },
      ),
      U(
        'Истребитель МОАБов',
        25000,
        'Способность: 4500 урона каждые 10 секунд',
        (s) => {
          const b = main(s).proj.blast!;
          b.bonus = { ...b.bonus, moab: (b.bonus?.moab ?? 0) + 65 };
        },
        { id: 'eliminator', name: 'Истребитель', icon: '☄️', desc: '4500 урона по дирижаблю', cooldown: 10, fx: [{ k: 'snipe', damage: 4500, count: 1 }] },
      ),
    ],
    [
      U('Дальнобойность', 200, '+25 к дальности', (s) => (s.range += 25)),
      U('Осколочные бомбы', 300, 'После взрыва разлетаются 8 осколков', (s) => {
        main(s).proj.frags = { count: 8, spec: P('nail', { damage: 1, pierce: 1, speed: 600, life: 0.22 }) };
      }),
      U('Кассетные бомбы', 800, 'Вместо осколков — 8 маленьких бомб', (s) => {
        main(s).proj.frags = { count: 8, spec: P('bomb', { damage: 0, pierce: 1, speed: 420, life: 0.25, size: 6, scale: 0.6, blast: B(22, 1, 8) }) };
      }),
      U('Рекурсивные кластеры', 2800, 'Маленькие бомбы тоже рассыпаются на бомбы', (s) => {
        const inner = P('bomb', { damage: 0, pierce: 1, speed: 380, life: 0.2, size: 5, scale: 0.45, blast: B(18, 1, 6) });
        main(s).proj.frags = { count: 8, spec: P('bomb', { damage: 0, pierce: 1, speed: 420, life: 0.25, size: 6, scale: 0.6, blast: B(26, 2, 10), frags: { count: 4, spec: inner } }) };
      }),
      U(
        'Бомбовый блиц',
        35000,
        'Мощные кассеты и способность — бомбардировка всего экрана',
        (s) => {
          const f = main(s).proj.frags;
          if (f) f.spec = { ...f.spec, blast: B(30, 5, 14) };
          faster(s, 0.8);
        },
        { id: 'blitz', name: 'Блиц', icon: '💥', desc: '1000 урона всем шарикам', cooldown: 60, fx: [{ k: 'nuke', damage: 1000, type: 'normal', scope: 'screen' }] },
      ),
    ],
  ],
};

export const TACK: TowerDef = {
  id: 'tack',
  name: 'Гвоздомёт',
  desc: 'Выпускает гвозди во все стороны',
  cat: 'primary',
  cost: 280,
  size: 13,
  unlock: 1,
  color: '#cf4d8f',
  accent: '#ffd0e8',
  icon: '📌',
  base: () => ({ range: 75, camo: false, attacks: [A('tacks', 'radial', 1.4, P('tack', { damage: 1, pierce: 1, speed: 600, life: 0.13 }), { count: 8 })] }),
  paths: [
    [
      U('Быстрее', 150, 'Стреляет на 25% быстрее', (s) => faster(s, 0.75)),
      U('Ещё быстрее', 300, 'Ещё на 30% быстрее', (s) => faster(s, 0.7)),
      U('Раскалённые гвозди', 600, 'Огненные гвозди: лопают свинец, +1 урона', (s) => {
        const p = main(s).proj;
        p.type = 'fire';
        p.damage += 1;
        p.look = 'fireball';
        p.scale = 0.7;
      }),
      U('Кольцо огня', 3500, 'Вспышки пламени вокруг: 3 урона, до 60 шариков', (s) => {
        const a = main(s);
        a.mode = 'pulse';
        a.rate = 0.55;
        a.range = 85;
        a.proj = P('fireball', { damage: 3, pierce: 60, type: 'fire' });
      }),
      U('Кольцо инферно', 45000, 'Адское пламя и метеоры по сильнейшим целям', (s) => {
        const a = main(s);
        a.mode = 'pulse';
        a.rate = 0.4;
        a.range = 110;
        a.proj = P('fireball', { damage: 8, pierce: 120, type: 'fire', fx: { burn: { dmg: 2, tick: 0.5, dur: 3 } } });
        s.range = Math.max(s.range, 110);
        s.attacks.push(A('meteor', 'hit', 1.6, P('fireball', { damage: 120, type: 'fire', bonus: { moab: 300 } }), { target: 'strong', range: 150 }));
      }),
    ],
    [
      U('Дальние гвозди', 100, 'Летят дальше', (s) => {
        s.range += 10;
        main(s).proj.life *= 1.2;
      }),
      U('Сверхдальние', 225, 'Ещё дальше', (s) => {
        s.range += 15;
        main(s).proj.life *= 1.2;
      }),
      U('Лезвия', 550, 'Лезвия пробивают 3 шарика', (s) => {
        const p = main(s).proj;
        p.look = p.look === 'tack' ? 'blade' : p.look;
        p.pierce += 2;
      }),
      U(
        'Водоворот лезвий',
        2700,
        'Способность: вихрь лезвий на 4 секунды',
        (s) => (main(s).proj.pierce += 1),
        { id: 'maelstrom', name: 'Водоворот', icon: '🌀', desc: 'Вихрь лезвий', cooldown: 20, fx: [{ k: 'rate', mul: 0.05, dur: 4, scope: 'self', pierce: 2 }] },
      ),
      U(
        'Супер-водоворот',
        15000,
        'Способность: долгий и смертоносный вихрь',
        (s) => {
          main(s).proj.pierce += 3;
          main(s).proj.damage += 1;
        },
        { id: 'smaelstrom', name: 'Супер-вихрь', icon: '🌪️', desc: '9 секунд вихря', cooldown: 20, fx: [{ k: 'rate', mul: 0.04, dur: 9, scope: 'self', pierce: 6, damage: 2 }] },
      ),
    ],
    [
      U('Больше гвоздей', 100, '10 гвоздей за выстрел', (s) => (main(s).count = 10)),
      U('Ещё больше гвоздей', 100, '12 гвоздей', (s) => (main(s).count = 12)),
      U('Распылитель', 500, '16 гвоздей и быстрее', (s) => {
        main(s).count = 16;
        faster(s, 0.75);
      }),
      U('Перегрузка', 3200, 'Стреляет в три раза быстрее', (s) => faster(s, 0.33)),
      U('Зона гвоздей', 24000, '32 гвоздя, огромное пробивание', (s) => {
        main(s).count = 32;
        main(s).proj.pierce += 6;
        main(s).proj.damage += 1;
        main(s).proj.life *= 1.4;
        s.range += 20;
        faster(s, 0.6);
      }),
    ],
  ],
};

export const ICE: TowerDef = {
  id: 'ice',
  name: 'Ледяная обезьяна',
  desc: 'Замораживает шарики вокруг. Белые и зебры к холоду невосприимчивы',
  cat: 'primary',
  cost: 500,
  size: 13,
  unlock: 3,
  color: '#7cc4ec',
  accent: '#e8f8ff',
  icon: '❄️',
  base: () => ({ range: 70, camo: false, attacks: [A('freeze', 'pulse', 2.4, P('ice', { damage: 1, pierce: 40, type: 'cold', fx: { freeze: { dur: 1.5 } } }))] }),
  paths: [
    [
      U('Вечная мерзлота', 100, 'Оттаявшие шарики ещё долго медленные', (s) => (main(s).proj.fx = { ...main(s).proj.fx, slow: { factor: 0.6, dur: 3 } })),
      U('Холодный щелчок', 350, 'Лопает белых, зебр и свинцовых', (s) => (main(s).proj.type = 'normal')),
      U('Ледяные осколки', 1500, '+1 урона, +20 шариков', (s) => {
        main(s).proj.damage += 1;
        main(s).proj.pierce += 20;
      }),
      U('Хрупкость', 2200, 'Замёрзшие шарики получают +1 урона от всего, замораживает дирижабли', (s) => {
        const p = main(s).proj;
        p.fx = { ...p.fx, brittle: { add: 1, dur: 3, moab: true }, freeze: { dur: p.fx?.freeze?.dur ?? 1.5, moab: true } };
        s.camo = true;
      }),
      U('Сверххрупкость', 28000, 'Хрупкие шарики получают +5 урона', (s) => {
        const p = main(s).proj;
        p.damage += 6;
        p.fx = { ...p.fx, brittle: { add: 5, dur: 4, moab: true }, freeze: { dur: 2, moab: true } };
        faster(s, 0.6);
      }),
    ],
    [
      U('Усиленная заморозка', 225, 'Чаще и дольше', (s) => {
        faster(s, 0.75, 'freeze');
        const f = main(s).proj.fx;
        if (f?.freeze) f.freeze = { ...f.freeze, dur: f.freeze.dur + 0.3 };
      }),
      U('Глубокая заморозка', 350, 'Дольше и больше шариков', (s) => {
        main(s).proj.pierce += 15;
        const f = main(s).proj.fx;
        if (f?.freeze) f.freeze = { ...f.freeze, dur: f.freeze.dur + 0.7 };
      }),
      U('Арктический ветер', 2900, 'Всё вокруг движется медленнее', (s) => {
        s.range += 25;
        s.attacks.push(A('wind', 'pulse', 0.25, P('ice', { damage: 0, pierce: 300, type: 'normal', fx: { slow: { factor: 0.45, dur: 0.6 } } })));
      }),
      U(
        'Снежная буря',
        3000,
        'Способность: замораживает все шарики на экране',
        () => {},
        { id: 'snowstorm', name: 'Буря', icon: '🌨️', desc: 'Заморозка всего', cooldown: 30, fx: [{ k: 'nuke', damage: 1, type: 'cold', scope: 'screen', fx: { freeze: { dur: 4, moab: true } } }] },
      ),
      U(
        'Абсолютный ноль',
        26000,
        'Способность: долгая заморозка, ледяные обезьяны ускоряются',
        (s) => (main(s).proj.damage += 2),
        {
          id: 'abszero',
          name: 'Абс. ноль',
          icon: '🧊',
          desc: 'Заморозка на 10 с',
          cooldown: 20,
          fx: [
            { k: 'nuke', damage: 1, type: 'normal', scope: 'screen', fx: { freeze: { dur: 10, moab: true } } },
            { k: 'rate', mul: 0.5, dur: 10, scope: 'range' },
          ],
        },
      ),
    ],
    [
      U('Больший радиус', 175, '+18 к радиусу', (s) => (s.range += 18)),
      U('Повторная заморозка', 250, 'Больше шариков, дольше заморозка', (s) => {
        main(s).proj.pierce += 20;
        const f = main(s).proj.fx;
        if (f?.freeze) f.freeze = { ...f.freeze, dur: f.freeze.dur + 0.5 };
      }),
      U('Криопушка', 2000, 'Стреляет ледяными снарядами издалека', (s) => {
        const a = main(s);
        s.range += 70;
        a.mode = 'aim';
        a.rate = 1.2;
        a.proj = P('ice', { damage: 0, pierce: 1, speed: 600, life: 0.6, size: 8, blast: B(42, 2, 30, { type: 'cold', look: 'ice', fx: { freeze: { dur: 1.6 }, slow: { factor: 0.6, dur: 2 } } }) });
      }),
      U('Сосульки', 2000, 'Замёрзшие шарики покрываются острыми сосульками', (s) => {
        const p = main(s).proj;
        if (p.blast) p.blast = { ...p.blast, damage: 4, fx: { freeze: { dur: 2 }, slow: { factor: 0.5, dur: 2 } } };
        p.frags = { count: 6, spec: P('ice', { damage: 2, pierce: 2, speed: 500, life: 0.25, type: 'sharp' }) };
      }),
      U('Пронзающие сосульки', 30000, 'Гигантская сосулька оглушает дирижабли', (s) => {
        const p = main(s).proj;
        p.damage = 30;
        p.type = 'normal';
        p.bonus = { moab: 100 };
        p.fx = { stun: { dur: 1, moab: true } };
        p.scale = 1.8;
        faster(s, 0.7);
      }),
    ],
  ],
};

export const GLUE: TowerDef = {
  id: 'glue',
  name: 'Клеевик',
  desc: 'Клей замедляет шарики',
  cat: 'primary',
  cost: 275,
  size: 13,
  unlock: 3,
  color: '#e0c23a',
  accent: '#a8e05f',
  icon: '🧴',
  base: () => ({ range: 120, camo: false, attacks: [A('glue', 'aim', 1.0, P('glue', { damage: 0, pierce: 1, speed: 600, life: 0.5, size: 7, fx: { glue: { factor: 0.5, dur: 11 } } }))] }),
  paths: [
    [
      U('Пропитка', 200, 'Клей попадает в 2 шарика', (s) => (main(s).proj.pierce += 1)),
      U('Едкий клей', 300, 'Клей разъедает: 1 урон каждые 2 с', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, dmg: 1, tick: 2 };
      }),
      U('Растворитель', 2500, 'Разъедает быстро', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, dmg: 1, tick: 0.6 };
        main(s).proj.pierce += 1;
      }),
      U('Разжижитель', 5000, 'Шарики тают на глазах', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, dmg: 2, tick: 0.2 };
      }),
      U('Решатель шариков', 25000, 'Мгновенно растворяет всё, даже дирижабли', (s) => {
        const p = main(s).proj;
        p.fx = { glue: { ...p.fx!.glue!, dmg: 6, tick: 0.15, moab: true } };
        p.blast = B(40, 2, 6, { type: 'acid', look: 'glue', fx: p.fx });
        faster(s, 0.5);
      }),
    ],
    [
      U('Большие капли', 100, 'Клей попадает в ещё один шарик', (s) => (main(s).proj.pierce += 1)),
      U('Брызги клея', 1800, 'Клей разлетается брызгами', (s) => {
        const p = main(s).proj;
        p.blast = B(36, 0, 6, { type: 'normal', look: 'glue', fx: p.fx });
      }),
      U('Клеевой шланг', 3250, 'Стреляет втрое быстрее', (s) => faster(s, 0.33)),
      U(
        'Клеевой удар',
        3500,
        'Способность: склеивает все шарики на экране',
        () => {},
        { id: 'gluestrike', name: 'Клей-удар', icon: '🫧', desc: 'Клей на всех', cooldown: 30, fx: [{ k: 'nuke', damage: 0, type: 'normal', scope: 'screen', fx: { glue: { factor: 0.4, dur: 15, dmg: 1, tick: 1, moab: true }, brittle: { add: 1, dur: 15, moab: true } } }] },
      ),
      U(
        'Клеевой шторм',
        15000,
        'Способность: шарики под клеем получают +3 урона от всего',
        (s) => faster(s, 0.8),
        { id: 'gluestorm', name: 'Клей-шторм', icon: '🌧️', desc: 'Клей и хрупкость', cooldown: 30, fx: [{ k: 'nuke', damage: 1, type: 'normal', scope: 'screen', fx: { glue: { factor: 0.3, dur: 20, dmg: 2, tick: 0.5, moab: true }, brittle: { add: 3, dur: 20, moab: true } } }] },
      ),
    ],
    [
      U('Липучий клей', 120, 'Держит вдвое дольше', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, dur: g.dur * 2 };
      }),
      U('Крепкий клей', 400, 'Замедляет сильнее', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, factor: 0.3 };
      }),
      U('Клей для МОАБов', 3400, 'Клеит и дирижабли', (s) => {
        const g = main(s).proj.fx!.glue!;
        main(s).proj.fx!.glue = { ...g, moab: true };
      }),
      U('Неумолимый клей', 3000, 'Оставляет клейкие лужи на дороге', (s) => {
        s.attacks.push(A('puddle', 'zone', 3, P('glue', { damage: 0 }), { zone: { radius: 30, dur: 8, tick: 0.2, damage: 0, pierce: 20, type: 'normal', fx: { glue: { factor: 0.3, dur: 6, moab: true } }, look: 'glue' } }));
      }),
      U('Суперклей', 28000, 'Намертво приклеивает дирижабли', (s) => {
        const p = main(s).proj;
        p.damage = 5;
        p.fx = { ...p.fx, glue: { ...p.fx!.glue!, factor: 0.05, moab: true }, stun: { dur: 1.5, moab: true } };
      }),
    ],
  ],
};

export const PRIMARY = [DART, BOOMERANG, BOMB, TACK, ICE, GLUE];
