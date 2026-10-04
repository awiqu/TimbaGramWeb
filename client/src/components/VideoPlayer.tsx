import { Maximize, Minimize, Pause, PictureInPicture2, Play, RotateCcw, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../strings';

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const PREF_KEY = 'tg_player';
const HIDE_AFTER = 2800;
const SKIP = 10;

interface PlayerPrefs {
  volume?: number;
  muted?: boolean;
  rate?: number;
}

function loadPrefs(): PlayerPrefs {
  try {
    return JSON.parse(localStorage.getItem(PREF_KEY) || '{}') as PlayerPrefs;
  } catch {
    return {};
  }
}

function savePrefs(p: PlayerPrefs) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* private mode */
  }
}

function clock(sec: number) {
  const s = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * A video player with its own controls: a seek bar that follows the finger, tap to show or hide the
 * controls, double tap on the sides to jump ±10 s, speed, volume, picture-in-picture and full screen.
 */
export default function VideoPlayer({
  src,
  poster,
  durationHint,
  autoPlay = true,
  onUiChange,
}: {
  src: string;
  poster?: string;
  /** the length from the file record, for videos whose container does not carry it */
  durationHint?: number | null;
  autoPlay?: boolean;
  /** the controls appeared or hid — the page around the player follows */
  onUiChange?: (visible: boolean) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const timeEl = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef({ t: 0, x: 0 });
  const down = useRef<{ x: number; y: number } | null>(null);
  const scrubbing = useRef(false);
  const raf = useRef(0);
  const prefs = useRef(loadPrefs());

  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  // true only while a started video stalls: iOS loads nothing before the first play, so "loading" must not be the start state
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(!!prefs.current.muted);
  const [volume, setVolume] = useState(prefs.current.volume ?? 1);
  const [rate, setRate] = useState(prefs.current.rate ?? 1);
  const [rateOpen, setRateOpen] = useState(false);
  const [ui, setUi] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [skip, setSkip] = useState<{ side: 'back' | 'fwd'; n: number } | null>(null);
  const [hint, setHint] = useState<{ x: number; time: number } | null>(null);

  const canFullscreen = typeof document !== 'undefined' && (document.fullscreenEnabled || 'webkitEnterFullscreen' in HTMLVideoElement.prototype);
  const canPip = typeof document !== 'undefined' && !!document.pictureInPictureEnabled;

  const length = useCallback(() => {
    const d = video.current?.duration;
    return d && Number.isFinite(d) && d > 0 ? d : durationHint || 0;
  }, [durationHint]);

  // the bar and the time are written straight to the DOM: they change every frame
  const sync = useCallback(() => {
    const v = video.current;
    const r = root.current;
    if (!v || !r) return;
    const d = length();
    const cur = v.currentTime;
    r.style.setProperty('--p', `${d ? Math.min(1, cur / d) * 100 : 0}%`);
    let buf = 0;
    for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= cur + 0.5) buf = Math.max(buf, v.buffered.end(i));
    r.style.setProperty('--b', `${d ? Math.min(1, buf / d) * 100 : 0}%`);
    if (timeEl.current) timeEl.current.textContent = `${clock(cur)} / ${clock(d)}`;
  }, [length]);

  useEffect(() => {
    const loop = () => {
      sync();
      raf.current = requestAnimationFrame(loop);
    };
    if (playing && !scrubbing.current) raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [playing, sync]);

  const showUi = useCallback((visible: boolean) => setUi(visible), []);

  // the page around the player shows its bars together with the controls (always while paused)
  const uiVisible = ui || !playing;
  const uiCb = useRef(onUiChange);
  uiCb.current = onUiChange;
  useEffect(() => uiCb.current?.(uiVisible), [uiVisible]);

  // the controls fade out a moment after the last touch while the video plays
  const poke = useCallback(() => {
    showUi(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const v = video.current;
      if (v && !v.paused && !scrubbing.current) {
        setRateOpen(false);
        showUi(false);
      }
    }, HIDE_AFTER);
  }, [showUi]);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (tapTimer.current) clearTimeout(tapTimer.current);
    },
    [],
  );

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    v.playbackRate = rate;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (v.paused || v.ended) {
      if (v.ended) v.currentTime = 0;
      void v.play().catch(() => {
        setPlaying(false);
        setWaiting(false);
      });
    } else v.pause();
  }, []);

  const seekBy = useCallback(
    (delta: number) => {
      const v = video.current;
      if (!v) return;
      const d = length();
      v.currentTime = Math.max(0, Math.min(d || v.currentTime + delta, v.currentTime + delta));
      setEnded(false);
      sync();
    },
    [length, sync],
  );

  const changeVolume = useCallback((v: number, m = v === 0) => {
    const el = video.current;
    const vol = Math.max(0, Math.min(1, v));
    if (el) {
      el.volume = vol;
      el.muted = m;
    }
    setVolume(vol);
    setMuted(m);
    prefs.current = { ...prefs.current, volume: vol, muted: m };
    savePrefs(prefs.current);
  }, []);

  const toggleMute = useCallback(() => {
    const el = video.current;
    const next = !(el?.muted ?? muted);
    // unmuting a video that was muted at zero volume should be audible
    if (!next && volume === 0) changeVolume(0.6, false);
    else changeVolume(volume, next);
  }, [changeVolume, muted, volume]);

  const pickRate = (r: number) => {
    if (video.current) video.current.playbackRate = r;
    setRate(r);
    setRateOpen(false);
    prefs.current = { ...prefs.current, rate: r };
    savePrefs(prefs.current);
    poke();
  };

  const toggleFullscreen = useCallback(() => {
    const r = root.current;
    const v = video.current as WebkitVideo | null;
    if (!r || !v) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (r.requestFullscreen) void r.requestFullscreen().catch(() => v.webkitEnterFullscreen?.());
    else v.webkitEnterFullscreen?.();
  }, []);

  const togglePip = async () => {
    const v = video.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      /* not allowed right now */
    }
  };

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // keyboard: space / K, J and L jump, M, F, arrows up and down for the volume (left and right belong to the gallery)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') toggle();
      else if (k === 'j') seekBy(-SKIP);
      else if (k === 'l') seekBy(SKIP);
      else if (k === 'm') toggleMute();
      else if (k === 'f') toggleFullscreen();
      else if (e.key === 'ArrowUp') changeVolume((muted ? 0 : volume) + 0.1, false);
      else if (e.key === 'ArrowDown') changeVolume((muted ? 0 : volume) - 0.1, false);
      else return;
      e.preventDefault();
      poke();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle, seekBy, toggleMute, toggleFullscreen, changeVolume, muted, volume, poke]);

  // ---------- seek bar ----------
  const ratioAt = (clientX: number) => {
    const rect = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };
  const scrubTo = (clientX: number) => {
    const v = video.current;
    if (!v) return;
    const d = length();
    if (!d) return;
    v.currentTime = ratioAt(clientX) * d;
    setEnded(false);
    sync();
  };

  // ---------- the picture: taps ----------
  const onSurfaceDown = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY };
  };
  const onSurfaceUp = (e: React.PointerEvent) => {
    const start = down.current;
    down.current = null;
    // a swipe of the gallery is not a tap
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const now = Date.now();

    if (e.pointerType === 'mouse') {
      // click = play or pause, double click = full screen
      if (now - lastTap.current.t < 300) {
        if (tapTimer.current) clearTimeout(tapTimer.current);
        lastTap.current.t = 0;
        toggleFullscreen();
        return;
      }
      lastTap.current = { t: now, x };
      tapTimer.current = setTimeout(() => {
        toggle();
        poke();
      }, 220);
      return;
    }

    // touch: a double tap on a side jumps, one tap shows or hides the controls
    const prev = lastTap.current;
    if (now - prev.t < 300 && Math.abs(x - prev.x) < 0.25 && (x < 0.38 || x > 0.62)) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      lastTap.current = { t: 0, x };
      const side = x < 0.5 ? 'back' : 'fwd';
      seekBy(side === 'back' ? -SKIP : SKIP);
      setSkip((s) => ({ side, n: s && s.side === side && now - lastTap.current.t < 900 ? s.n + 1 : 1 }));
      poke();
      return;
    }
    lastTap.current = { t: now, x };
    tapTimer.current = setTimeout(() => {
      const v = video.current;
      if (v?.paused) {
        // a tap on a stopped video starts it
        toggle();
        poke();
      } else if (ui) {
        setRateOpen(false);
        showUi(false);
      } else poke();
    }, 240);
  };

  const showCenter = !playing && !failed;
  const VolIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      ref={root}
      className={`vp${uiVisible ? ' ui' : ''}${fullscreen ? ' fs' : ''}`}
      onPointerMove={(e) => e.pointerType === 'mouse' && poke()}
      onPointerLeave={(e) => e.pointerType === 'mouse' && playing && !rateOpen && showUi(false)}
    >
      <video
        ref={video}
        className="vp-video"
        src={src}
        poster={poster}
        autoPlay={autoPlay}
        playsInline
        preload="auto"
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
          poke();
        }}
        onPause={() => {
          setPlaying(false);
          setWaiting(false);
          sync();
          showUi(true);
        }}
        onPlaying={() => setWaiting(false)}
        onWaiting={() => setWaiting(true)}
        onCanPlay={() => setWaiting(false)}
        onSeeking={() => setWaiting(!video.current?.paused)}
        onSeeked={() => {
          setWaiting(false);
          sync();
        }}
        onEnded={() => {
          setEnded(true);
          setPlaying(false);
          sync();
          showUi(true);
        }}
        onLoadedMetadata={sync}
        onDurationChange={sync}
        onTimeUpdate={() => !playing && sync()}
        onProgress={sync}
        onError={() => {
          setFailed(true);
          setWaiting(false);
        }}
        onVolumeChange={(e) => {
          setMuted(e.currentTarget.muted);
          setVolume(e.currentTarget.volume);
        }}
      />

      {/* catches the taps: the video itself never receives them, so the browser draws no controls of its own */}
      <div className="vp-surface" onPointerDown={onSurfaceDown} onPointerUp={onSurfaceUp} />

      {skip && (
        <div key={`${skip.side}${skip.n}`} className={`vp-skip ${skip.side}`} onAnimationEnd={() => setSkip(null)}>
          <span>{skip.side === 'back' ? '«' : '»'}</span>
          <b>{skip.n * SKIP} {t.viewer.sec}</b>
        </div>
      )}

      {waiting && playing && !failed && <div className="vp-wait" />}
      {failed && <div className="vp-fail">{t.viewer.videoFailed}</div>}
      <div className={`vp-center${showCenter ? ' on' : ''}`}>
        <button
          type="button"
          tabIndex={-1}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            toggle();
            poke();
          }}
          aria-label={ended ? t.viewer.replay : t.viewer.play}
        >
          {ended ? <RotateCcw size={30} /> : <Play size={32} fill="currentColor" />}
        </button>
      </div>

      <div className="vp-controls" onPointerDown={(e) => e.stopPropagation()} onPointerMove={() => poke()}>
        <div
          ref={bar}
          className="vp-seek"
          role="slider"
          aria-label={t.viewer.seek}
          aria-valuemin={0}
          aria-valuemax={Math.round(length())}
          onPointerDown={(e) => {
            scrubbing.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            scrubTo(e.clientX);
            setHint({ x: ratioAt(e.clientX), time: ratioAt(e.clientX) * length() });
          }}
          onPointerMove={(e) => {
            const r = ratioAt(e.clientX);
            if (scrubbing.current) scrubTo(e.clientX);
            if (scrubbing.current || e.pointerType === 'mouse') setHint({ x: r, time: r * length() });
          }}
          onPointerUp={() => {
            scrubbing.current = false;
            setHint(null);
            poke();
          }}
          onPointerCancel={() => {
            scrubbing.current = false;
            setHint(null);
          }}
          onPointerLeave={() => !scrubbing.current && setHint(null)}
        >
          <div className="vp-track">
            <i className="vp-buf" />
            <i className="vp-fill" />
          </div>
          <i className="vp-thumb" />
          {hint && (
            <span className="vp-tip" style={{ ['--x' as string]: `${hint.x * 100}%` }}>
              {clock(hint.time)}
            </span>
          )}
        </div>

        <div className="vp-row">
          <button type="button" tabIndex={-1} className="vp-btn" onClick={toggle} aria-label={playing ? t.viewer.pause : t.viewer.play}>
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <div className="vp-vol">
            <button type="button" tabIndex={-1} className="vp-btn" onClick={toggleMute} aria-label={muted ? t.viewer.unmute : t.viewer.mute}>
              <VolIcon size={21} />
            </button>
            <input
              type="range"
              className="vp-range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              style={{ ['--v' as string]: `${(muted ? 0 : volume) * 100}%` }}
              onChange={(e) => changeVolume(Number(e.target.value))}
              aria-label={t.viewer.volume}
              tabIndex={-1}
            />
          </div>
          <span ref={timeEl} className="vp-time">
            0:00 / {clock(length())}
          </span>
          <span className="vp-gap" />
          <div className="vp-rate">
            <button
              type="button"
              tabIndex={-1}
              className={`vp-btn text${rateOpen ? ' on' : ''}`}
              onClick={() => {
                setRateOpen((o) => !o);
                poke();
              }}
              aria-label={t.viewer.speed}
            >
              {rate}×
            </button>
            {rateOpen && (
              <div className="vp-menu">
                {RATES.map((r) => (
                  <button key={r} type="button" tabIndex={-1} className={r === rate ? 'on' : ''} onClick={() => pickRate(r)}>
                    {r === 1 ? t.viewer.normalSpeed : `${r}×`}
                  </button>
                ))}
              </div>
            )}
          </div>
          {canPip && (
            <button type="button" tabIndex={-1} className="vp-btn" onClick={togglePip} aria-label={t.viewer.pip}>
              <PictureInPicture2 size={20} />
            </button>
          )}
          {canFullscreen && (
            <button type="button" tabIndex={-1} className="vp-btn" onClick={toggleFullscreen} aria-label={fullscreen ? t.viewer.exitFullscreen : t.viewer.fullscreen}>
              {fullscreen ? <Minimize size={21} /> : <Maximize size={21} />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
