import { useEffect, useMemo, useState } from 'react';
import { setMusic, setSound } from '../audio';
import { BLOONS, BLOON_ORDER, RED_SPEED, rbe } from '../core/bloons';
import { HEROES, heroXpFor } from '../core/heroes';
import { MAPS, TIER_NAMES, allMaps, mapById } from '../core/maps';
import { BRANCHES, PERKS } from '../core/knowledge';
import { BOSS_MODE, DIFFICULTIES, MODES, SANDBOX, dailyMode, today } from '../core/modes';
import { TOWERS } from '../core/towers';
import type { MapDef } from '../core/types';
import { ACHIEVEMENTS, POWERS, playerLevel, xpForLevel } from '../meta';
import { achProgress, changeSettings, fresh, linkProgress, liveMaps, liveSave, mm, perkPoints, powerCount, progressCode, update, useProfile } from '../profile';
import { bloonIcon } from '../render/bloonArt';
import { mapPreview } from '../render/mapArt';
import { towerIcon } from '../render/towerArt';
import { Btn, MedalRow, Modal, MoneyPill, fmt, toast, useLocal } from './common';

export type Screen =
  | { k: 'home' }
  | { k: 'maps'; tab?: 'mine' }
  | { k: 'modes'; map: string }
  | { k: 'heroes' }
  | { k: 'shop' }
  | { k: 'ach' }
  | { k: 'stats' }
  | { k: 'settings' }
  | { k: 'knowledge' }
  | { k: 'bloons' }
  | { k: 'editor'; id?: string }
  | { k: 'game'; map: string; mode: string; resume: boolean };

type Go = (s: Screen) => void;

function TopBar({ title, onBack }: { title?: string; onBack?: () => void }) {
  const p = useProfile();
  const level = playerLevel(p.xp);
  const from = xpForLevel(level);
  const to = xpForLevel(level + 1);
  return (
    <div className="bl-topbar">
      {onBack ? (
        <button className="bl-back" onClick={onBack}>
          ‹ Назад
        </button>
      ) : (
        <span />
      )}
      <b className="bl-topbar-title">{title}</b>
      <span className="bl-topbar-right">
        <span className="bl-level" title={`${fmt(p.xp - from)} / ${fmt(to - from)} опыта`}>
          <i>{level}</i>
          <span className="bl-xp">
            <span style={{ width: `${Math.min(100, ((p.xp - from) / (to - from)) * 100)}%` }} />
          </span>
        </span>
        <MoneyPill />
      </span>
    </div>
  );
}

const FLOATERS = ['red', 'blue', 'green', 'yellow', 'pink', 'black', 'white', 'zebra', 'rainbow', 'ceramic', 'lead', 'purple'] as const;

export function Home({ go }: { go: Go }) {
  const p = useProfile();
  const [daily, setDaily] = useState(false);
  const last = useMemo(() => {
    let best: { map: string; mode: string; round: number; at: number } | null = null;
    for (const m of allMaps()) {
      const s = liveSave(p, m.id);
      if (s && (!best || s.savedAt > best.at)) best = { map: m.id, mode: s.mode, round: s.round, at: s.savedAt };
    }
    return best;
  }, [p]);
  const floaters = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => ({
        kind: FLOATERS[i % FLOATERS.length]!,
        left: (i * 61) % 100,
        delay: -((i * 1.7) % 14),
        dur: 11 + (i % 5) * 2.5,
        size: 34 + (i % 4) * 10,
      })),
    [],
  );
  return (
    <div className="bl-screen bl-home">
      <div className="bl-floaters">
        {floaters.map((f, i) => (
          <img key={i} src={bloonIcon(f.kind, false, false, false, 64)} alt="" draggable={false} style={{ left: `${f.left}%`, animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s`, width: f.size }} />
        ))}
      </div>
      <TopBar />
      <div className="bl-home-center">
        <div className="bl-logo big">
          BLOOMS <span>TD</span>
        </div>
        <div className="bl-home-sub">Обезьяны против шариков</div>
        <Btn kind="green" big onClick={() => go({ k: 'maps' })}>
          ▶ Играть
        </Btn>
        {last && (
          <Btn kind="yellow" onClick={() => go({ k: 'game', map: last.map, mode: last.mode, resume: true })}>
            Продолжить: {mapById(last.map).name}, раунд {last.round}
          </Btn>
        )}
        <div className="bl-home-row">
          <Btn kind="purple" onClick={() => setDaily(true)}>
            📅 Вызов дня {p.daily[today()] ? '✓' : ''}
          </Btn>
          <Btn kind="blue" onClick={() => go({ k: 'maps', tab: 'mine' })}>
            ✏️ Мои карты
          </Btn>
        </div>
        <div className="bl-home-grid">
          <Btn onClick={() => go({ k: 'heroes' })}>🦸 Герои</Btn>
          <Btn kind="green" onClick={() => go({ k: 'knowledge' })}>
            🧠 Знания{perkPoints(p) > 0 && <i className="bl-badge">{perkPoints(p)}</i>}
          </Btn>
          <Btn kind="purple" onClick={() => go({ k: 'shop' })}>
            🔮 Магазин
          </Btn>
          <Btn kind="yellow" onClick={() => go({ k: 'ach' })}>
            🏆 Достижения
          </Btn>
          <Btn kind="grey" onClick={() => go({ k: 'stats' })}>
            📊 Статистика
          </Btn>
          <Btn kind="yellow" onClick={() => go({ k: 'bloons' })}>
            📖 Шарики
          </Btn>
          <Btn kind="grey" onClick={() => go({ k: 'settings' })}>
            ⚙️ Настройки
          </Btn>
          <Btn kind="blue" onClick={() => go({ k: 'game', map: 'meadow', mode: 'sandbox', resume: false })}>
            🏖️ Песочница
          </Btn>
        </div>
      </div>
      {daily && <DailyModal go={go} onClose={() => setDaily(false)} />}
    </div>
  );
}

function DailyModal({ go, onClose }: { go: Go; onClose: () => void }) {
  const p = useProfile();
  const date = today();
  const mode = dailyMode(date);
  const m = MAPS.find((x) => x.id === mode.map)!;
  const diff = DIFFICULTIES.find((d) => d.id === mode.difficulty)!;
  const save = liveSave(p, 'daily');
  const mine = save && save.mode === mode.id ? save : null;
  const done = !!p.daily[date];
  return (
    <Modal title="📅 Вызов дня" onClose={onClose}>
      <div className="bl-daily">
        <img src={preview(m)} alt="" draggable={false} />
        <div>
          <b>{m.name}</b>
          <span className="bl-daily-diff" style={{ background: diff.color }}>
            {diff.name}
          </span>
          <p>{mode.desc}</p>
          <p>Жизней: {mode.lives}</p>
          <p className="bl-daily-reward">{done ? '✓ Пройден сегодня' : `Награда: 🐵 ${mode.reward}`}</p>
        </div>
      </div>
      <small className="bl-note">Можно ставить только этих обезьян:</small>
      <div className="bl-daily-towers">
        {(mode.towers ?? []).map((id) => (
          <img key={id} src={towerIcon(id, [0, 0, 0], 48)} alt={id} title={TOWERS.find((t) => t.id === id)?.name} draggable={false} />
        ))}
      </div>
      <div className="bl-row">
        {mine && (
          <Btn kind="yellow" onClick={() => go({ k: 'game', map: m.id, mode: mode.id, resume: true })}>
            ▶ Продолжить: раунд {mine.round}
          </Btn>
        )}
        <Btn kind="green" onClick={() => go({ k: 'game', map: m.id, mode: mode.id, resume: false })}>
          {mine ? 'Заново' : '▶ Играть'}
        </Btn>
      </div>
      <p className="bl-note">Новый вызов каждый день в полночь.</p>
    </Modal>
  );
}

const IMMUNE: Record<string, string> = {
  sharp: 'острое',
  explosion: 'взрывы',
  cold: 'холод',
  energy: 'энергию',
  fire: 'огонь',
  magic: 'магию',
  plasma: 'плазму',
};

/** what every bloon is made of: layers, speed, immunities, what is inside */
export function Bloonopedia({ go }: { go: Go }) {
  return (
    <div className="bl-screen">
      <TopBar title="Шарики" onBack={() => go({ k: 'home' })} />
      <div className="bl-props">
        <span>
          <img src={bloonIcon('green', true, false, false, 36)} alt="" draggable={false} />
          <b>Камуфляж</b> — его видят не все обезьяны: нужны ниндзя, улучшения «зрения» или радар деревни
        </span>
        <span>
          <img src={bloonIcon('pink', false, true, false, 36)} alt="" draggable={false} />
          <b>Рост</b> — каждые 3 секунды вырастает на слой обратно
        </span>
        <span>
          <img src={bloonIcon('ceramic', false, false, true, 36)} alt="" draggable={false} />
          <b>Броня</b> — свинцовые, керамика и дирижабли вдвое прочнее
        </span>
      </div>
      <div className="bl-bloons">
        {[...BLOON_ORDER, 'boss' as const].map((k) => {
          const d = BLOONS[k];
          return (
            <div key={k} className="bl-bloon-card">
              <img src={bloonIcon(k, false, false, false, 64)} alt="" draggable={false} />
              <div>
                <b>{d.name}</b>
                <small>
                  Прочность {d.hp} · Скорость ×{d.speed} ({Math.round(RED_SPEED * d.speed)} в с) · Жизней при утечке: {fmt(rbe(k, false, 1))}
                </small>
                {d.immune.length > 0 && <small className="bl-immune">Не боится: {d.immune.map((i) => IMMUNE[i]).join(', ')}</small>}
                {d.children.length > 0 && (
                  <span className="bl-children">
                    Внутри:
                    {d.children.map((c, i) => (
                      <img key={i} src={bloonIcon(c, false, false, false, 24)} alt={BLOONS[c].name} title={BLOONS[c].name} draggable={false} />
                    ))}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Knowledge({ go }: { go: Go }) {
  const p = useProfile();
  const points = perkPoints(p);
  return (
    <div className="bl-screen">
      <TopBar title="Знания обезьян" onBack={() => go({ k: 'home' })} />
      <p className="bl-note">
        За каждый новый уровень — очко знаний. Знания действуют во всех играх, кроме C.H.I.M.P.S. и песочницы. Свободных очков: <b>{points}</b>
      </p>
      <div className="bl-knowledge">
        {BRANCHES.map((br) => (
          <div key={br.id} className="bl-branch">
            <b>{br.name}</b>
            {PERKS.filter((k) => k.branch === br.id).map((k) => {
              const have = !!p.knowledge[k.id];
              const locked = !!k.needs && !p.knowledge[k.needs];
              return (
                <button
                  key={k.id}
                  className={`bl-perk${have ? ' have' : ''}${locked ? ' locked' : ''}`}
                  disabled={have || locked || points <= 0}
                  onClick={() =>
                    update((q) => {
                      q.knowledge[k.id] = Date.now();
                      q.stats.perks = Object.keys(q.knowledge).length;
                    })
                  }
                >
                  <span>{k.icon}</span>
                  <span>
                    <b>{k.name}</b>
                    <small>{locked ? `Сначала: ${PERKS.find((x) => x.id === k.needs)?.name}` : k.desc}</small>
                  </span>
                  <i>{have ? '✓' : locked ? '🔒' : '1'}</i>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

const previews = new Map<string, string>();
/** previews of drawn maps change with them: the key is the drawing itself; the big one is for the mode screen */
function preview(m: MapDef, big = false): string {
  const key = `${MAPS.includes(m) ? m.id : `${m.id}:${m.theme}:${JSON.stringify([m.paths, m.water, m.blockers]).length}:${m.paths[0]?.[1]?.join()}`}${big ? ':big' : ''}`;
  let u = previews.get(key);
  if (!u) {
    u = mapPreview(m, big ? 500 : 250, big ? 320 : 160, Math.min(2, window.devicePixelRatio || 1), big).toDataURL('image/jpeg', 0.85);
    previews.set(key, u);
  }
  return u;
}

const isCustom = (id: string) => !MAPS.some((m) => m.id === id);

export function MapSelect({ go, tab }: { go: Go; tab?: 'mine' }) {
  const p = useProfile();
  const [tier, setTier] = useLocal<string>('mapTier', 'all');
  // «my maps» on the home screen opens straight on the drawn maps
  useEffect(() => {
    if (tab) setTier(tab);
  }, [tab]);
  const mine = liveMaps(p).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  // easiest first, as in the original
  const order = ['beginner', 'intermediate', 'advanced', 'expert'];
  const list = tier === 'mine' ? mine : MAPS.filter((m) => tier === 'all' || m.tier === tier).sort((a, b) => order.indexOf(a.tier) - order.indexOf(b.tier));
  return (
    <div className="bl-screen">
      <TopBar title="Выберите карту" onBack={() => go({ k: 'home' })} />
      <div className="bl-tabs">
        {(['all', 'beginner', 'intermediate', 'advanced', 'expert', 'mine'] as const).map((t) => (
          <button key={t} className={tier === t ? 'on' : ''} onClick={() => setTier(t)}>
            {t === 'all' ? 'Все' : t === 'mine' ? `✏️ Мои${mine.length ? ` (${mine.length})` : ''}` : TIER_NAMES[t]}
          </button>
        ))}
      </div>
      <div className="bl-maps">
        {tier === 'mine' && (
          <button className="bl-map-card bl-map-new" onClick={() => go({ k: 'editor' })}>
            <span>＋</span>
            <b>Создать карту</b>
            <small>Нарисуйте дорогу пальцем, добавьте озёра, деревья и камни</small>
          </button>
        )}
        {list.map((m) => {
          const save = liveSave(p, m.id);
          const own = tier === 'mine';
          return (
            <button key={m.id} className="bl-map-card" onClick={() => go({ k: 'modes', map: m.id })}>
              <img src={preview(m)} alt="" draggable={false} />
              {own ? (
                <span
                  className="bl-map-tier bl-map-edit"
                  role="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    go({ k: 'editor', id: m.id });
                  }}
                >
                  ✏️ Изменить
                </span>
              ) : (
                <span className={`bl-map-tier ${m.tier}`}>{TIER_NAMES[m.tier]}</span>
              )}
              {save && <span className="bl-map-save">▶ раунд {save.round}</span>}
              <b>{m.name}</b>
              <MedalRow map={m.id} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ModeSelect({ map, go }: { map: string; go: Go }) {
  const p = useProfile();
  const m = mapById(map);
  const save = liveSave(p, map);
  const [confirm, setConfirm] = useState<string | null>(null);
  const hero = HEROES.find((h) => h.id === p.hero) ?? HEROES[0]!;
  const start = (mode: string) => {
    if (save && !confirm) {
      setConfirm(mode);
      return;
    }
    go({ k: 'game', map, mode, resume: false });
  };
  return (
    <div className="bl-screen">
      <TopBar title={m.name} onBack={() => go({ k: 'maps' })} />
      <div className="bl-modes-wrap">
        <div className="bl-modes-side">
          <img className="bl-modes-preview" src={preview(m, true)} alt="" draggable={false} />
          {save && (
            <Btn kind="yellow" big onClick={() => go({ k: 'game', map, mode: save.mode, resume: true })}>
              ▶ Продолжить: раунд {save.round}
            </Btn>
          )}
          {isCustom(map) && (
            <Btn kind="grey" onClick={() => go({ k: 'editor', id: map })}>
              ✏️ Изменить карту
            </Btn>
          )}
          <button className="bl-hero-pick" onClick={() => go({ k: 'heroes' })}>
            <img src={towerIcon(hero.id)} alt="" draggable={false} />
            <span>
              <small>Герой</small>
              <b>{hero.name}</b>
            </span>
            <i>Сменить</i>
          </button>
        </div>
        <div className="bl-modes">
          {DIFFICULTIES.map((d) => {
            const modes = MODES.filter((x) => x.difficulty === d.id);
            const standard = modes[0]!;
            const standardWon = !!p.medals[`${map}:${standard.id}`];
            return (
              <div key={d.id} className="bl-diff">
                <b style={{ background: d.color }}>{d.name}</b>
                <div className="bl-diff-modes">
                  {modes.map((x, i) => {
                    // other modes open after the standard one of the difficulty is won, as in the original
                    const locked = i > 0 && !standardWon && d.id !== 'impoppable';
                    const won = !!p.medals[`${map}:${x.id}`];
                    return (
                      <button key={x.id} className={`bl-mode${won ? ' won' : ''}`} disabled={locked} style={{ borderColor: d.color }} onClick={() => start(x.id)} title={x.desc}>
                        <b>
                          {won ? '🏅 ' : locked ? '🔒 ' : ''}
                          {x.name}
                        </b>
                        <small>{locked ? `Пройдите «${standard.name}»` : x.desc}</small>
                        <i>🐵 {x.reward}</i>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button className={`bl-mode boss${p.medals[`${map}:boss`] ? ' won' : ''}`} onClick={() => start(BOSS_MODE.id)}>
            <b>
              {p.medals[`${map}:boss`] ? '🏅 ' : '👹 '}
              {BOSS_MODE.name}
            </b>
            <small>{BOSS_MODE.desc}</small>
            <i>🐵 {BOSS_MODE.reward}</i>
          </button>
          <button className="bl-mode sandbox" onClick={() => start(SANDBOX.id)}>
            <b>🏖️ {SANDBOX.name}</b>
            <small>{SANDBOX.desc}</small>
          </button>
        </div>
      </div>
      {confirm && (
        <Modal title="Начать заново?" onClose={() => setConfirm(null)}>
          <p>На этой карте есть сохранённая игра (раунд {save?.round}). Новая игра её заменит.</p>
          <div className="bl-row">
            <Btn kind="grey" onClick={() => setConfirm(null)}>
              Отмена
            </Btn>
            <Btn kind="red" onClick={() => go({ k: 'game', map, mode: confirm, resume: false })}>
              Начать новую
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

export function Heroes({ go }: { go: Go }) {
  const p = useProfile();
  const [sel, setSel] = useState(p.hero);
  const h = HEROES.find((x) => x.id === sel) ?? HEROES[0]!;
  const owned = !!p.heroes[h.id] || h.price === 0;
  return (
    <div className="bl-screen">
      <TopBar title="Герои" onBack={() => go({ k: 'home' })} />
      <div className="bl-heroes">
        <div className="bl-hero-list">
          {HEROES.map((x) => (
            <button key={x.id} className={`bl-hero-card${sel === x.id ? ' on' : ''}${p.hero === x.id ? ' picked' : ''}`} onClick={() => setSel(x.id)}>
              <img src={towerIcon(x.id, [0, 0, 0], 72)} alt="" draggable={false} />
              <b>{x.name}</b>
              <small>{p.heroes[x.id] || x.price === 0 ? (p.hero === x.id ? 'Выбран' : x.title) : `🐵 ${x.price}`}</small>
            </button>
          ))}
        </div>
        <div className="bl-hero-info">
          <div className="bl-hero-head">
            <img src={towerIcon(h.id, [0, 0, 0], 110)} alt="" draggable={false} />
            <div>
              <b>{h.name}</b>
              <i>{h.title}</i>
              <p>{h.desc}</p>
              <small>
                Стоимость в игре: ${fmt(h.cost)} · Способности на 3 и 10 уровнях
              </small>
            </div>
          </div>
          <div className="bl-row">
            {owned ? (
              <Btn kind="green" disabled={p.hero === h.id} onClick={() => update((q) => (q.hero = h.id))}>
                {p.hero === h.id ? '✓ Выбран' : 'Выбрать'}
              </Btn>
            ) : (
              <Btn
                kind="purple"
                disabled={mm(p) < h.price}
                onClick={() => {
                  update((q) => {
                    q.mmSpent += h.price;
                    q.heroes[h.id] = Date.now();
                    q.hero = h.id;
                  });
                  toast('🦸', `${h.name} теперь с вами!`);
                }}
              >
                Открыть за 🐵 {h.price}
              </Btn>
            )}
          </div>
          <ol className="bl-hero-levels">
            {h.levels.map((l, i) => (
              <li key={i}>
                <b>{i + 1}</b> {l}
                {i > 0 && <small> · {fmt(heroXpFor(i + 1))} оп.</small>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}

export function Shop({ go }: { go: Go }) {
  const p = useProfile();
  return (
    <div className="bl-screen">
      <TopBar title="Магазин усилений" onBack={() => go({ k: 'home' })} />
      <p className="bl-note">Усиления покупаются за обезьяньи монеты 🐵 и применяются в игре кнопкой 🔮. В режиме C.H.I.M.P.S. они не работают.</p>
      <div className="bl-shop">
        {POWERS.map((w) => (
          <div key={w.id} className="bl-power">
            <span className="bl-power-icon">{w.icon}</span>
            <b>{w.name}</b>
            <small>{w.desc}</small>
            <span className="bl-power-owned">Есть: {powerCount(p, w.id)}</span>
            <Btn
              kind="purple"
              disabled={mm(p) < w.price}
              onClick={() =>
                update((q) => {
                  q.mmSpent += w.price;
                  q.powersBought[w.id] = (q.powersBought[w.id] ?? 0) + 1;
                })
              }
            >
              🐵 {w.price}
            </Btn>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Achievements({ go }: { go: Go }) {
  const p = useProfile();
  const done = ACHIEVEMENTS.filter((a) => p.ach[a.id]).length;
  const prog = achProgress(p);
  return (
    <div className="bl-screen">
      <TopBar title={`Достижения ${done}/${ACHIEVEMENTS.length}`} onBack={() => go({ k: 'home' })} />
      <div className="bl-ach">
        {ACHIEVEMENTS.map((a) => (
          <div key={a.id} className={`bl-ach-item${p.ach[a.id] ? ' done' : ''}`}>
            <span>{a.icon}</span>
            <div>
              <b>{a.name}</b>
              <small>{a.desc}</small>
              {!p.ach[a.id] && a.count && a.count(prog)[1] > 1 && <AchBar of={a.count(prog)} />}
            </div>
            <i>{p.ach[a.id] ? '✓' : `🐵 ${a.reward}`}</i>
          </div>
        ))}
      </div>
    </div>
  );
}

function AchBar({ of: [now, goal] }: { of: [number, number] }) {
  return (
    <span className="bl-ach-bar">
      <span>
        <i style={{ width: `${(now / goal) * 100}%` }} />
      </span>
      <em>
        {fmt(now)} / {fmt(goal)}
      </em>
    </span>
  );
}

const STAT_NAMES: [string, string][] = [
  ['pops', 'Лопнуто шариков'],
  ['moabs', 'Лопнуто дирижаблей'],
  ['bads', 'Лопнуто Б.А.Д.'],
  ['games', 'Сыграно игр'],
  ['wins', 'Побед'],
  ['losses', 'Поражений'],
  ['rounds', 'Пройдено раундов'],
  ['bestRound', 'Лучший раунд'],
  ['towers', 'Поставлено обезьян'],
  ['abilities', 'Использовано способностей'],
  ['powers', 'Использовано усилений'],
  ['cash', 'Заработано денег'],
  ['bestCash', 'Больше всего денег за игру'],
  ['heroMax', 'Высший уровень героя'],
];

export function Stats({ go }: { go: Go }) {
  const p = useProfile();
  // drawn maps win medals too, but the count is of the real maps
  const medals = Object.keys(p.medals).filter((k) => !isCustom(k.split(':')[0]!)).length;
  return (
    <div className="bl-screen">
      <TopBar title="Статистика" onBack={() => go({ k: 'home' })} />
      <div className="bl-stats">
        <div className="bl-stat">
          <span>Уровень</span>
          <b>{playerLevel(p.xp)}</b>
        </div>
        <div className="bl-stat">
          <span>Опыт</span>
          <b>{fmt(p.xp)}</b>
        </div>
        <div className="bl-stat">
          <span>Медали</span>
          <b>
            {medals} / {MAPS.length * MODES.length}
          </b>
        </div>
        <div className="bl-stat">
          <span>Обезьяньи монеты</span>
          <b>🐵 {fmt(mm(p))}</b>
        </div>
        {STAT_NAMES.map(([k, name]) => (
          <div key={k} className="bl-stat">
            <span>{name}</span>
            <b>{fmt(p.stats[k] ?? 0)}</b>
          </div>
        ))}
        <div className="bl-stat wide">
          <span>Обезьяны 5-го уровня</span>
          <b className="bl-stat-icons">
            {TOWERS.filter((t) => p.tier5[t.id]).map((t) => (
              <img key={t.id} src={towerIcon(t.id, [5, 0, 0], 32)} alt={t.name} title={t.name} />
            ))}
            {!Object.keys(p.tier5).length && '—'}
          </b>
        </div>
      </div>
    </div>
  );
}

export function SettingsScreen({ go }: { go: Go }) {
  return (
    <div className="bl-screen">
      <TopBar title="Настройки" onBack={() => go({ k: 'home' })} />
      <SettingsList />
      <Transfer />
      <ResetProgress />
    </div>
  );
}

/** carry the progress between browsers: on an iPad, Safari and the home screen app keep separate data */
function Transfer() {
  const [code, setCode] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    void progressCode().then(setCode);
  }, []);
  return (
    <div className="bl-transfer">
      <b>Перенос прогресса</b>
      <small>Safari и иконка на экране «Домой» хранят прогресс отдельно. Скопируйте код здесь и введите его там — прогресс объединится.</small>
      <div className="bl-row tight">
        <code className="bl-code">{code ?? '…'}</code>
        <Btn
          kind="grey"
          disabled={!code}
          onClick={() => {
            if (!code) return;
            void navigator.clipboard?.writeText(code).then(
              () => setMsg('Код скопирован'),
              () => setMsg('Выделите код и скопируйте вручную'),
            );
          }}
        >
          Копировать
        </Btn>
      </div>
      <div className="bl-row tight">
        <input className="bl-input" value={input} placeholder="Код с другого устройства" onChange={(e) => setInput(e.target.value)} />
        <Btn
          kind="green"
          disabled={input.trim().length < 16}
          onClick={async () => {
            const err = await linkProgress(input.trim());
            setMsg(err ?? 'Готово! Прогресс объединён');
            if (!err) {
              setInput('');
              void progressCode().then(setCode);
            }
          }}
        >
          Объединить
        </Btn>
      </div>
      {msg && <small className="bl-transfer-msg">{msg}</small>}
    </div>
  );
}

export function SettingsList() {
  const p = useProfile();
  const s = p.settings;
  useEffect(() => {
    setSound(s.sound);
    setMusic(s.music && s.sound);
  }, [s.sound, s.music]);
  const rows: [keyof typeof s, string, string][] = [
    ['sound', 'Звук', 'Хлопки, взрывы и остальное'],
    ['music', 'Музыка', 'Негромкая мелодия'],
    ['autoStart', 'Автостарт раундов', 'Следующий раунд начинается сам'],
    ['autoCollect', 'Автосбор бананов', 'Иначе нажимайте на бананы сами'],
    ['ranges', 'Радиусы обезьян', 'Показывать дальность всех обезьян'],
    ['lowFx', 'Меньше эффектов', 'Для старых iPad: игра плавнее при сотнях шариков'],
  ];
  return (
    <div className="bl-settings">
      {rows.map(([k, name, desc]) => (
        <label key={k} className="bl-toggle">
          <span>
            <b>{name}</b>
            <small>{desc}</small>
          </span>
          <input type="checkbox" checked={!!s[k]} onChange={(e) => changeSettings((x) => ((x as unknown as Record<string, unknown>)[k] = e.target.checked))} />
          <i />
        </label>
      ))}
      <label className="bl-toggle">
        <span>
          <b>Полный экран</b>
          <small>Убрать панели браузера</small>
        </span>
        <Btn
          kind="grey"
          onClick={() => {
            const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
            if (document.fullscreenElement) void document.exitFullscreen();
            else if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
            else el.webkitRequestFullscreen?.();
          }}
        >
          ⛶
        </Btn>
      </label>
    </div>
  );
}

function ResetProgress() {
  const [step, setStep] = useState(0);
  return (
    <div className="bl-reset">
      {step === 0 && (
        <Btn kind="red" onClick={() => setStep(1)}>
          Сбросить весь прогресс
        </Btn>
      )}
      {step === 1 && (
        <div className="bl-row">
          <span>Точно? Пропадут уровень, медали, герои и сохранения.</span>
          <Btn kind="grey" onClick={() => setStep(0)}>
            Нет
          </Btn>
          <Btn
            kind="red"
            onClick={() => {
              // merging keeps the bigger numbers, so a reset is a fresh profile marked newer in every field it can
              update((q) => {
                const f = fresh();
                Object.assign(q, { ...f, mmEarned: q.mmEarned, mmSpent: q.mmEarned - f.mmEarned, settings: q.settings, settingsAt: Date.now() });
                for (const k of Object.keys(q.saves)) q.saves[k] = { deleted: true, savedAt: Date.now() };
              });
              setStep(0);
              toast('🧹', 'Прогресс сброшен');
            }}
          >
            Да, сбросить
          </Btn>
        </div>
      )}
      <p className="bl-note">Прогресс хранится на сервере и в этом браузере.</p>
    </div>
  );
}
