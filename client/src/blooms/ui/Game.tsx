import { type PointerEvent as RPointerEvent, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { play, playAll, unlockAudio } from '../audio';
import { BLOONS, BLOON_ORDER } from '../core/bloons';
import { HEROES, heroXpFor } from '../core/heroes';
import { mapById } from '../core/maps';
import { DIFFICULTIES, modeById } from '../core/modes';
import { newThreats, roundPreview } from '../core/rounds';
import { Sim, type SavedGame, type Tower } from '../core/sim';
import { PARAGONS } from '../core/paragons';
import { CATEGORY_NAMES, TOWERS } from '../core/towers';
import { type AbilitySpec, type BloonKind, type Category, STEP, type TargetMode, type TowerDef } from '../core/types';
import { POWERS, medalKey, playerLevel, roundXp } from '../meta';
import { changeSettings, checkAchievements, getProfile, liveSave, mm, powerCount, slotOf, update, useProfile } from '../profile';
import { bloonIcon } from '../render/bloonArt';
import { Renderer, type View } from '../render/render';
import { towerIcon } from '../render/towerArt';
import { Btn, Modal, fmt, toast, useLocal } from './common';
import { SettingsList } from './Menus';

type Dialog = null | 'pause' | 'win' | 'lose' | 'powers' | 'round' | 'help' | 'restart';

const PRIORITIES: { id: TargetMode; name: string }[] = [
  { id: 'first', name: 'Первый' },
  { id: 'last', name: 'Последний' },
  { id: 'close', name: 'Ближний' },
  { id: 'strong', name: 'Сильный' },
];

const PATH_COLORS = ['#e8352e', '#2f8cf0', '#3cbf4a'];

/** a touch lifts the tower above the finger so that it is visible while dragging */
const liftOf = (e: { pointerType: string }) => (e.pointerType === 'touch' ? 38 : 0);

export function GameScreen({ map, mode, resume, onExit }: { map: string; mode: string; resume: boolean; onExit: () => void }) {
  const profile = useProfile();
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bgRef = useRef<HTMLCanvasElement>(null);
  const simRef = useRef<Sim | null>(null);
  const rendRef = useRef<Renderer | null>(null);
  const viewRef = useRef<View>({ selected: null, ghost: null, trap: null, aiming: null, time: 0, showRanges: profile.settings.ranges });
  /** the game as it was at the start of the current round: what is saved when leaving mid-round */
  const snapshot = useRef<SavedGame | null>(null);
  const lastStats = useRef({ pops: 0, moabPops: 0, badPops: 0, cashEarned: 0, abilities: 0, powers: 0, towersPlaced: 0, paragons: 0, bosses: 0 });
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const [selected, setSelected] = useState<Tower | null>(null);
  const [placing, setPlacing] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [trap, setTrap] = useState<string | null>(null);
  const [speed, setSpeed] = useState<1 | 2 | 3>(profile.settings.speed);
  const [reward, setReward] = useState<{ mm: number; first: boolean; xp: number } | null>(null);
  const [gain, setGain] = useState<{ id: number; amount: number } | null>(null);
  const [cat, setCat] = useLocal<Category | 'all'>('shopCat', 'all');
  const [info, setInfo] = useState<string | null>(null);
  const [runId, setRunId] = useState(0);
  const pausedRef = useRef(false);
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const placingRef = useRef(placing);
  placingRef.current = placing;
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  pausedRef.current = dialog === 'pause' || dialog === 'win' || dialog === 'lose' || dialog === 'help' || dialog === 'restart';

  // ---------------------------------------------------------------- the game itself

  const slot = slotOf(map, mode);
  const sim = useMemo(() => {
    const perks = Object.keys(getProfile().knowledge);
    const save = resume ? liveSave(getProfile(), slot) : null;
    let s: Sim;
    if (save) s = Sim.restore(save, perks);
    else {
      const p = getProfile();
      const hero = HEROES.find((h) => h.id === p.hero && (p.heroes[h.id] || h.price === 0)) ?? HEROES[0]!;
      s = new Sim(map, mode, hero.id, perks);
      update((q) => {
        q.stats.games = (q.stats.games ?? 0) + 1;
        if (mode === 'sandbox') q.stats.sandbox = 1;
      });
    }
    s.autoCollect = getProfile().settings.autoCollect;
    return s;
    // a new run (restart) makes a new game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId]);
  simRef.current = sim;
  // a handle for automated checks of the picture, only when asked for in this browser
  try {
    if (localStorage.getItem('blooms:debug') === '1') (window as unknown as { bloomsSim: Sim }).bloomsSim = sim;
  } catch {
    /* no storage */
  }

  useEffect(() => {
    snapshot.current = sim.mode.sandbox ? null : sim.serialize();
    lastStats.current = { ...lastStats.current, ...pick(sim.stats) };
    if (!getProfile().tutorial) setDialog('help');
  }, [sim]);

  useEffect(() => {
    sim.autoCollect = profile.settings.autoCollect;
    viewRef.current.showRanges = profile.settings.ranges;
    if (rendRef.current) rendRef.current.lowFx = profile.settings.lowFx;
  }, [profile.settings.autoCollect, profile.settings.ranges, profile.settings.lowFx, sim]);

  /** what the game added to the totals since the last time */
  const syncStats = useCallback(() => {
    const s = simRef.current!;
    const l = lastStats.current;
    const d = {
      pops: s.stats.pops - l.pops,
      moabs: s.stats.moabPops - l.moabPops,
      bads: s.stats.badPops - l.badPops,
      cash: s.stats.cashEarned - l.cashEarned,
      abilities: s.stats.abilities - l.abilities,
      powers: s.stats.powers - l.powers,
      towers: s.stats.towersPlaced - l.towersPlaced,
      paragons: (s.stats.paragons ?? 0) - l.paragons,
      bosses: (s.stats.bosses ?? 0) - l.bosses,
    };
    lastStats.current = pick(s.stats);
    // the sandbox is free of charge: nothing there counts towards the totals
    if (s.mode.sandbox) return;
    const t5 = s.towers.filter((t) => t.def && t.up.includes(5)).map((t) => t.def!.id);
    const heroLvl = Math.max(0, ...s.towers.filter((t) => t.hero).map((t) => t.level));
    update((q) => {
      for (const [k, v] of Object.entries(d)) if (v > 0) q.stats[k] = (q.stats[k] ?? 0) + Math.floor(v);
      for (const id of t5) q.tier5[id] = q.tier5[id] ?? Date.now();
      q.stats.heroMax = Math.max(q.stats.heroMax ?? 0, heroLvl);
      if (!s.mode.sandbox) q.stats.bestCash = Math.max(q.stats.bestCash ?? 0, Math.floor(s.stats.cashEarned));
    });
    for (const a of checkAchievements()) toast(a.icon, `Достижение: ${a.name}`, `+${a.reward} 🐵`);
  }, []);

  /** keep the game for later; mid-round it is the state at the start of the round */
  const saveGame = useCallback(() => {
    const s = simRef.current!;
    if (s.mode.sandbox) return;
    const keep = s.over === 'lose' || (s.over === 'win' && !s.freeplay) ? null : s.roundRunning ? snapshot.current : s.serialize();
    update((q) => {
      q.saves[slotOf(s.map.id, s.mode.id)] = keep ?? { deleted: true, savedAt: Date.now() };
    });
  }, []);

  const handleEvents = useCallback(() => {
    const s = simRef.current!;
    for (const ev of s.events) {
      if (ev.k === 'roundEnd') {
        // the round's bonus floats up over the cash
        if (ev.bonus > 0 && !s.mode.sandbox) {
          const id = Date.now();
          setGain({ id, amount: ev.bonus });
          setTimeout(() => setGain((g) => (g?.id === id ? null : g)), 1700);
        }
        // the first game: after two rounds without an upgrade, say where upgrades are
        if (getProfile().tutorial === 1 && ev.round >= 2 && !s.mode.sandbox) {
          if (!s.towers.some((t) => t.def && t.up.some((u) => u > 0))) toast('💡', 'Совет: нажмите на обезьяну', 'Там её улучшения — они делают её намного сильнее');
          update((q) => (q.tutorial = 2));
        }
        const before = playerLevel(getProfile().xp);
        const xp = s.mode.sandbox ? 0 : roundXp(ev.round, s.mode.difficulty);
        update((q) => {
          q.xp += xp;
          q.stats.rounds = (q.stats.rounds ?? 0) + 1;
          if (!s.mode.sandbox) q.stats.bestRound = Math.max(q.stats.bestRound ?? 0, ev.round);
        });
        const after = playerLevel(getProfile().xp);
        if (after > before) {
          const unlocked = TOWERS.filter((t) => t.unlock > before && t.unlock <= after);
          update((q) => (q.mmEarned += 20 * (after - before)));
          toast('⬆️', `Уровень ${after}!`, unlocked.length ? `Открыто: ${unlocked.map((t) => t.name).join(', ')}` : '+20 🐵');
          play('level');
        }
        snapshot.current = s.mode.sandbox ? null : s.serialize();
        syncStats();
        saveGame();
        if (getProfile().settings.autoStart && !s.over && !s.mode.apopalypse) setTimeout(() => simRef.current === s && !s.over && s.startRound(), 400);
      } else if (ev.k === 'win') {
        syncStats();
        const isDaily = s.mode.id.startsWith('daily:');
        const day = s.mode.id.slice(6);
        const key = medalKey(s.map.id, s.mode.id);
        // a daily challenge pays once a day and gives no medal
        const first = isDaily ? !getProfile().daily[day] : !getProfile().medals[key];
        const gain = s.mode.sandbox ? 0 : isDaily ? (first ? s.mode.reward : 0) : s.mode.reward * (first ? 2 : 1);
        const perfect = s.lives >= s.mode.lives && s.stats.leaked === 0;
        update((q) => {
          if (isDaily) {
            if (first) q.stats.dailies = (q.stats.dailies ?? 0) + 1;
            q.daily[day] = q.daily[day] ?? Date.now();
          } else if (!s.mode.sandbox) q.medals[key] = q.medals[key] ?? Date.now();
          q.mmEarned += gain;
          q.stats.wins = (q.stats.wins ?? 0) + 1;
          if (perfect) q.stats.perfect = (q.stats.perfect ?? 0) + 1;
        });
        setReward({ mm: gain, first, xp: 0 });
        for (const a of checkAchievements()) toast(a.icon, `Достижение: ${a.name}`, `+${a.reward} 🐵`);
        setDialog('win');
      } else if (ev.k === 'lose') {
        syncStats();
        update((q) => (q.stats.losses = (q.stats.losses ?? 0) + 1));
        setDialog('lose');
      }
    }
    s.events.length = 0;
  }, [saveGame, syncStats]);

  // the loop: fixed steps of the simulation, a picture every frame, the numbers ten times a second
  useEffect(() => {
    const canvas = canvasRef.current!;
    const rend = rendRef.current ? (rendRef.current.setSim(sim), rendRef.current) : (rendRef.current = new Renderer(canvas, sim, bgRef.current ?? undefined));
    rend.lowFx = getProfile().settings.lowFx;
    try {
      if (localStorage.getItem('blooms:debug') === '1') (window as unknown as { bloomsRend: Renderer }).bloomsRend = rend;
    } catch {
      /* no storage */
    }
    const stage = stageRef.current!;
    const ro = new ResizeObserver(() => rend.resize(stage.clientWidth, stage.clientHeight));
    ro.observe(stage);
    rend.resize(stage.clientWidth, stage.clientHeight);
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let hudT = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!pausedRef.current) {
        acc += dt * speedRef.current;
        let n = 0;
        while (acc >= STEP && n < 12) {
          sim.step(STEP);
          acc -= STEP;
          n++;
        }
        if (n === 12) acc = 0;
        viewRef.current.time += dt;
      }
      if (sim.events.length) handleEvents();
      playAll(sim.sounds);
      sim.sounds.length = 0;
      // a sold or vanished tower is no longer selected
      const v = viewRef.current;
      if (v.selected && !sim.towers.includes(v.selected)) {
        v.selected = null;
        setSelected(null);
      }
      rend.draw(v);
      hudT += dt;
      if (hudT > 0.1) {
        hudT = 0;
        tick();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [sim, handleEvents]);

  // leaving the page keeps the game, and a round in progress waits on the pause menu until the player is back
  useEffect(() => {
    const hide = () => {
      if (document.visibilityState !== 'hidden') return;
      saveGame();
      const s = simRef.current;
      if (s?.roundRunning && !s.over) setDialog((d) => d ?? 'pause');
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', saveGame);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', saveGame);
    };
  }, [saveGame]);

  const exit = useCallback(() => {
    syncStats();
    saveGame();
    onExit();
  }, [onExit, saveGame, syncStats]);

  // ---------------------------------------------------------------- actions

  const select = (t: Tower | null) => {
    viewRef.current.selected = t;
    setSelected(t);
    if (t) setPlacing(null);
  };

  const ghostAt = useCallback((id: string, x: number, y: number) => {
    const s = simRef.current!;
    const hero = id.startsWith('hero:') ? HEROES.find((h) => `hero:${h.id}` === id) : undefined;
    const def = hero ? undefined : TOWERS.find((t) => t.id === id);
    if (!hero && !def) return null;
    const size = hero?.size ?? def!.size;
    const range = hero ? hero.stats(1).range : def!.base().range;
    const cost = hero ? s.heroCost(hero) : s.towerCost(def!, x, y);
    const ok = s.freeSpot(x, y, size, !!def?.water) && (s.mode.sandbox || s.cash >= cost);
    return { id: hero ? hero.id : id, x, y, ok, range, size };
  }, []);

  const tryPlace = useCallback((id: string, x: number, y: number): boolean => {
    const s = simRef.current!;
    const t = s.place(id, x, y);
    if (!t) {
      play('error');
      return false;
    }
    setPlacing(null);
    viewRef.current.ghost = null;
    return true;
  }, []);

  const startOrSpeed = () => {
    unlockAudio();
    const s = simRef.current!;
    if (s.over === 'lose') return;
    if (!s.roundRunning && !s.mode.sandbox) {
      s.startRound();
      tick();
      return;
    }
    if (s.mode.sandbox && !s.roundRunning && !s.active) {
      s.startRound();
      return;
    }
    const next = (speed === 3 ? 1 : speed + 1) as 1 | 2 | 3;
    setSpeed(next);
    changeSettings((x) => (x.speed = next));
  };

  const useAbility = (t: Tower, ab: AbilitySpec) => {
    unlockAudio();
    if (simRef.current!.useAbility(t, ab)) tick();
  };

  const usePower = (id: string) => {
    const s = simRef.current!;
    const def = POWERS.find((w) => w.id === id)!;
    if (powerCount(getProfile(), id) <= 0) return;
    if (def.place) {
      setTrap(id);
      setDialog(null);
      toast(def.icon, 'Нажмите на дорогу', def.name);
      return;
    }
    if (s.usePower(id)) update((q) => (q.powersUsed[id] = (q.powersUsed[id] ?? 0) + 1));
    setDialog(null);
  };

  // ---------------------------------------------------------------- touches on the field

  const press = useRef<{ x: number; y: number; id: number; lift: number; drag: boolean } | null>(null);

  const worldOf = (e: { clientX: number; clientY: number }, lift = 0) => rendRef.current!.toWorld(e.clientX, e.clientY - lift);

  const onStageDown = (e: RPointerEvent<HTMLDivElement>) => {
    unlockAudio();
    // only the first finger counts: a second one would place or select by accident
    if (!e.isPrimary) return;
    const lift = placingRef.current ? liftOf(e) : 0;
    press.current = { x: e.clientX, y: e.clientY, id: e.pointerId, lift, drag: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (placingRef.current) {
      const w = worldOf(e, lift);
      viewRef.current.ghost = ghostAt(placingRef.current, w.x, w.y);
    }
    if (trap) {
      const w = worldOf(e);
      viewRef.current.trap = w;
    }
  };

  const onStageMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    const p = press.current;
    if (placingRef.current && (p || e.pointerType === 'mouse')) {
      const w = worldOf(e, p?.lift ?? 0);
      viewRef.current.ghost = ghostAt(placingRef.current, w.x, w.y);
    }
    if (trap && (p || e.pointerType === 'mouse')) viewRef.current.trap = worldOf(e);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) p.drag = true;
  };

  const onStageUp = (e: RPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    const p = press.current;
    press.current = null;
    if (!p) return;
    const s = simRef.current!;
    if (placingRef.current) {
      const g = viewRef.current.ghost;
      if (g?.ok) tryPlace(placingRef.current, g.x, g.y);
      else if (g) play('error');
      return;
    }
    if (trap) {
      const w = worldOf(e);
      if (s.usePower(trap, w.x, w.y)) {
        const id = trap;
        update((q) => (q.powersUsed[id] = (q.powersUsed[id] ?? 0) + 1));
        setTrap(null);
        viewRef.current.trap = null;
      } else {
        play('error');
        toast('⚠️', 'Нужно поставить на дорогу');
      }
      return;
    }
    if (p.drag) return;
    const w = worldOf(e);
    const v = viewRef.current;
    if (v.aiming) {
      v.aiming.tx = w.x;
      v.aiming.ty = w.y;
      v.aiming = null;
      play('click');
      tick();
      return;
    }
    if (s.collectAt(w.x, w.y)) return;
    let best: Tower | null = null;
    let bd = Infinity;
    for (const t of s.towers) {
      if (t.summon) continue;
      for (const [x, y] of [
        [t.px, t.py],
        [t.x, t.y],
      ] as const) {
        const d = Math.hypot(x - w.x, y - w.y);
        if (d < t.size + 12 && d < bd) {
          bd = d;
          best = t;
        }
      }
    }
    select(best === v.selected ? null : best);
    if (best) play('click');
  };

  // the mouse leaving the field hides the ghost
  const onStageLeave = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && !press.current) viewRef.current.ghost = null;
  };

  // dragging a tower from the shop straight onto the field
  const tileDrag = useRef<{ id: string; x: number; y: number; drag: boolean; was: string | null } | null>(null);
  const onTileDown = (id: string, e: RPointerEvent<HTMLButtonElement>) => {
    unlockAudio();
    tileDrag.current = { id, x: e.clientX, y: e.clientY, drag: false, was: placingRef.current };
    e.currentTarget.setPointerCapture(e.pointerId);
    setInfo(id);
  };
  const onTileMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = tileDrag.current;
    if (!d) return;
    if (!d.drag && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 12) {
      d.drag = true;
      select(null);
      setPlacing(d.id);
    }
    if (!d.drag) return;
    const stage = stageRef.current!.getBoundingClientRect();
    const lift = liftOf(e);
    if (e.clientX >= stage.left && e.clientX <= stage.right && e.clientY - lift >= stage.top && e.clientY - lift <= stage.bottom) {
      const w = worldOf(e, lift);
      viewRef.current.ghost = ghostAt(d.id, w.x, w.y);
    } else viewRef.current.ghost = null;
  };
  const onTileUp = () => {
    const d = tileDrag.current;
    tileDrag.current = null;
    if (!d) return;
    if (d.drag) {
      const g = viewRef.current.ghost;
      if (g?.ok) tryPlace(d.id, g.x, g.y);
      else {
        viewRef.current.ghost = null;
        if (g) play('error');
      }
      return;
    }
    // a tap: choose the tower, then a tap on the field puts it
    if (d.was === d.id) {
      setPlacing(null);
      viewRef.current.ghost = null;
    } else {
      select(null);
      setPlacing(d.id);
    }
  };

  // keys for a keyboard on an iPad or a computer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const s = simRef.current!;
      const t = viewRef.current.selected;
      if (e.key === ' ') {
        e.preventDefault();
        startOrSpeed();
      } else if (e.key === 'Escape') {
        if (placingRef.current) {
          setPlacing(null);
          viewRef.current.ghost = null;
        } else if (t) select(null);
        else setDialog((d) => (d ? null : 'pause'));
      } else if (t && [',', '.', '/', 'б', 'ю', '.'].includes(e.key)) {
        const path = e.key === ',' || e.key === 'б' ? 0 : e.key === '.' || e.key === 'ю' ? 1 : 2;
        if (s.upgrade(t, path)) tick();
      } else if (t && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (s.sell(t)) select(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------------------------------------------------------- the interface

  const s = sim;
  const level = playerLevel(profile.xp);
  const diff = DIFFICULTIES.find((d) => d.id === s.mode.difficulty)!;
  const allAbilities = s.towers.flatMap((t) => s.abilities(t).map((ab) => ({ t, ab }))).slice(0, 12);
  const ownedPowers = POWERS.filter((w) => powerCount(profile, w.id) > 0).length;
  // the first lead, camo, M.O.A.B. and the like get a warning before their round
  const threats = useMemo(() => (s.mode.apopalypse || s.mode.sandbox ? [] : newThreats(s.round)), [s, s.round]);
  const runningLabel = s.over === 'lose' ? '✖' : !s.roundRunning && !s.mode.sandbox ? '▶' : speed === 1 ? '▶▶' : speed === 2 ? '▶▶×2' : '▶▶×3';

  return (
    <div className="bl-game">
      <div
        ref={stageRef}
        className={`bl-stage${placing || trap ? ' placing' : ''}`}
        onPointerDown={onStageDown}
        onPointerMove={onStageMove}
        onPointerUp={onStageUp}
        onPointerCancel={(e) => e.isPrimary && (press.current = null)}
        onPointerLeave={onStageLeave}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={bgRef} />
        <canvas ref={canvasRef} />
        <div className="bl-hud" onPointerDown={(e) => e.stopPropagation()}>
          <span className="bl-pill lives">❤️ {s.mode.sandbox ? '∞' : fmt(s.lives)}</span>
          <span className="bl-pill cash">
            💰 {s.mode.sandbox ? '∞' : fmt(s.cash)}
            {gain && (
              <em key={gain.id} className="bl-cash-gain">
                +${fmt(gain.amount)}
              </em>
            )}
          </span>
          <button className="bl-pill round" onClick={() => setDialog('round')}>
            Раунд {s.round > s.endRound && !s.freeplay ? s.endRound : s.round}
            {!s.freeplay && !s.mode.sandbox && <small>/{s.endRound}</small>}
          </button>
          {s.debt > 0 && <span className="bl-pill debt">Долг ${fmt(s.debt)}</span>}
          {s.boostT > 0 && <span className="bl-pill boost">⚡ {Math.ceil(s.boostT)}</span>}
        </div>
        {s.boss && (
          <div className="bl-bossbar">
            <b>👑 Блунариус · уровень {s.boss.tier}</b>
            <span>
              <i style={{ width: `${Math.max(0, (s.boss.b.hp / s.boss.max) * 100)}%` }} />
            </span>
          </div>
        )}
        <div className="bl-hud right" onPointerDown={(e) => e.stopPropagation()}>
          <span className="bl-pill mode" style={{ background: diff.color }}>
            {s.mode.sandbox ? 'Песочница' : `${diff.name} · ${s.mode.name}`}
          </span>
          <button className="bl-round-btn" onClick={() => setDialog('pause')} aria-label="Пауза">
            <i className="bl-pause-icon" />
          </button>
        </div>
        <div className="bl-abilities" onPointerDown={(e) => e.stopPropagation()}>
          {!s.mode.chimps && (
            <button className="bl-ability power" onClick={() => setDialog('powers')} title="Усиления">
              <span>🔮</span>
              {ownedPowers > 0 && <i>{ownedPowers}</i>}
            </button>
          )}
          {allAbilities.map(({ t, ab }, i) => {
            const cd = t.abilityCd[ab.id] ?? 0;
            const total = ab.cooldown * (t.stats.cooldownMul ?? 1);
            const frac = cd > 0 ? cd / total : 0;
            return (
              <button key={`${t.id}:${ab.id}:${i}`} className={`bl-ability${cd > 0 ? ' cooling' : ' ready'}`} onClick={() => useAbility(t, ab)} title={`${ab.name}: ${ab.desc}`}>
                <span>{ab.icon}</span>
                {cd > 0 && <b style={{ background: `conic-gradient(rgba(0,0,0,0.55) ${frac * 360}deg, transparent 0)` }}>{Math.ceil(cd)}</b>}
              </button>
            );
          })}
        </div>
        {!s.roundRunning && !s.over && threats.length > 0 && (
          <div className="bl-threat">
            <b>
              ⚠️ Раунд {s.round}: впервые {threats.map((f) => THREAT_NAMES[f] ?? BLOONS[f as BloonKind]?.name ?? f).join(', ')}
            </b>
            <small>{THREAT_TIPS[threats[0]!]}</small>
          </div>
        )}
        <button className={`bl-play${!s.roundRunning && !s.over ? ' idle' : ''}`} onPointerDown={(e) => e.stopPropagation()} onClick={startOrSpeed}>
          {runningLabel}
        </button>
        {(placing || trap) && (
          <div className="bl-place-hint" onPointerDown={(e) => e.stopPropagation()}>
            {trap ? 'Нажмите на дорогу' : 'Перетащите или нажмите на карту'}
            <button
              onClick={() => {
                setPlacing(null);
                setTrap(null);
                viewRef.current.ghost = null;
                viewRef.current.trap = null;
              }}
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <div className="bl-panel">
        {selected ? (
          <UpgradePanel sim={s} t={selected} onClose={() => select(null)} onAim={() => (viewRef.current.aiming = selected)} refresh={tick} />
        ) : (
          <ShopPanel
            sim={s}
            level={level}
            cat={cat}
            setCat={setCat}
            placing={placing}
            info={info}
            heroId={profile.hero}
            onDown={onTileDown}
            onMove={onTileMove}
            onUp={onTileUp}
          />
        )}
      </div>

      {dialog === 'pause' && (
        <Modal title="Пауза" onClose={() => setDialog(null)}>
          <div className="bl-col">
            <Btn kind="green" big onClick={() => setDialog(null)}>
              ▶ Продолжить
            </Btn>
            <div className="bl-row">
              <Btn kind="yellow" onClick={() => setDialog('help')}>
                ❓ Как играть
              </Btn>
              <Btn kind="grey" onClick={() => setDialog('restart')}>
                ↺ Заново
              </Btn>
              <Btn kind="red" onClick={exit}>
                ⌂ В меню
              </Btn>
            </div>
            <SettingsList />
          </div>
        </Modal>
      )}
      {dialog === 'restart' && (
        <Modal title="Начать заново?" onClose={() => setDialog('pause')}>
          <p>Текущая игра на этой карте пропадёт.</p>
          <div className="bl-row">
            <Btn kind="grey" onClick={() => setDialog('pause')}>
              Отмена
            </Btn>
            <Btn
              kind="red"
              onClick={() => {
                update((q) => (q.saves[slot] = { deleted: true, savedAt: Date.now() }));
                select(null);
                setPlacing(null);
                setDialog(null);
                setRunId((n) => n + 1);
              }}
            >
              Заново
            </Btn>
          </div>
        </Modal>
      )}
      {dialog === 'help' && (
        <Modal
          title="Как играть"
          onClose={() => {
            update((q) => (q.tutorial = 1));
            setDialog(null);
          }}
        >
          <Help />
          <Btn
            kind="green"
            big
            onClick={() => {
              update((q) => (q.tutorial = 1));
              setDialog(null);
            }}
          >
            Понятно!
          </Btn>
        </Modal>
      )}
      {dialog === 'round' && <RoundInfo sim={s} onClose={() => setDialog(null)} />}
      {dialog === 'powers' && (
        <Modal title="Усиления" onClose={() => setDialog(null)}>
          <div className="bl-powers-use">
            {POWERS.map((w) => {
              const n = powerCount(profile, w.id);
              // none left: it can be bought right here, without leaving the game
              const buy = n <= 0;
              return (
                <button
                  key={w.id}
                  className={`bl-power-use${buy ? ' buy' : ''}`}
                  disabled={buy && mm(profile) < w.price}
                  onClick={() =>
                    buy
                      ? update((q) => {
                          q.mmSpent += w.price;
                          q.powersBought[w.id] = (q.powersBought[w.id] ?? 0) + 1;
                        })
                      : usePower(w.id)
                  }
                >
                  <span>{w.icon}</span>
                  <b>{w.name}</b>
                  <small>{w.desc}</small>
                  {buy ? <em>Купить · 🐵 {w.price}</em> : <i>×{n}</i>}
                </button>
              );
            })}
          </div>
          <p className="bl-note">Обезьяньи монеты: 🐵 {fmt(mm(profile))}. Нажмите на усиление, чтобы применить его, или купите новое.</p>
        </Modal>
      )}
      {dialog === 'win' && (
        <Modal title="🎉 Победа!">
          <div className="bl-result">
            <div className="bl-medal" style={{ background: diff.color }}>
              🏅
            </div>
            <b>
              {mapById(map).name} · {diff.name} · {modeById(s.mode.id).name}
            </b>
            {reward && reward.mm > 0 && (
              <p>
                +{reward.mm} 🐵 {reward.first && !s.mode.id.startsWith('daily:') && '(первая медаль — награда вдвое!)'}
              </p>
            )}
            <p>Жизней осталось: {fmt(s.lives)}</p>
          </div>
          <div className="bl-row">
            <Btn
              kind="blue"
              onClick={() => {
                s.freeplay = true;
                s.over = null;
                setDialog(null);
                saveGame();
              }}
            >
              Свободная игра
            </Btn>
            <Btn kind="green" onClick={exit}>
              В меню
            </Btn>
          </div>
        </Modal>
      )}
      {dialog === 'lose' && (
        <Modal title="💥 Поражение">
          <div className="bl-result">
            <p>Шарики прорвались на {s.round} раунде.</p>
          </div>
          <div className="bl-row">
            {!s.mode.chimps && s.mode.difficulty !== 'impoppable' && (
              <Btn
                kind="purple"
                disabled={mm(profile) < 25}
                onClick={() => {
                  update((q) => (q.mmSpent += 25));
                  s.revive();
                  setDialog(null);
                }}
              >
                Продолжить за 🐵 25
              </Btn>
            )}
            <Btn
              kind="yellow"
              onClick={() => {
                update((q) => (q.saves[slot] = { deleted: true, savedAt: Date.now() }));
                select(null);
                setDialog(null);
                setRunId((n) => n + 1);
              }}
            >
              Заново
            </Btn>
            <Btn kind="red" onClick={exit}>
              В меню
            </Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

const pick = (s: Sim['stats']) => ({ pops: s.pops, moabPops: s.moabPops, badPops: s.badPops, cashEarned: s.cashEarned, abilities: s.abilities, powers: s.powers, towersPlaced: s.towersPlaced, paragons: s.paragons ?? 0, bosses: s.bosses ?? 0 });

// ------------------------------------------------------------------ the shop

const THREAT_NAMES: Record<string, string> = { camo: 'камуфляж', regrow: 'растущие шарики', fort: 'бронированные шарики' };
/** what to do about it, in a line */
const THREAT_TIPS: Record<string, string> = {
  regrow: 'Они отращивают слои обратно — лопайте их быстро и целиком',
  camo: 'Их видят только ниндзя, обезьяны с улучшением зрения и те, что рядом с радаром деревни',
  purple: 'Не боятся магии, огня, энергии и плазмы — нужны дротики, гвозди или бомбы',
  lead: 'Острое их не берёт — нужны бомбы, магия, огонь или улучшения против свинца',
  ceramic: 'Прочные: 10 слоёв, а внутри по два радужных — нужен большой урон',
  moab: '200 прочности и 4 керамических внутри — нужен урон по дирижаблям',
  fort: 'Свинцовые, керамика и дирижабли с бронёй вдвое прочнее',
  bfb: '700 прочности, медленный, а внутри четыре М.О.А.Б.',
  zomg: '4 000 прочности, внутри четыре Б.Ф.Б. — копите на сильнейшие улучшения',
  ddt: 'Быстрый, камуфляжный и свинцовый: не боится острого, взрывов и холода',
  bad: '20 000 прочности, не замедляется и не останавливается — вся мощь против него',
};

/** names that fit under a shop tile */
const SHORT: Record<string, string> = { dart: 'Дротики', ice: 'Ледяная', super: 'Супер', farm: 'Ферма', village: 'Деревня' };

function ShopPanel({
  sim,
  level,
  cat,
  setCat,
  placing,
  info,
  heroId,
  onDown,
  onMove,
  onUp,
}: {
  sim: Sim;
  level: number;
  cat: Category | 'all';
  setCat: (c: Category | 'all') => void;
  placing: string | null;
  info: string | null;
  heroId: string;
  onDown: (id: string, e: RPointerEvent<HTMLButtonElement>) => void;
  onMove: (e: RPointerEvent<HTMLButtonElement>) => void;
  onUp: () => void;
}) {
  const hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0]!;
  const heroId2 = sim.heroId ?? hero.id;
  const heroDef = HEROES.find((h) => h.id === heroId2) ?? hero;
  // a daily challenge shows only its own towers
  const list = TOWERS.filter((t) => (cat === 'all' || t.cat === cat) && (!sim.mode.towers || sim.mode.towers.includes(t.id)));
  const shown = info ?? placing;
  const infoDef: TowerDef | undefined = TOWERS.find((t) => t.id === shown);
  const infoHero = shown?.startsWith('hero:') ? heroDef : undefined;
  const tile = (id: string, icon: string, name: string, cost: number, locked: string | null, water?: boolean) => {
    const poor = !sim.mode.sandbox && sim.cash < cost;
    return (
      <button
        key={id}
        className={`bl-tile${placing === id ? ' on' : ''}${poor ? ' poor' : ''}${locked ? ' locked' : ''}`}
        onPointerDown={(e) => !locked && onDown(id, e)}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        title={name}
      >
        <img src={icon} alt="" draggable={false} />
        <span className="bl-tile-name">{SHORT[id] ?? name.split(' ')[0]}</span>
        {!sim.mode.sandbox || locked ? <small>{locked ?? `$${fmt(cost)}`}</small> : null}
        {water && <i className="bl-tile-water">💧</i>}
      </button>
    );
  };
  return (
    <div className="bl-shop-panel">
      <div className="bl-cats">
        {(['all', 'primary', 'military', 'magic', 'support'] as const).map((c) => (
          <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
            {c === 'all' ? 'Все' : CATEGORY_NAMES[c]}
          </button>
        ))}
      </div>
      <div className="bl-tiles">
        {!sim.hasHero && tile(`hero:${heroDef.id}`, towerIcon(heroDef.id), heroDef.name, sim.heroCost(heroDef), null)}
        {list.map((t) => {
          // challenges bring their own towers, whatever the player's level
          const lockedLevel = !sim.mode.sandbox && !sim.mode.towers && level < t.unlock ? `🔒 ур. ${t.unlock}` : null;
          const notAllowed = !sim.allowed(t) ? '🚫' : t.water && !sim.map.water.length ? '🚫 нет воды' : null;
          return tile(t.id, towerIcon(t.id), t.name, sim.towerCost(t), lockedLevel ?? notAllowed, t.water);
        })}
      </div>
      <div className="bl-info">
        {infoDef ? (
          <>
            <b>{infoDef.name}</b>
            <small>{infoDef.desc}</small>
            {level < infoDef.unlock && !sim.mode.sandbox && !sim.mode.towers && <small className="warn">Откроется на {infoDef.unlock} уровне</small>}
            {!sim.allowed(infoDef) && <small className="warn">Недоступно в этом режиме</small>}
          </>
        ) : infoHero ? (
          <>
            <b>
              {infoHero.name} — {infoHero.title}
            </b>
            <small>{infoHero.desc}</small>
          </>
        ) : (
          <small>Перетащите обезьяну на карту или нажмите на неё, а затем на место на карте.</small>
        )}
      </div>
      {sim.mode.sandbox && <SandboxBox sim={sim} />}
    </div>
  );
}

function SandboxBox({ sim }: { sim: Sim }) {
  const [flags, setFlags] = useState({ camo: false, regrow: false, fort: false });
  const [count, setCount] = useState(10);
  return (
    <div className="bl-sandbox">
      <div className="bl-sandbox-flags">
        {(
          [
            ['camo', 'Камуфляж'],
            ['regrow', 'Рост'],
            ['fort', 'Броня'],
          ] as const
        ).map(([k, n]) => (
          <button key={k} className={flags[k] ? 'on' : ''} onClick={() => setFlags({ ...flags, [k]: !flags[k] })}>
            {n}
          </button>
        ))}
        <select value={count} onChange={(e) => setCount(Number(e.target.value))}>
          {[1, 5, 10, 25, 50, 100].map((n) => (
            <option key={n} value={n}>
              ×{n}
            </option>
          ))}
        </select>
      </div>
      <div className="bl-sandbox-bloons">
        {BLOON_ORDER.map((k) => (
          <button key={k} onClick={() => sim.sendBloons(k as BloonKind, count, flags)} title={BLOONS[k].name}>
            <img src={bloonIcon(k, flags.camo, flags.regrow, flags.fort, 30)} alt="" draggable={false} />
          </button>
        ))}
      </div>
      <Btn kind="red" onClick={() => (sim.bloons = [])}>
        Убрать все шарики
      </Btn>
    </div>
  );
}

// ------------------------------------------------------------------ upgrades

function UpgradePanel({ sim, t, onClose, onAim, refresh }: { sim: Sim; t: Tower; onClose: () => void; onAim: () => void; refresh: () => void }) {
  const def = t.def;
  const hero = t.hero;
  const name = def?.name ?? hero?.name ?? '';
  const abilities = sim.abilities(t);
  const targets = t.stats.attacks.some((a) => a.mode === 'aim' || a.mode === 'hit' || a.mode === 'chain' || a.mode === 'beam' || a.mode === 'mortar' || a.mode === 'zone') || t.stats.fly === 'heli';
  const isMortar = t.stats.attacks.some((a) => a.mode === 'mortar' && a.id === 'shell');
  return (
    <div className="bl-upgrades">
      <div className="bl-up-head">
        <img src={towerIcon(def?.id ?? hero!.id, t.up, 64)} alt="" draggable={false} />
        <div>
          <b>{name}</b>
          <small>
            Лопнуто: {fmt(t.pops)}
            {t.earned > 0 && ` · Принесла: $${fmt(t.earned)}`}
          </small>
          {hero && (
            <small>
              Уровень {t.level}
              {t.level < 20 && ` · опыт ${fmt(t.xp)} / ${fmt(heroXpFor(t.level + 1))}`}
            </small>
          )}
        </div>
        <button className="bl-x" onClick={onClose} aria-label="Закрыть">
          ✕
        </button>
      </div>
      {targets && (
        <div className="bl-prio">
          {PRIORITIES.map((p) => (
            <button
              key={p.id}
              className={t.priority === p.id ? 'on' : ''}
              onClick={() => {
                t.priority = p.id;
                refresh();
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      {isMortar && (
        <div className="bl-row tight">
          <Btn kind="yellow" onClick={onAim}>
            🎯 Задать цель
          </Btn>
          {t.tx !== null && (
            <Btn
              kind="grey"
              onClick={() => {
                t.tx = null;
                t.ty = null;
                refresh();
              }}
            >
              Авто
            </Btn>
          )}
        </div>
      )}
      <TowerNumbers t={t} />
      {def && PARAGONS[def.id] && (t.paragon > 0 || t.up.includes(5)) && <ParagonBox sim={sim} t={t} refresh={refresh} />}
      {def && !t.paragon && (
        <div className="bl-paths">
          {[0, 1, 2].map((p) => {
            const tier = t.up[p]!;
            const st = sim.upgradeState(t, p);
            const next = tier < 5 ? def.paths[p]![tier]! : null;
            const have = tier > 0 ? def.paths[p]![tier - 1]! : null;
            return (
              <div key={p} className={`bl-path ${st.state}`}>
                <div className="bl-pips" style={{ color: PATH_COLORS[p] }}>
                  {[1, 2, 3, 4, 5].map((k) => (
                    <i key={k} className={k <= tier ? 'on' : ''} />
                  ))}
                </div>
                {have && <small className="bl-have">✓ {have.name}</small>}
                {next ? (
                  <button
                    className="bl-up-btn"
                    disabled={st.state !== 'ok'}
                    onClick={() => {
                      unlockAudio();
                      if (sim.upgrade(t, p)) refresh();
                    }}
                  >
                    <img src={towerIcon(def.id, t.up.map((v, i) => (i === p ? v + 1 : v)), 40)} alt="" draggable={false} />
                    <span>
                      <b>{next.name}</b>
                      <small>{st.state === 'locked' ? 'Закрыто: улучшать можно две ветки, и только одну выше 2-го уровня' : next.desc}</small>
                    </span>
                    <i>
                      {st.state === 'locked' ? '🔒' : sim.mode.sandbox ? '✓' : `$${fmt(st.cost)}`}
                      {st.state === 'cash' && !sim.mode.sandbox && <em>ещё ${fmt(Math.ceil(st.cost - sim.cash))}</em>}
                    </i>
                  </button>
                ) : (
                  <div className="bl-up-max">МАКС</div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {hero && t.level < 20 && (
        <Btn kind="purple" disabled={!sim.mode.sandbox && sim.cash < sim.heroLevelCost(t)} onClick={() => sim.buyHeroLevel(t) && refresh()}>
          ⬆ Уровень {t.level + 1} за ${fmt(sim.heroLevelCost(t))}
        </Btn>
      )}
      {hero && (
        <div className="bl-hero-next">
          {hero.levels.slice(t.level - 1, t.level + 2).map((l, i) => (
            <small key={i} className={i === 0 ? 'now' : ''}>
              {t.level + i}: {l}
            </small>
          ))}
        </div>
      )}
      {abilities.length > 0 && (
        <div className="bl-up-abilities">
          {abilities.map((ab) => {
            const cd = t.abilityCd[ab.id] ?? 0;
            return (
              <button key={ab.id} disabled={cd > 0} onClick={() => sim.useAbility(t, ab) && refresh()}>
                <span>{ab.icon}</span>
                <b>{ab.name}</b>
                <small>{cd > 0 ? `${Math.ceil(cd)} с` : ab.desc}</small>
              </button>
            );
          })}
        </div>
      )}
      {t.bank > 0 && (
        <Btn kind="green" onClick={() => (sim.collectBank(t), refresh())}>
          🏦 Забрать ${fmt(t.bank)}
        </Btn>
      )}
      {!sim.mode.chimps && (
        <Btn
          kind="red"
          onClick={() => {
            if (sim.sell(t)) onClose();
          }}
        >
          Продать за ${fmt(sim.sellValue(t))}
        </Btn>
      )}
      <small className="bl-keys">Клавиши: , . / — улучшения, Delete — продать</small>
    </div>
  );
}

/** the main numbers of the first attack: what an upgrade changes */
function TowerNumbers({ t }: { t: Tower }) {
  const a = t.stats.attacks[0];
  if (!a) return null;
  const rate = a.rate * t.mod.rate;
  const range = Number.isFinite(a.range ?? t.stats.range) ? Math.round((a.range ?? t.stats.range) * t.mod.range) : '∞';
  const dmg = a.proj.blast ? a.proj.blast.damage : a.proj.damage;
  const pierce = (a.proj.blast ? a.proj.blast.pierce : a.proj.pierce) + t.mod.pierce;
  return (
    <div className="bl-numbers">
      <span title="Урон">⚔️ {+(dmg + t.mod.damage).toFixed(1)}</span>
      <span title="Пробивание">🎯 {Math.round(pierce)}</span>
      <span title="Атак в секунду">⏱ {(1 / rate).toFixed(rate < 0.1 ? 0 : 1)}/с</span>
      <span title="Дальность">📏 {range}</span>
      {(t.stats.camo || t.mod.camo) && <span title="Видит камуфляж">👁</span>}
    </div>
  );
}

function ParagonBox({ sim, t, refresh }: { sim: Sim; t: Tower; refresh: () => void }) {
  const pd = PARAGONS[t.def!.id]!;
  if (t.paragon) {
    return (
      <div className="bl-paragon have">
        <b>✦ {pd.name}</b>
        <small>{pd.desc}</small>
        <small>Степень: {t.paragon} из 100</small>
      </div>
    );
  }
  const st = sim.paragonState(t);
  if (st.state === 'none') return null;
  const names = ['первой', 'второй', 'третьей'];
  return (
    <div className="bl-paragon">
      <b>✦ Парагон: {pd.name}</b>
      <small>{pd.desc}</small>
      {st.state === 'need' ? (
        <small className="warn">Нужен 5-й уровень в {st.missing.map((m) => names[m]).join(' и ')} ветке (у других обезьян этого вида)</small>
      ) : (
        <small>Все обезьяны этого вида сольются в одну. Степень: {st.degree} (растёт от денег, вложенных в них)</small>
      )}
      <Btn kind="yellow" disabled={st.state !== 'ok'} onClick={() => sim.buyParagon(t) && refresh()}>
        Создать за ${fmt(st.cost)}
      </Btn>
    </div>
  );
}

// ------------------------------------------------------------------ dialogs

function RoundInfo({ sim, onClose }: { sim: Sim; onClose: () => void }) {
  const r = sim.round;
  const rows = [r, r + 1, r + 2].map((n) => ({ n, list: roundPreview(n) }));
  return (
    <Modal title="Ближайшие раунды" onClose={onClose}>
      {rows.map(({ n, list }) => (
        <div key={n} className="bl-round-row">
          <b>Раунд {n}</b>
          <div>
            {list.map((g, i) => (
              <span key={i} className="bl-round-bloon">
                <img src={bloonIcon(g.kind, g.camo, g.regrow, g.fort, 28)} alt="" draggable={false} />×{g.count}
              </span>
            ))}
          </div>
        </div>
      ))}
      <p className="bl-note">
        🟩 камуфляж видят не все, 💗 растущие восстанавливаются, 🔩 укреплённые прочнее.
      </p>
    </Modal>
  );
}

function Help() {
  return (
    <ul className="bl-help">
      <li>
        <b>Ставьте обезьян:</b> перетащите обезьяну из панели на карту, или нажмите на неё, а потом на место на карте.
      </li>
      <li>
        <b>Кнопка ▶</b> запускает раунд, а во время раунда меняет скорость: ×1, ×2, ×3.
      </li>
      <li>
        <b>Улучшения:</b> нажмите на обезьяну. У каждой три ветки по 5 уровней: одну можно прокачать до конца, вторую — до 2-го уровня.
      </li>
      <li>
        <b>Шарики бывают разными:</b> свинцовые не лопаются от острого, чёрные не боятся взрывов, белые и зебры — холода, фиолетовые — магии и огня. Камуфляжные видны не всем.
      </li>
      <li>
        <b>Дирижабли</b> М.О.А.Б., Б.Ф.Б., З.О.М.Г., Д.Д.Т. и Б.А.Д. очень прочные и внутри полны шариков.
      </li>
      <li>
        <b>Бананы</b> с ферм — это деньги. Нажимайте на них или включите автосбор в настройках.
      </li>
      <li>
        <b>Способности</b> мощных улучшений и <b>усиления</b> 🔮 — кнопки внизу слева. Закончившееся усиление можно купить прямо в игре.
      </li>
      <li>
        <b>Герой</b> растёт с каждым раундом, а уровни можно и купить в его панели. На 3-м и 10-м уровнях у него появляются способности.
      </li>
      <li>
        <b>Парагон:</b> когда у обезьян одного вида есть все три пятых уровня, в панели появится кнопка — все такие обезьяны сольются в одну сверхмощную.
      </li>
      <li>
        <b>Игра сохраняется</b> в начале каждого раунда: можно выйти и продолжить позже, на любом устройстве.
      </li>
    </ul>
  );
}
