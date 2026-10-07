import { A, B, P, faster } from '../build';
import type { TowerDef, TowerStats } from '../types';
import { U } from './primary';

const main = (s: TowerStats) => s.attacks[0]!;
const find = (s: TowerStats, id: string) => s.attacks.find((a) => a.id === id);

export const WIZARD: TowerDef = {
  id: 'wizard',
  name: 'Волшебник',
  desc: 'Магические сгустки лопают свинец, но не фиолетовых',
  cat: 'magic',
  cost: 375,
  size: 13,
  unlock: 5,
  color: '#6b46c1',
  accent: '#ffd84d',
  icon: '🧙',
  base: () => ({ range: 130, camo: false, attacks: [A('bolt', 'aim', 1.1, P('bolt', { damage: 1, pierce: 2, speed: 600, life: 0.6, type: 'magic' }))] }),
  paths: [
    [
      U('Направленная магия', 150, 'Сгустки сами находят цель', (s) => {
        main(s).proj.homing = 8;
        s.range += 10;
      }),
      U('Тайный взрыв', 600, '2 урона', (s) => (main(s).proj.damage = 2)),
      U('Тайное мастерство', 1300, 'Вдвое быстрее, дальше, +2 пробивания', (s) => {
        faster(s, 0.5, 'bolt');
        main(s).proj.pierce += 2;
        s.range += 20;
      }),
      U('Тайный шип', 10000, '5 урона, +10 по дирижаблям', (s) => {
        const p = main(s).proj;
        p.damage = 5;
        p.bonus = { ...p.bonus, moab: 10 };
      }),
      U('Архимаг', 32000, 'Мастер всех стихий', (s) => {
        const p = main(s).proj;
        p.damage = 8;
        p.pierce += 4;
        p.homing = 10;
        faster(s, 0.6, 'bolt');
        s.camo = true;
        if (!find(s, 'fireball')) s.attacks.push(A('fireball', 'aim', 1.2, P('fireball', { damage: 0, speed: 450, life: 0.8, blast: B(35, 3, 15, { type: 'fire', look: 'fire' }) })));
      }),
    ],
    [
      U('Огненный шар', 300, 'Бросает взрывающиеся огненные шары', (s) => {
        s.attacks.push(A('fireball', 'aim', 2.2, P('fireball', { damage: 0, speed: 450, life: 0.8, blast: B(30, 1, 12, { type: 'fire', look: 'fire' }) })));
      }),
      U('Стена огня', 900, 'Ставит на дорогу стену пламени', (s) => {
        s.attacks.push(A('wall', 'zone', 5.5, P('fireball'), { zone: { radius: 30, dur: 4.5, tick: 0.3, damage: 1, pierce: 15, type: 'fire', look: 'fire' } }));
      }),
      U('Дыхание дракона', 3000, 'Струя пламени', (s) => {
        s.attacks.push(A('dragon', 'aim', 0.1, P('fireball', { damage: 1, pierce: 3, speed: 500, life: 0.35, type: 'fire', scale: 0.7, fx: { burn: { dmg: 1, tick: 1, dur: 3 } } })));
      }),
      U(
        'Призыв феникса',
        4000,
        'Способность: огненный феникс на 20 секунд',
        () => {},
        { id: 'phoenix', name: 'Феникс', icon: '🔥', desc: 'Феникс на 20 с', cooldown: 50, fx: [{ k: 'summon', what: 'phoenix', dur: 20 }] },
      ),
      U(
        'Лорд-феникс',
        54000,
        'Свой вечный феникс и мощное пламя',
        (s) => {
          const d = find(s, 'dragon');
          if (d) d.proj.damage = 4;
          s.attacks.push(A('lordphoenix', 'radial', 0.3, P('fireball', { damage: 3, pierce: 8, speed: 550, life: 0.5, type: 'fire' }), { count: 8, free: true }));
        },
        { id: 'phoenix2', name: 'Феникс', icon: '🔥', desc: 'Ещё один феникс', cooldown: 35, fx: [{ k: 'summon', what: 'phoenix', dur: 25 }] },
      ),
    ],
    [
      U('Интенсивная магия', 300, 'Сгустки быстрее и дальше', (s) => {
        main(s).proj.speed *= 1.4;
        s.range += 15;
      }),
      U('Шестое чувство', 300, 'Видит камуфляж', (s) => (s.camo = true)),
      U('Мерцание', 1700, 'Снимает камуфляж со всех шариков вокруг', (s) => {
        s.attacks.push(A('shimmer', 'pulse', 2, P('star', { damage: 0, pierce: 200, type: 'normal', fx: { stripCamo: true } })));
      }),
      U('Некромант', 2200, 'Души лопнувших шариков охотятся за живыми', (s) => {
        s.attacks.push(A('souls', 'aim', 0.25, P('star', { damage: 2, pierce: 5, homing: 10, speed: 420, life: 1.6, type: 'magic' }), { count: 2, spread: 40, range: 260 }));
      }),
      U('Принц тьмы', 24000, 'Армия душ, все маги сильнее', (s) => {
        const so = find(s, 'souls');
        if (so) {
          Object.assign(so.proj, { damage: 4, pierce: 15 });
          so.rate *= 0.5;
          so.count = 3;
        }
        s.aura = { range: 220, damage: 1, cats: ['magic'] };
      }),
    ],
  ],
};

export const SUPER: TowerDef = {
  id: 'super',
  name: 'Супер-обезьяна',
  desc: 'Невероятно быстрые броски',
  cat: 'magic',
  cost: 2500,
  size: 18,
  unlock: 12,
  color: '#2f6fd0',
  accent: '#e8352e',
  icon: '🦸',
  base: () => ({ range: 160, camo: false, attacks: [A('darts', 'aim', 0.06, P('dart', { damage: 1, pierce: 1, speed: 1100, life: 0.3 }))] }),
  paths: [
    [
      U('Лазерные выстрелы', 2500, 'Лазеры пробивают 2 шарика', (s) => Object.assign(main(s).proj, { look: 'laser', type: 'energy', pierce: 2 })),
      U('Плазма', 5000, 'Плазма: 2 урона, 3 шарика', (s) => Object.assign(main(s).proj, { look: 'plasma', type: 'plasma', damage: 2, pierce: 3 })),
      U('Аватар солнца', 20000, 'Три солнечных луча за раз', (s) => {
        Object.assign(main(s).proj, { look: 'sun', type: 'plasma', damage: 3, pierce: 5 });
        main(s).count = 3;
        main(s).spread = 8;
      }),
      U('Храм солнца', 100000, 'Священный храм испепеляет всё', (s) => {
        Object.assign(main(s).proj, { look: 'sun', type: 'normal', damage: 10, pierce: 10 });
        main(s).count = 5;
        s.range += 30;
      }),
      U('Истинный бог солнца', 500000, 'Сила, которой нет равных', (s) => {
        Object.assign(main(s).proj, { look: 'sun', type: 'normal', damage: 20, pierce: 20, bonus: { moab: 20 } });
        main(s).count = 8;
        s.range += 30;
      }),
    ],
    [
      U('Супердальность', 1000, '+40 к дальности', (s) => {
        s.range += 40;
        main(s).proj.life *= 1.3;
      }),
      U('Эпическая дальность', 1400, 'Ещё +40', (s) => {
        s.range += 40;
        main(s).proj.life *= 1.25;
      }),
      U('Робо-обезьяна', 8000, 'Две руки — две атаки', (s) => {
        const a = main(s);
        s.attacks.push({ ...a, id: 'arm2', proj: { ...a.proj }, target: 'strong' });
      }),
      U(
        'Техно-ужас',
        19000,
        'Способность: уничтожает всё вокруг',
        (s) => s.attacks.forEach((a) => (a.proj.damage += 1)),
        { id: 'techterror', name: 'Аннигиляция', icon: '🌀', desc: '1000 урона вокруг', cooldown: 45, fx: [{ k: 'nuke', damage: 1000, type: 'plasma', scope: 'range' }] },
      ),
      U(
        'Анти-шарик',
        90000,
        'Способность: 3000 урона вокруг каждые 35 секунд',
        (s) => s.attacks.forEach((a) => (a.proj.damage += 3)),
        { id: 'antibloon', name: 'Анти-шар', icon: '⚛️', desc: '3000 урона вокруг', cooldown: 35, fx: [{ k: 'nuke', damage: 3000, type: 'normal', scope: 'range' }] },
      ),
    ],
    [
      U('Отбрасывание', 3000, 'Иногда отбрасывает шарики', (s) => (main(s).proj.fx = { ...main(s).proj.fx, knock: { dist: 15, chance: 0.3 } })),
      U('Ультразрение', 1200, 'Видит камуфляж', (s) => {
        s.camo = true;
        s.range += 10;
      }),
      U('Тёмный рыцарь', 5500, 'Тёмные клинки лопают всё и бьют дирижабли', (s) => Object.assign(main(s).proj, { look: 'blade', type: 'normal', damage: 2, pierce: 3, bonus: { moab: 3 } })),
      U('Тёмный чемпион', 60000, 'Клинки вдвое быстрее', (s) => {
        Object.assign(main(s).proj, { damage: 6, pierce: 6, bonus: { moab: 6 } });
        faster(s, 0.5);
      }),
      U(
        'Легенда ночи',
        240000,
        'Способность: чёрная дыра поглощает шарики',
        (s) => Object.assign(main(s).proj, { damage: 20, bonus: { moab: 50 } }),
        { id: 'blackhole', name: 'Чёрная дыра', icon: '🕳️', desc: '2000 урона всем', cooldown: 60, fx: [{ k: 'nuke', damage: 2000, type: 'normal', scope: 'screen' }] },
      ),
    ],
  ],
};

export const NINJA: TowerDef = {
  id: 'ninja',
  name: 'Ниндзя',
  desc: 'Быстрые сюрикены и камуфляж с самого начала',
  cat: 'magic',
  cost: 400,
  size: 13,
  unlock: 5,
  color: '#2a2a33',
  accent: '#e8352e',
  icon: '🥷',
  base: () => ({ range: 120, camo: true, attacks: [A('shuriken', 'aim', 0.7, P('shuriken', { damage: 1, pierce: 2, speed: 800, life: 0.4 }))] }),
  paths: [
    [
      U('Дисциплина', 300, 'Быстрее и дальше', (s) => {
        faster(s, 0.7, 'shuriken');
        s.range += 15;
      }),
      U('Острые сюрикены', 350, '+2 к пробиванию', (s) => (main(s).proj.pierce += 2)),
      U('Двойной бросок', 850, 'Два сюрикена', (s) => {
        main(s).count = 2;
        main(s).spread = 10;
      }),
      U('Блунджитсу', 2750, 'Пять сюрикенов', (s) => {
        main(s).count = 5;
        main(s).spread = 10;
      }),
      U('Гроссмейстер', 35000, 'Восемь мощных сюрикенов вдвое чаще', (s) => {
        main(s).count = 8;
        main(s).proj.damage = 4;
        faster(s, 0.5, 'shuriken');
      }),
    ],
    [
      U('Отвлечение', 350, 'Иногда отбрасывает шарики', (s) => (main(s).proj.fx = { ...main(s).proj.fx, knock: { dist: 30, chance: 0.15 } })),
      U('Контрразведка', 500, 'Сюрикены срывают камуфляж', (s) => (main(s).proj.fx = { ...main(s).proj.fx, stripCamo: true })),
      U('Тактика синоби', 900, 'Ниндзя рядом сильнее', (s) => (s.aura = { range: 150, rate: 0.92, pierce: 1, only: ['ninja'] })),
      U(
        'Саботаж',
        5200,
        'Способность: все шарики вдвое медленнее',
        () => {},
        { id: 'sabotage', name: 'Саботаж', icon: '🐌', desc: 'Шарики медленнее', cooldown: 60, fx: [{ k: 'nuke', damage: 0, type: 'normal', scope: 'screen', fx: { slow: { factor: 0.5, dur: 15, moab: true } } }] },
      ),
      U(
        'Великий саботажник',
        22000,
        'Способность: шарики медленнее и хрупче',
        (s) => {
          main(s).proj.damage += 2;
          main(s).proj.bonus = { ...main(s).proj.bonus, moab: 4 };
        },
        { id: 'gsabotage', name: 'Саботаж+', icon: '🕸️', desc: 'Слабость шариков', cooldown: 60, fx: [{ k: 'nuke', damage: 1, type: 'normal', scope: 'screen', fx: { slow: { factor: 0.5, dur: 25, moab: true }, brittle: { add: 1, dur: 25, moab: true } } }] },
      ),
    ],
    [
      U('Самонаведение', 250, 'Сюрикены сами ищут цель', (s) => (main(s).proj.homing = 8)),
      U('Калтропы', 400, 'Разбрасывает шипы на дорогу', (s) => {
        s.attacks.push(A('caltrops', 'spikes', 4.4, P('spike', { damage: 1, pierce: 6, speed: 0, life: 30, stay: true, size: 10, scale: 0.7 })));
      }),
      U('Светошумовая граната', 2750, 'Оглушает группы шариков', (s) => {
        s.attacks.push(A('flash', 'aim', 2.6, P('bomb', { damage: 0, speed: 600, life: 0.5, blast: B(45, 1, 70, { type: 'normal', look: 'smoke', fx: { stun: { dur: 1 } } }) })));
      }),
      U('Липкая бомба', 4500, 'Мощная бомба для дирижаблей', (s) => {
        s.attacks.push(A('sticky', 'aim', 4, P('bomb', { damage: 0, speed: 600, life: 1, blast: B(30, 500, 1, { type: 'normal' }) }), { moabOnly: true, target: 'strong', range: 200 }));
      }),
      U('Мастер-подрывник', 40000, 'Огромные липкие бомбы и долгое оглушение', (s) => {
        const st = find(s, 'sticky');
        if (st) {
          st.proj.blast = B(40, 1500, 3, { type: 'normal' });
          st.rate *= 0.5;
        }
        const fl = find(s, 'flash');
        if (fl) fl.proj.blast = { ...fl.proj.blast!, fx: { stun: { dur: 2 } } };
      }),
    ],
  ],
};

export const ALCH: TowerDef = {
  id: 'alch',
  name: 'Алхимик',
  desc: 'Кислота разъедает шарики, зелья усиливают обезьян',
  cat: 'magic',
  cost: 550,
  size: 13,
  unlock: 9,
  color: '#3a8a6a',
  accent: '#a8f070',
  icon: '⚗️',
  base: () => ({
    range: 110,
    camo: false,
    attacks: [A('potion', 'aim', 1.6, P('potion', { damage: 0, speed: 450, life: 0.6, blast: B(35, 1, 15, { type: 'acid', look: 'acid', fx: { burn: { dmg: 1, tick: 1, dur: 3 } } }) }))],
  }),
  paths: [
    [
      U('Большие зелья', 250, 'Шире брызги', (s) => Object.assign(main(s).proj.blast!, { radius: 45, pierce: 22 })),
      U('Кислотная смесь', 350, 'Обезьяны рядом лопают свинец', (s) => (s.aura = { range: 110, lead: true })),
      U('Зелье берсерка', 1250, 'Обезьяны рядом быстрее и сильнее', (s) => (s.aura = { range: 110, lead: true, rate: 0.85, pierce: 1, damage: 1 })),
      U('Сильный стимулятор', 3000, 'Ещё сильнее усиление', (s) => (s.aura = { range: 120, lead: true, rate: 0.75, pierce: 2, damage: 1, rangeMul: 1.1 })),
      U('Вечное зелье', 60000, 'Мощнейшее постоянное усиление', (s) => (s.aura = { range: 140, lead: true, rate: 0.6, pierce: 3, damage: 2, rangeMul: 1.15, moab: 2 })),
    ],
    [
      U('Сильная кислота', 250, 'Кислота жжёт сильнее', (s) => (main(s).proj.blast!.fx = { burn: { dmg: 2, tick: 1, dur: 3 } })),
      U('Гибельные зелья', 475, 'Больше урона по дирижаблям и укреплённым', (s) => (main(s).proj.blast!.bonus = { moab: 6, fort: 3 })),
      U('Нестабильная смесь', 3000, 'Взрывоопасное зелье против дирижаблей', (s) => {
        s.attacks.push(A('unstable', 'aim', 2.5, P('potion', { damage: 0, speed: 450, life: 1, blast: B(55, 60, 30, { type: 'normal', look: 'acid', bonus: { moab: 100 } }) }), { moabOnly: true, target: 'strong' }));
      }),
      U(
        'Тоник превращения',
        4500,
        'Способность: на 20 секунд превращается в чудовище',
        () => {},
        { id: 'tonic', name: 'Тоник', icon: '🧪', desc: '20 с ярости', cooldown: 60, fx: [{ k: 'rate', mul: 0.1, dur: 20, scope: 'self', damage: 3 }] },
      ),
      U(
        'Тотальное превращение',
        45000,
        'Способность: превращает всех обезьян рядом',
        (s) => faster(s, 0.7),
        { id: 'totaltrans', name: 'Превращение', icon: '🧬', desc: 'Ярость вокруг', cooldown: 40, fx: [{ k: 'rate', mul: 0.3, dur: 20, scope: 'range', damage: 3, pierce: 3 }] },
      ),
    ],
    [
      U('Быстрый бросок', 650, 'На 25% быстрее', (s) => faster(s, 0.75, 'potion')),
      U('Кислотные лужи', 450, 'Лужи кислоты на дороге', (s) => {
        s.attacks.push(A('pool', 'zone', 3, P('potion'), { zone: { radius: 26, dur: 6, tick: 0.5, damage: 1, pierce: 10, type: 'acid', look: 'acid' } }));
      }),
      U('Свинец в золото', 1000, 'Лопнувшие шарики дают больше денег', (s) => {
        const b = main(s).proj.blast!;
        b.bonus = { ...b.bonus, lead: 5 };
        b.fx = { ...b.fx, cash: 1 };
      }),
      U('Резина в золото', 2750, 'Ещё больше золота', (s) => {
        const b = main(s).proj.blast!;
        b.fx = { ...b.fx, cash: 2 };
      }),
      U('Мастер-алхимик', 40000, 'Зелье уменьшает шарики: снимает камуфляж, рост и броню', (s) => {
        s.attacks.push(A('shrink', 'aim', 1, P('potion', { damage: 0, speed: 500, life: 0.8, blast: B(45, 20, 8, { type: 'normal', look: 'acid', bonus: { moab: 50 }, fx: { stripCamo: true, stripRegrow: true, stripFort: true, slow: { factor: 0.5, dur: 3, moab: true } } }) }), { target: 'strong' }));
      }),
    ],
  ],
};

export const DRUID: TowerDef = {
  id: 'druid',
  name: 'Друид',
  desc: 'Веер шипов, молнии и смерчи',
  cat: 'magic',
  cost: 400,
  size: 14,
  unlock: 7,
  color: '#3f7f2f',
  accent: '#c8f080',
  icon: '🌿',
  base: () => ({ range: 130, camo: false, attacks: [A('thorns', 'aim', 1.1, P('thorn', { damage: 1, pierce: 1, speed: 650, life: 0.4 }), { count: 5, spread: 8 })] }),
  paths: [
    [
      U('Твёрдые шипы', 250, 'Шипы лопают свинец, +1 пробивание', (s) => {
        main(s).proj.pierce += 1;
        main(s).proj.type = 'normal';
      }),
      U('Сердце грома', 1000, 'Молния бьёт по цепочке', (s) => {
        s.attacks.push(A('lightning', 'chain', 2.2, P('bolt', { damage: 1, pierce: 8, type: 'energy', color: '#c8e6ff' })));
      }),
      U('Друид бури', 1650, 'Смерч уносит шарики назад', (s) => {
        s.attacks.push(A('tornado', 'aim', 2.5, P('tornado', { damage: 0, pierce: 30, speed: 300, life: 1.4, size: 20, type: 'normal', fx: { knock: { dist: 80 } } })));
      }),
      U('Шаровая молния', 4500, 'Сильнее молнии и шаровые молнии', (s) => {
        const l = find(s, 'lightning');
        if (l) {
          Object.assign(l.proj, { damage: 2, pierce: 20 });
          l.rate *= 0.6;
        }
        s.attacks.push(A('ball', 'aim', 3, P('plasma', { damage: 2, pierce: 50, speed: 160, life: 3, homing: 4, type: 'energy', size: 14, scale: 1.6 })));
      }),
      U(
        'Суперштормы',
        65000,
        'Способность: ураган сносит всё назад',
        (s) => {
          const l = find(s, 'lightning');
          if (l) Object.assign(l.proj, { damage: 5, pierce: 40, bonus: { moab: 6 } });
          const t = find(s, 'tornado');
          if (t) t.proj.fx = { knock: { dist: 120, moab: true } };
        },
        { id: 'superstorm', name: 'Ураган', icon: '🌪️', desc: 'Ураган 15 с', cooldown: 40, fx: [{ k: 'summon', what: 'storm', dur: 15 }] },
      ),
    ],
    [
      U('Рой шипов', 250, '8 шипов', (s) => (main(s).count = 8)),
      U('Сердце дуба', 350, 'Шипы останавливают восстановление', (s) => (main(s).proj.fx = { ...main(s).proj.fx, stripRegrow: true })),
      U('Друид джунглей', 950, 'Лианы хватают шарики вокруг', (s) => {
        s.attacks.push(A('vines', 'pulse', 0.8, P('thorn', { damage: 2, pierce: 3, type: 'normal' })));
      }),
      U(
        'Щедрость джунглей',
        5000,
        '+$200 за раунд и способность принести деньги',
        (s) => (s.income = { bananas: 0, value: 0, perRound: 200 }),
        { id: 'bounty', name: 'Щедрость', icon: '🍃', desc: '+$800', cooldown: 40, fx: [{ k: 'cash', amount: 800 }] },
      ),
      U('Дух леса', 35000, 'Колючие заросли вдоль дороги', (s) => {
        s.income = { bananas: 0, value: 0, perRound: 350 };
        s.attacks.push(A('forest', 'zone', 2, P('thorn'), { range: Infinity, zone: { radius: 45, dur: 8, tick: 0.2, damage: 3, pierce: 30, type: 'normal', look: 'thorns' } }));
      }),
    ],
    [
      U('Друидская досягаемость', 100, '+25 к дальности', (s) => (s.range += 25)),
      U('Сердце мести', 300, 'Атакует на 20% быстрее', (s) => faster(s, 0.8)),
      U('Друид гнева', 600, '+1 урона шипам', (s) => (main(s).proj.damage += 1)),
      U('Жажда лопанья', 2500, 'Друиды рядом сильнее', (s) => {
        faster(s, 0.8);
        s.aura = { range: 150, rate: 0.85, pierce: 2, only: ['druid'] };
      }),
      U('Аватар гнева', 45000, '12 мощных шипов', (s) => {
        main(s).proj.damage += 5;
        main(s).proj.pierce += 3;
        main(s).count = 12;
      }),
    ],
  ],
};

export const MAGIC = [WIZARD, SUPER, NINJA, ALCH, DRUID];
