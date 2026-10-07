import { A, B, P, faster } from '../build';
import type { TowerDef, TowerStats } from '../types';
import { U } from './primary';

const main = (s: TowerStats) => s.attacks[0]!;
const find = (s: TowerStats, id: string) => s.attacks.find((a) => a.id === id);

export const SNIPER: TowerDef = {
  id: 'sniper',
  name: 'Снайпер',
  desc: 'Стреляет через всю карту. Обычная пуля не пробивает свинец',
  cat: 'military',
  cost: 350,
  size: 13,
  unlock: 4,
  color: '#5d6b3a',
  accent: '#c9d48a',
  icon: '🔭',
  base: () => ({ range: Infinity, camo: false, attacks: [A('shot', 'hit', 1.6, P('bullet', { damage: 2, type: 'sharp' }), { range: Infinity })] }),
  paths: [
    [
      U('Цельнометаллическая оболочка', 350, '4 урона, пробивает свинец и чёрных', (s) => {
        main(s).proj.damage = 4;
        main(s).proj.type = 'normal';
      }),
      U('Крупный калибр', 1300, '7 урона', (s) => (main(s).proj.damage = 7)),
      U('Смертельная точность', 2500, '18 урона, +15 по керамике', (s) => {
        main(s).proj.damage = 18;
        main(s).proj.bonus = { ...main(s).proj.bonus, ceramic: 15 };
      }),
      U('Обездвиживание МОАБов', 6000, 'Оглушает дирижабли', (s) => {
        main(s).proj.damage = 30;
        main(s).proj.fx = { ...main(s).proj.fx, stun: { dur: 1.2, moab: true } };
      }),
      U('Калечащий выстрел', 34000, 'Дирижабли становятся хрупкими и получают +5 урона от всего', (s) => {
        main(s).proj.damage = 60;
        main(s).proj.fx = { ...main(s).proj.fx, stun: { dur: 3, moab: true }, brittle: { add: 5, dur: 6, moab: true } };
      }),
    ],
    [
      U('Ночное зрение', 300, 'Видит камуфляж, +2 урона по нему', (s) => {
        s.camo = true;
        main(s).proj.bonus = { ...main(s).proj.bonus, camo: 2 };
      }),
      U('Шрапнель', 450, 'Пуля задевает 2 шарика рядом', (s) => (main(s).proj.bounce = 2)),
      U('Рикошет', 3300, 'Пуля отскакивает в 5 шариков', (s) => {
        main(s).proj.bounce = 5;
        main(s).proj.damage += 2;
      }),
      U(
        'Сброс припасов',
        7200,
        'Способность: ящик с деньгами',
        () => {},
        { id: 'supply', name: 'Припасы', icon: '📦', desc: '+$1500', cooldown: 60, fx: [{ k: 'cash', amount: 1500 }] },
      ),
      U(
        'Элитный снайпер',
        13000,
        'Все снайперы стреляют быстрее, ящик на $5000',
        (s) => {
          faster(s, 0.4);
          s.aura = { range: 2000, rate: 0.7, only: ['sniper'] };
        },
        { id: 'esupply', name: 'Припасы+', icon: '💰', desc: '+$5000', cooldown: 40, fx: [{ k: 'cash', amount: 5000 }] },
      ),
    ],
    [
      U('Быстрая стрельба', 450, 'На 30% быстрее', (s) => faster(s, 0.7)),
      U('Ещё быстрее', 450, 'Ещё на 30% быстрее', (s) => faster(s, 0.7)),
      U('Полуавтомат', 3000, 'Втрое быстрее', (s) => faster(s, 0.33)),
      U('Автомат', 4500, 'Вдвое быстрее', (s) => faster(s, 0.5)),
      U('Элитный защитник', 14000, 'Огненный шквал: ещё вдвое быстрее, +3 урона', (s) => {
        faster(s, 0.5);
        main(s).proj.damage += 3;
      }),
    ],
  ],
};

export const SUB: TowerDef = {
  id: 'sub',
  name: 'Подлодка',
  desc: 'Ставится только на воду',
  cat: 'military',
  cost: 325,
  size: 15,
  water: true,
  unlock: 4,
  color: '#3a5e7a',
  accent: '#ffd84d',
  icon: '🛥️',
  base: () => ({ range: 130, camo: false, attacks: [A('darts', 'aim', 0.75, P('dart', { damage: 1, pierce: 2, speed: 900, life: 0.4 }))] }),
  paths: [
    [
      U('Дальнобойность', 130, '+40 к дальности', (s) => {
        s.range += 40;
        main(s).proj.life *= 1.3;
      }),
      U('Разведданные', 500, 'Стреляет в любой шарик, который видит хоть одна обезьяна', (s) => {
        s.shareRange = true;
        main(s).proj.life = 1.2;
      }),
      U('Погружение', 500, 'Импульс снимает камуфляж с шариков вокруг', (s) => {
        s.camo = true;
        s.attacks.push(A('sonar', 'pulse', 1.5, P('plasma', { damage: 0, pierce: 200, type: 'normal', fx: { stripCamo: true } }), { range: 150 }));
      }),
      U('Реактор', 2500, 'Радиоактивный импульс лопает всё вокруг', (s) => {
        s.attacks.push(A('reactor', 'pulse', 0.6, P('plasma', { damage: 1, pierce: 100, type: 'normal' }), { range: 90 }));
      }),
      U('Энергетик', 32000, 'Все способности перезаряжаются вдвое быстрее', (s) => {
        s.cooldownMul = 0.5;
        const r = find(s, 'reactor');
        if (r) r.proj.damage = 6;
      }),
    ],
    [
      U('Зазубренные дротики', 450, '+3 к пробиванию', (s) => (main(s).proj.pierce += 3)),
      U('Нагретые дротики', 300, 'Лопают свинец', (s) => (main(s).proj.type = 'normal')),
      U('Баллистическая ракета', 1300, 'Ракета по любой цели на карте', (s) => {
        s.attacks.push(A('missile', 'aim', 2.5, P('missile', { damage: 0, speed: 700, life: 2, homing: 6, blast: B(40, 2, 20, { bonus: { moab: 10, ceramic: 3 } }) }), { range: Infinity, target: 'strong' }));
      }),
      U(
        'Первый удар',
        13000,
        'Способность: 10 000 урона по сильнейшему дирижаблю',
        () => {},
        { id: 'firststrike', name: 'Первый удар', icon: '☢️', desc: '10 000 урона', cooldown: 45, fx: [{ k: 'snipe', damage: 10000, count: 1 }] },
      ),
      U('Упреждающий удар', 29000, 'Ракеты одна за другой', (s) => {
        const m = find(s, 'missile');
        if (m) {
          m.rate *= 0.25;
          m.proj.blast = { ...m.proj.blast!, bonus: { moab: 50, ceramic: 10 } };
        }
      }),
    ],
    [
      U('Двойные пушки', 450, 'На треть быстрее', (s) => faster(s, 0.66, 'darts')),
      U('Воздушный подрыв', 1000, 'Дротик разделяется на три', (s) => {
        main(s).proj.frags = { count: 3, spec: P('dart', { damage: 1, pierce: 2, speed: 700, life: 0.2 }) };
      }),
      U('Тройные пушки', 1100, 'Ещё на треть быстрее', (s) => faster(s, 0.66, 'darts')),
      U('Бронебойные', 3000, '+2 урона, лопают свинец', (s) => {
        const p = main(s).proj;
        p.damage += 2;
        p.type = 'normal';
        p.bonus = { ...p.bonus, moab: 3 };
      }),
      U('Командир подлодок', 25000, 'Все подлодки сильнее', (s) => {
        main(s).proj.damage += 4;
        s.aura = { range: 400, damage: 2, pierce: 2, rate: 0.7, only: ['sub'] };
      }),
    ],
  ],
};

export const BOAT: TowerDef = {
  id: 'boat',
  name: 'Буканьер',
  desc: 'Корабль на воде: дротики и пушки',
  cat: 'military',
  cost: 500,
  size: 19,
  water: true,
  unlock: 6,
  color: '#8a5a2b',
  accent: '#f4f0e0',
  icon: '⛵',
  base: () => ({ range: 160, camo: false, attacks: [A('darts', 'aim', 0.9, P('dart', { damage: 1, pierce: 4, speed: 850, life: 0.5 }), { count: 2, spread: 6 })] }),
  paths: [
    [
      U('Быстрая стрельба', 350, 'На 25% быстрее', (s) => faster(s, 0.75)),
      U('Двойной залп', 550, 'Вдвое больше дротиков', (s) => {
        main(s).count = 4;
        main(s).spread = 8;
      }),
      U('Эсминец', 2950, 'Стреляет в пять раз быстрее', (s) => faster(s, 0.2, 'darts')),
      U('Авианосец', 7200, 'Самолёты кружат и стреляют во все стороны', (s) => {
        s.attacks.push(A('planes', 'radial', 0.5, P('dart', { damage: 2, pierce: 5, speed: 800, life: 0.4 }), { count: 8, free: true, range: 240 }));
      }),
      U('Флагман', 25000, 'Мощные самолёты, обезьяны рядом стреляют быстрее', (s) => {
        const p = find(s, 'planes');
        if (p) {
          p.proj.damage = 6;
          p.count = 16;
          p.rate *= 0.5;
        }
        s.aura = { range: 180, rate: 0.85 };
      }),
    ],
    [
      U('Картечь', 500, 'Залп из пяти ядер', (s) => {
        s.attacks.push(A('grape', 'aim', 1.2, P('ball', { damage: 1, pierce: 1, speed: 700, life: 0.35, size: 5 }), { count: 5, spread: 10 }));
      }),
      U('Калёные ядра', 900, 'Ядра поджигают и лопают свинец', (s) => {
        const g = find(s, 'grape');
        if (g) Object.assign(g.proj, { type: 'fire', fx: { burn: { dmg: 1, tick: 1, dur: 3 } } });
        main(s).proj.type = 'normal';
      }),
      U('Пушечный корабль', 3900, 'Пушка стреляет разрывными ядрами', (s) => {
        s.attacks.push(A('cannon', 'aim', 1.4, P('cannon', { damage: 0, speed: 650, life: 0.6, size: 8, blast: B(50, 3, 35) })));
      }),
      U(
        'Обезьяны-пираты',
        5500,
        'Способность: абордаж — крюк срывает МОАБ или BFB',
        (s) => {
          const c = find(s, 'cannon');
          if (c) c.proj.blast = { ...c.proj.blast!, bonus: { moab: 8 } };
        },
        { id: 'pirates', name: 'Абордаж', icon: '🪝', desc: 'Сорвать дирижабль', cooldown: 60, fx: [{ k: 'hook', count: 1, max: 'bfb' }] },
      ),
      U(
        'Король пиратов',
        41000,
        'Способность: три крюка, даже ZOMG',
        (s) => {
          const c = find(s, 'cannon');
          if (c) {
            c.count = 3;
            c.spread = 10;
            c.proj.blast = { ...c.proj.blast!, damage: 8, bonus: { moab: 20 } };
          }
        },
        { id: 'pirlord', name: 'Король', icon: '🏴‍☠️', desc: 'Три крюка', cooldown: 45, fx: [{ k: 'hook', count: 3, max: 'zomg' }] },
      ),
    ],
    [
      U('Дальнобойность', 180, '+40 к дальности', (s) => {
        s.range += 40;
        main(s).proj.life *= 1.25;
      }),
      U('Воронье гнездо', 400, 'Видит камуфляж', (s) => (s.camo = true)),
      U('Торговое судно', 2300, '+$200 в конце каждого раунда', (s) => (s.income = { bananas: 0, value: 0, perRound: 200 })),
      U('Выгодная торговля', 5500, '+$350 за раунд, продаётся дороже', (s) => {
        s.income = { bananas: 0, value: 0, perRound: 350 };
        s.sellRate = 0.85;
      }),
      U('Торговая империя', 23000, '+$500 за раунд, все корабли сильнее', (s) => {
        s.income = { bananas: 0, value: 0, perRound: 500 };
        s.aura = { range: 2000, damage: 2, pierce: 2, only: ['boat'] };
      }),
    ],
  ],
};

export const ACE: TowerDef = {
  id: 'ace',
  name: 'Ас',
  desc: 'Самолёт кружит над местом и стреляет во все стороны',
  cat: 'military',
  cost: 800,
  size: 18,
  unlock: 8,
  color: '#c43d3d',
  accent: '#f4f6f8',
  icon: '✈️',
  base: () => ({ range: 160, camo: false, fly: 'ace', flySpeed: 260, attacks: [A('radial', 'radial', 1.5, P('dart', { damage: 1, pierce: 5, speed: 700, life: 0.4 }), { count: 8, free: true })] }),
  paths: [
    [
      U('Скорострельность', 650, 'На 30% быстрее', (s) => faster(s, 0.7, 'radial')),
      U('Больше дротиков', 650, '12 дротиков', (s) => (main(s).count = 12)),
      U('Истребитель', 1000, 'Самонаводящиеся ракеты', (s) => {
        s.attacks.push(A('missiles', 'aim', 1, P('missile', { damage: 0, speed: 600, life: 1.2, homing: 6, blast: B(28, 2, 10, { bonus: { moab: 4 } }) }), { count: 2, spread: 20, range: 320 }));
      }),
      U('Операция «Дротиковый шторм»', 3000, '16 дротиков вдвое чаще', (s) => {
        main(s).count = 16;
        faster(s, 0.5, 'radial');
      }),
      U('Небесный измельчитель', 24000, '32 мощных дротика', (s) => {
        main(s).count = 32;
        Object.assign(main(s).proj, { damage: 3, pierce: 10 });
        faster(s, 0.5, 'radial');
      }),
    ],
    [
      U('Ананасы', 200, 'Сбрасывает взрывные ананасы', (s) => {
        s.attacks.push(A('pineapple', 'mortar', 2.5, P('bomb', { blast: B(40, 1, 25) }), { delay: 0.4, spread: 30, range: 320 }));
      }),
      U('Самолёт-шпион', 350, 'Видит камуфляж', (s) => (s.camo = true)),
      U('Бомбардировщик', 1700, 'Бомбы по шарикам', (s) => {
        s.attacks.push(A('bombs', 'mortar', 0.8, P('bomb', { blast: B(50, 3, 30) }), { delay: 0.5, spread: 15, range: 360 }));
      }),
      U(
        'Эпицентр',
        13000,
        'Способность: бомба на 700 урона по всему экрану',
        () => {},
        { id: 'groundzero', name: 'Эпицентр', icon: '💣', desc: '700 урона всем', cooldown: 50, fx: [{ k: 'nuke', damage: 700, type: 'explosion', scope: 'screen' }] },
      ),
      U(
        'Царь-бомба',
        35000,
        'Способность: 3000 урона всем и оглушение',
        (s) => {
          const b = find(s, 'bombs');
          if (b) b.proj.blast = B(60, 8, 40, { bonus: { moab: 20 } });
        },
        { id: 'tsar', name: 'Царь-бомба', icon: '☢️', desc: '3000 урона всем', cooldown: 60, fx: [{ k: 'nuke', damage: 3000, type: 'normal', scope: 'screen', fx: { stun: { dur: 8, moab: true } } }] },
      ),
    ],
    [
      U('Острые дротики', 250, '+3 к пробиванию', (s) => (main(s).proj.pierce += 3)),
      U('Ровный курс', 300, 'Летит быстрее, +1 к пробиванию', (s) => {
        s.flySpeed = 320;
        main(s).proj.pierce += 1;
      }),
      U('Без промаха', 2000, 'Дротики сами находят шарики', (s) => (main(s).proj.homing = 6)),
      U('Призрак', 22000, 'Шквал самонаводящихся дротиков', (s) => {
        s.camo = true;
        s.attacks.push(A('spectre', 'aim', 0.1, P('dart', { damage: 2, pierce: 3, speed: 1000, life: 0.7, homing: 10 }), { range: 420 }));
      }),
      U('Летающая крепость', 95000, 'Сильнейший самолёт: дротики и ракеты', (s) => {
        const sp = find(s, 'spectre');
        if (sp) Object.assign(sp.proj, { damage: 5, pierce: 6 });
        s.attacks.push(A('fmissiles', 'aim', 0.3, P('missile', { damage: 0, speed: 700, life: 1.4, homing: 8, blast: B(40, 5, 20, { bonus: { moab: 15 } }) }), { count: 2, spread: 30, range: 500 }));
      }),
    ],
  ],
};

export const HELI: TowerDef = {
  id: 'heli',
  name: 'Вертолёт',
  desc: 'Летает за шариками по всей карте',
  cat: 'military',
  cost: 1600,
  size: 20,
  unlock: 10,
  color: '#4a7a3a',
  accent: '#c8e6a0',
  icon: '🚁',
  base: () => ({ range: 150, camo: false, fly: 'heli', flySpeed: 200, attacks: [A('darts', 'aim', 0.55, P('dart', { damage: 1, pierce: 3, speed: 900, life: 0.35 }), { count: 2, spread: 5 })] }),
  paths: [
    [
      U('Четыре дротика', 800, 'Вдвое больше дротиков', (s) => (main(s).count = 4)),
      U('Преследование', 500, 'Летает быстрее', (s) => (s.flySpeed = (s.flySpeed ?? 200) + 80)),
      U('Лезвия ротора', 1750, 'Ротор лопает шарики под вертолётом', (s) => {
        s.attacks.push(A('rotor', 'pulse', 0.3, P('blade', { damage: 1, pierce: 20 }), { range: 50 }));
      }),
      U('Апач', 19600, 'Пулемёт и ракеты', (s) => {
        main(s).count = 6;
        main(s).proj.damage = 2;
        s.attacks.push(A('missiles', 'aim', 1, P('missile', { damage: 0, speed: 650, life: 1.2, homing: 5, blast: B(35, 3, 20, { bonus: { moab: 8 } }) }), { count: 2, spread: 20 }));
      }),
      U('Апач Прайм', 45000, 'Плазменные лазеры и мощные ракеты', (s) => {
        Object.assign(main(s).proj, { look: 'laser', type: 'plasma', damage: 5, pierce: 6, speed: 1300 });
        faster(s, 0.5, 'darts');
        const m = find(s, 'missiles');
        if (m) m.proj.blast = B(40, 8, 30, { bonus: { moab: 20 } });
      }),
    ],
    [
      U('Мощные двигатели', 300, 'Летает быстрее', (s) => (s.flySpeed = (s.flySpeed ?? 200) + 60)),
      U('Дозаправка', 600, 'Видит камуфляж, +20 к дальности', (s) => {
        s.camo = true;
        s.range += 20;
      }),
      U('Нисходящий поток', 2350, 'Сдувает шарики назад', (s) => {
        s.attacks.push(A('downdraft', 'pulse', 0.5, P('tornado', { damage: 0, pierce: 15, type: 'normal', fx: { knock: { dist: 60 } } }), { range: 70 }));
      }),
      U(
        'Чинук',
        12000,
        'Способность: подвозит $2000 и 25 жизней',
        () => {},
        { id: 'chinook', name: 'Чинук', icon: '🚁', desc: '+$2000 и жизни', cooldown: 60, fx: [{ k: 'cash', amount: 2000 }, { k: 'lives', amount: 25 }] },
      ),
      U(
        'Спецоперации',
        30000,
        'Способность: высадка спецназа',
        (s) => (main(s).proj.damage += 2),
        { id: 'specops', name: 'Спецназ', icon: '🪖', desc: 'Десант на 20 с', cooldown: 50, fx: [{ k: 'summon', what: 'sentry', dur: 20 }, { k: 'cash', amount: 2500 }] },
      ),
    ],
    [
      U('Быстрые дротики', 250, 'Дротики летят быстрее', (s) => (main(s).proj.speed *= 1.3)),
      U('Быстрее стрельба', 350, 'На 25% быстрее', (s) => faster(s, 0.75, 'darts')),
      U('Толкатель МОАБов', 3000, 'Толкает дирижабли назад', (s) => {
        s.attacks.push(A('shove', 'pulse', 0.1, P('tornado', { damage: 0, pierce: 3, type: 'normal', fx: { knock: { dist: 8, moab: true } } }), { range: 60, moabOnly: true }));
      }),
      U('Защита команчей', 8500, 'Мини-вертолёты в помощь', (s) => {
        s.attacks.push(A('mini', 'aim', 0.2, P('dart', { damage: 2, pierce: 3, speed: 950, life: 0.4 }), { count: 2, spread: 10, range: 220 }));
      }),
      U('Командир команчей', 35000, 'Мини-вертолёты стреляют ракетами', (s) => {
        const m = find(s, 'mini');
        if (m) {
          m.proj.damage = 5;
          m.rate *= 0.5;
        }
        s.attacks.push(A('cmissiles', 'aim', 0.6, P('missile', { damage: 0, speed: 650, life: 1.2, homing: 5, blast: B(35, 4, 20, { bonus: { moab: 10 } }) }), { count: 2, spread: 30, range: 260 }));
      }),
    ],
  ],
};

export const MORTAR: TowerDef = {
  id: 'mortar',
  name: 'Миномёт',
  desc: 'Обстреливает любую точку карты. Можно задать цель',
  cat: 'military',
  cost: 750,
  size: 16,
  unlock: 7,
  color: '#5a5f3a',
  accent: '#d9c27a',
  icon: '🧨',
  base: () => ({ range: Infinity, camo: false, attacks: [A('shell', 'mortar', 2.2, P('bomb', { blast: B(40, 1, 30) }), { delay: 0.7, spread: 22, range: Infinity })] }),
  paths: [
    [
      U('Сильнее взрыв', 300, 'Взрыв шире', (s) => (main(s).proj.blast!.radius = 50)),
      U('Разрыватель', 500, '2 урона, 40 шариков', (s) => Object.assign(main(s).proj.blast!, { damage: 2, pierce: 40 })),
      U('Контузия', 900, 'Взрыв оглушает', (s) => (main(s).proj.blast!.fx = { ...main(s).proj.blast!.fx, stun: { dur: 0.8 } })),
      U('Большой', 5500, 'Огромный взрыв, 5 урона', (s) => Object.assign(main(s).proj.blast!, { radius: 70, damage: 5, pierce: 60 })),
      U('Самый большой', 38000, 'Разрушительный взрыв', (s) => Object.assign(main(s).proj.blast!, { radius: 100, damage: 15, pierce: 120, bonus: { moab: 20 } })),
    ],
    [
      U('Быстрая перезарядка', 300, 'На 25% быстрее', (s) => faster(s, 0.75)),
      U('Скорострельность', 500, 'Ещё на 25% быстрее', (s) => faster(s, 0.75)),
      U('Тяжёлые снаряды', 900, '+1 урона, больше по керамике', (s) => {
        const b = main(s).proj.blast!;
        b.damage += 1;
        b.bonus = { ...b.bonus, ceramic: 2, fort: 1 };
      }),
      U('Батарея', 5500, 'Три ствола', (s) => {
        main(s).count = 3;
        faster(s, 0.75);
      }),
      U(
        'Шок и трепет',
        32000,
        'Способность: 8 секунд обстрела всего экрана',
        (s) => faster(s, 0.7),
        { id: 'popawe', name: 'Шок и трепет', icon: '🎆', desc: 'Удар по всем', cooldown: 60, fx: [{ k: 'nuke', damage: 50, type: 'explosion', scope: 'screen', fx: { stun: { dur: 3, moab: true } } }, { k: 'missiles', count: 30, spec: B(45, 6, 30) }] },
      ),
    ],
    [
      U('Точность', 200, 'Меньше разброс', (s) => (main(s).spread = 8)),
      U('Горючее', 500, 'Взрывы поджигают', (s) => (main(s).proj.blast!.fx = { ...main(s).proj.blast!.fx, burn: { dmg: 1, tick: 1.25, dur: 4 } })),
      U('Сигнальная ракета', 600, 'Срывает камуфляж', (s) => {
        s.camo = true;
        main(s).proj.blast!.fx = { ...main(s).proj.blast!.fx, stripCamo: true };
      }),
      U('Раскалывающие снаряды', 11000, 'Срывают укрепление и восстановление', (s) => {
        const b = main(s).proj.blast!;
        b.fx = { ...b.fx, stripFort: true, stripRegrow: true };
        b.bonus = { ...b.bonus, moab: (b.bonus?.moab ?? 0) + 10 };
        b.type = 'normal';
      }),
      U('Испепеление', 40000, 'Огненные стены на дороге', (s) => {
        const b = main(s).proj.blast!;
        b.damage += 10;
        b.type = 'normal';
        b.look = 'fire';
        s.attacks.push(A('fire', 'zone', 1.5, P('fireball'), { range: Infinity, zone: { radius: 50, dur: 5, tick: 0.25, damage: 5, pierce: 40, type: 'normal', fx: { burn: { dmg: 5, tick: 0.5, dur: 3 } }, look: 'fire' } }));
      }),
    ],
  ],
};

export const DARTLING: TowerDef = {
  id: 'dartling',
  name: 'Пулемётчик',
  desc: 'Поливает дротиками сильнейшие цели',
  cat: 'military',
  cost: 850,
  size: 16,
  unlock: 10,
  color: '#4b5560',
  accent: '#f5a524',
  icon: '🔫',
  base: () => ({ range: 260, camo: false, attacks: [A('gun', 'aim', 0.2, P('dart', { damage: 1, pierce: 1, speed: 1100, life: 0.45 }))] }),
  paths: [
    [
      U('Фокусировка', 300, '+1 к пробиванию', (s) => (main(s).proj.pierce += 1)),
      U('Лазерный шок', 900, 'Энергия оглушает на миг', (s) => {
        main(s).proj.type = 'energy';
        main(s).proj.fx = { stun: { dur: 0.1 } };
      }),
      U('Лазерная пушка', 2500, 'Лазер: 2 урона, 3 шарика', (s) => Object.assign(main(s).proj, { look: 'laser', type: 'energy', damage: 2, pierce: 3, speed: 1600 })),
      U('Плазменный ускоритель', 11000, 'Сплошной плазменный луч', (s) => {
        const a = main(s);
        a.mode = 'beam';
        a.rate = 0.1;
        a.width = 12;
        a.proj = P('laser', { damage: 2, pierce: 30, type: 'plasma', color: '#ff4fd8' });
      }),
      U('Луч смерти', 50000, 'Бесконечный луч, прожигающий всё', (s) => {
        const a = main(s);
        a.mode = 'beam';
        a.rate = 0.05;
        a.width = 18;
        a.range = Infinity;
        a.proj = P('laser', { damage: 15, pierce: 200, type: 'normal', bonus: { moab: 10 }, color: '#ff2d2d' });
      }),
    ],
    [
      U('Наведение', 250, 'Видит камуфляж, быстрее дротики', (s) => {
        s.camo = true;
        main(s).proj.speed *= 1.3;
      }),
      U('Быстрее вращение', 1000, 'На 30% быстрее', (s) => faster(s, 0.7)),
      U('Гидра', 5000, 'Стреляет ракетами', (s) => {
        const p = main(s).proj;
        Object.assign(p, { look: 'missile', damage: 0, pierce: 1, blast: B(30, 1, 12) });
      }),
      U(
        'Ракетный шторм',
        8000,
        'Способность: залп из 20 ракет',
        (s) => {
          const p = main(s).proj;
          if (p.blast) p.blast = { ...p.blast, damage: 2 };
        },
        { id: 'rocketstorm', name: 'Ракеты', icon: '🎇', desc: '20 ракет', cooldown: 25, fx: [{ k: 'missiles', count: 20, spec: B(40, 5, 30, { bonus: { moab: 10 } }) }] },
      ),
      U('Ядерный МАД', 60000, 'Огромная ракета против дирижаблей', (s) => {
        s.attacks.push(A('mad', 'aim', 1.2, P('missile', { damage: 0, speed: 600, life: 1.5, size: 12, scale: 2, blast: B(70, 50, 12, { bonus: { moab: 500 }, fx: { knock: { dist: 60, moab: true } } }) }), { moabOnly: true, range: Infinity }));
      }),
    ],
    [
      U('Быстрый поворот', 150, '+30 к дальности', (s) => (s.range += 30)),
      U('Мощные дротики', 1200, '+2 к пробиванию', (s) => {
        main(s).proj.pierce += 2;
        main(s).proj.speed *= 1.2;
      }),
      U('Дробовик', 5000, 'Залп дроби отбрасывает шарики', (s) => {
        const a = main(s);
        a.count = 6;
        a.spread = 6;
        a.rate = Math.max(a.rate, 0.9);
        Object.assign(a.proj, { damage: 2, fx: { ...a.proj.fx, knock: { dist: 10, chance: 0.5 } } });
      }),
      U('Зона отказа', 16000, 'Вдвое быстрее, двойной ствол', (s) => {
        faster(s, 0.5);
        main(s).count = (main(s).count ?? 1) * 2;
      }),
      U('Зона отчуждения', 50000, 'Сплошная стена дроби', (s) => {
        main(s).proj.damage += 3;
        main(s).count = 10;
        faster(s, 0.6);
      }),
    ],
  ],
};

export const MILITARY = [SNIPER, SUB, BOAT, ACE, HELI, MORTAR, DARTLING];
