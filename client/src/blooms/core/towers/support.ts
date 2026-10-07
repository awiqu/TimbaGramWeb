import { A, B, P, faster } from '../build';
import type { Income, TowerDef, TowerStats } from '../types';
import { U } from './primary';

const main = (s: TowerStats) => s.attacks[0]!;
const find = (s: TowerStats, id: string) => s.attacks.find((a) => a.id === id);
const inc = (s: TowerStats): Income => (s.income ??= { bananas: 0, value: 0 });

export const FARM: TowerDef = {
  id: 'farm',
  name: 'Банановая ферма',
  desc: 'Выращивает бананы — это деньги. Нажимайте на бананы или включите автосбор',
  cat: 'support',
  cost: 1250,
  size: 19,
  unlock: 8,
  color: '#7a5a2a',
  accent: '#ffe14d',
  icon: '🍌',
  base: () => ({ range: 70, camo: false, attacks: [], income: { bananas: 4, value: 20 } }),
  paths: [
    [
      U('Больше бананов', 500, '6 бананов за раунд', (s) => (inc(s).bananas = 6)),
      U('Ещё больше', 600, '8 бананов за раунд', (s) => (inc(s).bananas = 8)),
      U('Плантация', 3000, '16 бананов за раунд', (s) => (inc(s).bananas = 16)),
      U('Лаборатория', 19000, 'Ящики по $300', (s) => Object.assign(inc(s), { bananas: 5, value: 300 })),
      U('Банановый центр', 100000, 'Ящики по $1200', (s) => Object.assign(inc(s), { bananas: 5, value: 1200 })),
    ],
    [
      U('Долгоживущие', 300, 'Бананы лежат втрое дольше', (s) => (inc(s).lifeMul = 3)),
      U('Ценные бананы', 800, 'Бананы на 25% дороже', (s) => (inc(s).value *= 1.25)),
      U('Обезьяний банк', 3500, 'Деньги копятся в банке с процентами (15% за раунд)', (s) => (inc(s).bank = { cap: 7000, interest: 0.15 })),
      U(
        'Кредит МВФ',
        7500,
        'Способность: $10 000 сразу, половина доходов уходит на возврат',
        (s) => (inc(s).bank = { cap: 10000, interest: 0.15 }),
        { id: 'loan', name: 'Кредит', icon: '🏦', desc: '$10 000 в долг', cooldown: 90, fx: [{ k: 'loan', amount: 10000 }] },
      ),
      U(
        'Обезьяномика',
        100000,
        'Способность: $10 000 бесплатно',
        (s) => (inc(s).bank = { cap: 20000, interest: 0.2 }),
        { id: 'nomics', name: 'Обезьяномика', icon: '💹', desc: '+$10 000', cooldown: 60, fx: [{ k: 'cash', amount: 10000 }] },
      ),
    ],
    [
      U('Лёгкий сбор', 250, 'Бананы собираются сами', (s) => (inc(s).auto = true)),
      U('Утилизация', 200, 'Продаётся за 90%', (s) => (s.sellRate = 0.9)),
      U('Рынок', 2900, 'Бананы на 20% дороже', (s) => (inc(s).value *= 1.2)),
      U('Центральный рынок', 15000, '+$800 за раунд и дорогие бананы', (s) => {
        inc(s).value *= 1.3;
        inc(s).perRound = 800;
      }),
      U('Уолл-стрит', 60000, '+$4000 за раунд', (s) => (inc(s).perRound = 4000)),
    ],
  ],
};

export const SPIKE: TowerDef = {
  id: 'spike',
  name: 'Шипомёт',
  desc: 'Рассыпает кучки шипов на дорогу',
  cat: 'support',
  cost: 1000,
  size: 15,
  unlock: 9,
  color: '#6b6f78',
  accent: '#c9ccd2',
  icon: '🦔',
  base: () => ({ range: 110, camo: false, attacks: [A('spikes', 'spikes', 2.2, P('spike', { damage: 1, pierce: 5, speed: 0, life: 40, stay: true, size: 12 }))] }),
  paths: [
    [
      U('Большие кучи', 800, '8 шариков на кучку', (s) => (main(s).proj.pierce = 8)),
      U('Раскалённые шипы', 600, 'Лопают свинец и замороженных', (s) => (main(s).proj.type = 'normal')),
      U('Шипастые шары', 2300, '3 урона, больше по керамике', (s) => Object.assign(main(s).proj, { look: 'ball', damage: 3, bonus: { ceramic: 3 } })),
      U('Шипастые мины', 9500, 'Кучка взрывается при касании', (s) => {
        main(s).proj.blast = B(50, 6, 40, { type: 'normal', fx: { burn: { dmg: 2, tick: 0.5, dur: 3 } } });
      }),
      U('Супермины', 150000, 'Гигантские взрывы уничтожают дирижабли', (s) => {
        main(s).proj.blast = B(110, 300, 300, { type: 'normal', bonus: { moab: 500 }, look: 'fire' });
      }),
    ],
    [
      U('Быстрее', 600, 'На 25% быстрее', (s) => faster(s, 0.75)),
      U('Ещё быстрее', 800, 'Ещё на 25%', (s) => faster(s, 0.75)),
      U('Шредер МОАБов', 2500, '+3 урона по дирижаблям, +1 урона', (s) => {
        const p = main(s).proj;
        p.damage += 1;
        p.bonus = { ...p.bonus, moab: 3 };
      }),
      U(
        'Шторм шипов',
        5000,
        'Способность: ливень шипов по всей дороге',
        () => {},
        { id: 'spikestorm', name: 'Шторм', icon: '🌧️', desc: '40 кучек шипов', cooldown: 40, fx: [{ k: 'missiles', count: 40, spec: B(25, 2, 10, { type: 'normal', look: 'smoke' }) }] },
      ),
      U(
        'Ковёр из шипов',
        40000,
        'Способность: сотня кучек шипов',
        (s) => {
          faster(s, 0.6);
          main(s).proj.pierce += 5;
        },
        { id: 'carpet', name: 'Ковёр', icon: '🪨', desc: '100 кучек шипов', cooldown: 40, fx: [{ k: 'missiles', count: 100, spec: B(25, 3, 12, { type: 'normal', look: 'smoke' }) }] },
      ),
    ],
    [
      U('Досягаемость', 150, '+30 к дальности', (s) => (s.range += 30)),
      U('Умные шипы', 400, 'Кладёт шипы ближе к выходу', (s) => (main(s).target = 'first')),
      U('Долгие шипы', 1400, 'Шипы остаются между раундами', (s) => {
        main(s).proj.life = 120;
        main(s).proj.pierce += 2;
      }),
      U('Смертельные шипы', 3500, '+2 урона, больше по дирижаблям', (s) => {
        const p = main(s).proj;
        p.damage += 2;
        p.bonus = { ...p.bonus, moab: (p.bonus?.moab ?? 0) + 2 };
      }),
      U('Вечные шипы', 30000, 'Огромные вечные кучи', (s) => {
        const p = main(s).proj;
        Object.assign(p, { life: 600, pierce: p.pierce + 25, damage: p.damage + 3 });
        faster(s, 0.5);
      }),
    ],
  ],
};

export const VILLAGE: TowerDef = {
  id: 'village',
  name: 'Обезьянья деревня',
  desc: 'Усиливает обезьян вокруг',
  cat: 'support',
  cost: 1200,
  size: 21,
  unlock: 11,
  color: '#b07a3a',
  accent: '#e8d9c5',
  icon: '🛖',
  base: () => ({ range: 140, camo: false, attacks: [], aura: { range: 140, rangeMul: 1.1 } }),
  paths: [
    [
      U('Больше радиус', 400, 'Деревня охватывает больше обезьян', (s) => {
        s.range = 180;
        s.aura!.range = 180;
      }),
      U('Барабаны джунглей', 1500, 'Обезьяны рядом атакуют на 15% быстрее', (s) => (s.aura!.rate = 0.85)),
      U('Подготовка', 800, '+1 к пробиванию и больше дальность', (s) => {
        s.aura!.pierce = (s.aura!.pierce ?? 0) + 1;
        s.aura!.rangeMul = 1.15;
      }),
      U('Наставничество', 2500, '+1 урона всем обезьянам рядом', (s) => (s.aura!.damage = (s.aura!.damage ?? 0) + 1)),
      U('Мастерство', 25000, 'Огромный шар катится по шарикам', (s) => {
        s.attacks.push(A('ball', 'aim', 1, P('ball', { damage: 10, pierce: 100, speed: 400, life: 1.5, size: 16, scale: 2.2, type: 'normal', bonus: { ceramic: 20, moab: 10 } }), { range: 400 }));
      }),
    ],
    [
      U('Помехи росту', 250, 'Шарики рядом не восстанавливаются', (s) => {
        s.attacks.push(A('blocker', 'pulse', 1, P('star', { damage: 0, pierce: 200, type: 'normal', fx: { stripRegrow: true } })));
      }),
      U('Радар', 2000, 'Обезьяны рядом видят камуфляж', (s) => (s.aura!.camo = true)),
      U('Бюро разведки', 7500, 'Обезьяны рядом лопают все виды шариков', (s) => (s.aura!.normal = true)),
      U(
        'Призыв к оружию',
        20000,
        'Способность: обезьяны рядом атакуют в полтора раза быстрее',
        () => {},
        { id: 'calltoarms', name: 'К оружию', icon: '📯', desc: 'Ускорение вокруг', cooldown: 45, fx: [{ k: 'rate', mul: 0.67, dur: 12, scope: 'range', pierce: 1 }] },
      ),
      U(
        'Защита родины',
        40000,
        'Способность: все обезьяны атакуют вдвое быстрее',
        () => {},
        { id: 'homeland', name: 'Родина', icon: '🛡️', desc: 'Ускорение всех', cooldown: 60, fx: [{ k: 'rate', mul: 0.5, dur: 20, scope: 'all', pierce: 2 }] },
      ),
    ],
    [
      U('Бизнес', 500, 'Скидка 10% на обезьян и улучшения рядом', (s) => (s.aura!.discount = 0.1)),
      U('Коммерция', 500, 'Скидка 15%', (s) => (s.aura!.discount = 0.15)),
      U('Город', 10000, 'В полтора раза больше денег за шарики, лопнутые рядом', (s) => (s.aura!.cash = 1.5)),
      U('Мегаполис', 10000, '+$900 за раунд', (s) => (s.income = { bananas: 0, value: 0, perRound: 900 })),
      U('Обезьянополис', 70000, '+$4000 за раунд', (s) => {
        s.income = { bananas: 0, value: 0, perRound: 4000 };
        s.aura!.cash = 1.8;
      }),
    ],
  ],
};

export const ENGINEER: TowerDef = {
  id: 'engineer',
  name: 'Инженер',
  desc: 'Гвоздемёт и турели',
  cat: 'support',
  cost: 450,
  size: 13,
  unlock: 6,
  color: '#d07a2a',
  accent: '#ffe14d',
  icon: '👷',
  base: () => ({ range: 120, camo: false, attacks: [A('nails', 'aim', 0.75, P('nail', { damage: 1, pierce: 3, speed: 900, life: 0.3 }))] }),
  paths: [
    [
      U('Турель', 500, 'Ставит турели рядом', (s) => (s.sentry = { every: 8, life: 20, tier: 0 })),
      U('Быстрая сборка', 400, 'Турели чаще', (s) => (s.sentry!.every = 5)),
      U('Шестерёнки', 575, 'Инженер стреляет быстрее', (s) => faster(s, 0.6, 'nails')),
      U('Эксперт турелей', 2500, 'Турели разных видов', (s) => (s.sentry!.tier = 1)),
      U('Чемпион турелей', 32000, 'Плазменные турели', (s) => Object.assign(s.sentry!, { tier: 3, every: 3 })),
    ],
    [
      U('Большая зона', 250, '+40 к дальности', (s) => (s.range += 40)),
      U('Разборка', 350, 'Больше урона по дирижаблям и укреплённым', (s) => (main(s).proj.bonus = { moab: 1, fort: 1 })),
      U('Очищающая пена', 800, 'Пена снимает камуфляж и восстановление', (s) => {
        s.attacks.push(A('foam', 'zone', 4, P('glue'), { zone: { radius: 30, dur: 6, tick: 0.3, damage: 0, pierce: 20, type: 'normal', fx: { stripCamo: true, stripRegrow: true }, look: 'glue' } }));
      }),
      U(
        'Разгон',
        13500,
        'Способность: обезьяны рядом сильно ускоряются',
        () => {},
        { id: 'overclock', name: 'Разгон', icon: '⚙️', desc: 'Ускорение вокруг', cooldown: 45, fx: [{ k: 'rate', mul: 0.6, dur: 30, scope: 'range' }] },
      ),
      U(
        'Ультрабуст',
        105000,
        'Постоянное ускорение и мощный разгон',
        (s) => (s.aura = { range: s.range, rate: 0.85 }),
        { id: 'ultraboost', name: 'Ультрабуст', icon: '🔧', desc: 'Мощный разгон', cooldown: 30, fx: [{ k: 'rate', mul: 0.4, dur: 45, scope: 'range' }] },
      ),
    ],
    [
      U('Большие гвозди', 500, '+5 к пробиванию', (s) => (main(s).proj.pierce += 5)),
      U('Пригвождение', 350, 'Гвозди оглушают на миг', (s) => (main(s).proj.fx = { ...main(s).proj.fx, stun: { dur: 0.3 } })),
      U('Двойной ствол', 500, 'Вдвое быстрее', (s) => faster(s, 0.5, 'nails')),
      U('Ловушка', 3500, 'Ловушка на дороге ловит шарики', (s) => {
        s.attacks.push(A('trap', 'zone', 8, P('nail'), { zone: { radius: 30, dur: 10, tick: 0.1, damage: 25, pierce: 3, type: 'normal', fx: { cash: 1 }, look: 'tar' } }));
      }),
      U('XXXL ловушка', 54000, 'Огромная ловушка ловит даже дирижабли', (s) => {
        const t = find(s, 'trap');
        if (t?.zone) t.zone = { ...t.zone, damage: 400, pierce: 10, bonus: { moab: 2000 }, fx: { cash: 3 } };
      }),
    ],
  ],
};

export const SUPPORT = [FARM, SPIKE, VILLAGE, ENGINEER];
