import type { FileDTO } from '@timba/shared';
import { ROUND_MAX_SECONDS, VOICE_MAX_SECONDS, WAVEFORM_BARS } from '@timba/shared';
import { Lock, Pause, Play, Trash2, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fileUrl } from '../lib/api';
import { duration as fmtDuration } from '../lib/format';
import { toast, useStore } from '../store';
import { t } from '../strings';

export type RecordKind = 'voice' | 'round';

export interface Recording {
  kind: RecordKind;
  file: File;
  duration: number;
  waveform?: number[];
  size?: number;
}

const pick = (types: string[]) => types.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';

export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/** Squash the level samples collected while recording into WAVEFORM_BARS values 0..31. */
function toWaveform(levels: number[]): number[] {
  if (!levels.length) return Array(WAVEFORM_BARS).fill(0);
  const out: number[] = [];
  for (let i = 0; i < WAVEFORM_BARS; i++) {
    const from = Math.floor((i * levels.length) / WAVEFORM_BARS);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / WAVEFORM_BARS));
    const slice = levels.slice(from, to);
    out.push(Math.max(...slice));
  }
  const max = Math.max(...out, 0.01);
  return out.map((v) => Math.round((v / max) * 31));
}

/**
 * Records a voice note or a video circle. Like Telegram: hold the button to record and release
 * to send, slide up to lock, slide left to cancel; a short tap switches between voice and video.
 */
export function useRecorder(onDone: (r: Recording) => void) {
  const [state, setState] = useState<{ kind: RecordKind; startedAt: number; locked: boolean } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const rec = useRef<{
    recorder: MediaRecorder;
    stream: MediaStream;
    chunks: Blob[];
    levels: number[];
    audio: AudioContext;
    timer: ReturnType<typeof setInterval>;
    cancelled: boolean;
    kind: RecordKind;
    startedAt: number;
  } | null>(null);

  function cleanup() {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((tr) => tr.stop());
    void r.audio.close().catch(() => {});
    rec.current = null;
    setStream(null);
    setState(null);
    setElapsed(0);
    setLevel(0);
  }

  /** the button was released while the browser was still asking for the microphone */
  const starting = useRef(false);
  const releasedEarly = useRef(false);

  async function start(kind: RecordKind) {
    if (rec.current || starting.current) return;
    if (!canRecord()) {
      const secure = useStore.getState().status?.publicUrl;
      toast(secure && !window.isSecureContext ? t.voice.needHttpsAt(secure) : t.voice.needHttps, 'error');
      return;
    }
    let media: MediaStream;
    starting.current = true;
    releasedEarly.current = false;
    try {
      media = await navigator.mediaDevices.getUserMedia(
        kind === 'voice'
          ? { audio: { echoCancellation: true, noiseSuppression: true } }
          : { audio: true, video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 }, aspectRatio: 1 } },
      );
    } catch {
      starting.current = false;
      toast(kind === 'voice' ? t.voice.noMic : t.voice.noCamera, 'error');
      return;
    }
    starting.current = false;
    if (releasedEarly.current) {
      // let go (or cancelled) before recording began: nothing to send, and nothing may keep running
      releasedEarly.current = false;
      media.getTracks().forEach((tr) => tr.stop());
      return;
    }
    const mimeType =
      kind === 'voice'
        ? pick(['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'])
        : pick(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']);
    const recorder = new MediaRecorder(media, mimeType ? { mimeType } : undefined);
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    audio.createMediaStreamSource(media).connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    const startedAt = Date.now();
    const r = {
      recorder,
      stream: media,
      chunks: [] as Blob[],
      levels: [] as number[],
      audio,
      cancelled: false,
      kind,
      startedAt,
      timer: setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        r.levels.push(rms);
        setLevel(rms);
        const secs = (Date.now() - startedAt) / 1000;
        setElapsed(secs);
        if (secs >= (kind === 'voice' ? VOICE_MAX_SECONDS : ROUND_MAX_SECONDS)) stop(true);
      }, 60),
    };
    rec.current = r;
    recorder.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    recorder.onstop = () => {
      const secs = (Date.now() - r.startedAt) / 1000;
      const type = (recorder.mimeType || mimeType || (kind === 'voice' ? 'audio/webm' : 'video/webm')).split(';')[0]!;
      const ext = type.includes('mp4') ? (kind === 'voice' ? 'm4a' : 'mp4') : type.includes('ogg') ? 'ogg' : 'webm';
      const blob = new Blob(r.chunks, { type });
      const levels = r.levels;
      const cancelled = r.cancelled;
      cleanup();
      if (cancelled || secs < 0.7 || !blob.size) return;
      done.current({
        kind,
        file: new File([blob], `${kind === 'voice' ? 'voice' : 'video'}-${Date.now()}.${ext}`, { type }),
        duration: Math.round(secs * 10) / 10,
        waveform: kind === 'voice' ? toWaveform(levels) : undefined,
        size: kind === 'round' ? (media.getVideoTracks()[0]?.getSettings().width ?? 480) : undefined,
      });
    };
    recorder.start(250);
    setStream(media);
    setState({ kind, startedAt, locked: false });
  }

  function stop(send: boolean) {
    const r = rec.current;
    if (!r) {
      if (starting.current) releasedEarly.current = true;
      return;
    }
    r.cancelled = !send;
    if (r.recorder.state !== 'inactive') r.recorder.stop();
    else cleanup();
  }

  const lock = () => setState((s) => (s ? { ...s, locked: true } : s));

  useEffect(() => () => stop(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  return { state, elapsed, level, stream, start, stop, lock };
}

/** The mic / camera button with Telegram gestures. */
export function RecordButton({
  mode,
  onModeChange,
  recorder,
}: {
  mode: RecordKind;
  onModeChange: (m: RecordKind) => void;
  recorder: ReturnType<typeof useRecorder>;
}) {
  const press = useRef<{ x: number; y: number; at: number; started: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [drag, setDrag] = useState({ dx: 0, dy: 0 });

  const onDown = (e: React.PointerEvent) => {
    if (recorder.state?.locked) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = {
      x: e.clientX,
      y: e.clientY,
      at: Date.now(),
      started: false,
      timer: setTimeout(() => {
        p.started = true;
        void recorder.start(mode);
      }, 250),
    };
    press.current = p;
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p?.started || recorder.state?.locked) return;
    const dx = Math.min(0, e.clientX - p.x);
    const dy = Math.min(0, e.clientY - p.y);
    setDrag({ dx, dy });
    if (dy < -70) {
      recorder.lock();
      setDrag({ dx: 0, dy: 0 });
    } else if (dx < -120) {
      recorder.stop(false);
      press.current = null;
      setDrag({ dx: 0, dy: 0 });
    }
  };
  const onUp = () => {
    const p = press.current;
    press.current = null;
    setDrag({ dx: 0, dy: 0 });
    if (!p) return;
    clearTimeout(p.timer);
    if (!p.started) {
      // a tap switches between voice and video, like in Telegram
      onModeChange(mode === 'voice' ? 'round' : 'voice');
      return;
    }
    if (!recorder.state?.locked) recorder.stop(true);
  };

  const recording = !!recorder.state;
  return (
    <>
      {recording && !recorder.state!.locked && (
        <span className="record-lock" style={{ transform: `translateY(${Math.max(drag.dy, -60)}px)` }}>
          <Lock size={16} />
        </span>
      )}
      <button
        type="button"
        className={`send-btn ready record-btn${recording ? ' recording' : ''}`}
        style={recording ? { transform: `translate(${drag.dx}px, ${drag.dy}px) scale(${1.25 + recorder.level * 2})` } : undefined}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={mode === 'voice' ? t.voice.holdVoice : t.voice.holdRound}
        title={mode === 'voice' ? t.voice.holdVoice : t.voice.holdRound}
      >
        {mode === 'voice' ? <MicIcon /> : <RoundIcon />}
      </button>
    </>
  );
}

const MicIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v4" />
  </svg>
);
const RoundIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3.5" />
  </svg>
);

/** Shown instead of the text field while recording. */
export function RecordingBar({ recorder }: { recorder: ReturnType<typeof useRecorder> }) {
  const s = recorder.state!;
  return (
    <div className="recording-bar">
      <span className="rec-dot" />
      <span className="rec-time">{fmtDuration(recorder.elapsed) || '0:00'}</span>
      {s.locked ? (
        <>
          <button className="btn text small danger" onClick={() => recorder.stop(false)}>
            <Trash2 size={16} /> {t.voice.cancel}
          </button>
          <button className="btn text small" onClick={() => recorder.stop(true)}>
            {t.voice.send}
          </button>
        </>
      ) : (
        <span className="rec-hint">{t.voice.slideHint}</span>
      )}
    </div>
  );
}

/** Live circle preview while recording a video message. */
export function RoundPreview({ recorder }: { recorder: ReturnType<typeof useRecorder> }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && recorder.stream) ref.current.srcObject = recorder.stream;
  }, [recorder.stream]);
  if (recorder.state?.kind !== 'round' || !recorder.stream) return null;
  const progress = Math.min(1, recorder.elapsed / ROUND_MAX_SECONDS);
  return (
    <div className="round-preview">
      <video ref={ref} autoPlay muted playsInline />
      <ProgressCircle value={progress} size={260} />
    </div>
  );
}

function ProgressCircle({ value, size }: { value: number; size: number }) {
  const r = size / 2 - 3;
  const c = 2 * Math.PI * r;
  return (
    <svg className="round-ring" width={size} height={size}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - value)}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

// ---------- players ----------
let playing: HTMLMediaElement | null = null;
/** Only one voice note / circle plays at a time. */
function claim(el: HTMLMediaElement) {
  if (playing && playing !== el) playing.pause();
  playing = el;
}

const SPEEDS = [1, 1.5, 2];
const loadSpeed = () => {
  try {
    return Number(localStorage.getItem('voiceSpeed')) || 1;
  } catch {
    return 1;
  }
};

export function VoicePlayer({ f, mine }: { f: FileDTO; mine: boolean }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [on, setOn] = useState(false);
  const [time, setTime] = useState(0);
  const [speed, setSpeed] = useState(loadSpeed);
  const total = f.duration ?? 0;
  const bars = f.waveform ?? Array(WAVEFORM_BARS).fill(4);
  const progress = total ? Math.min(1, time / total) : 0;

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) {
      claim(a);
      a.playbackRate = speed;
      void a.play();
    } else a.pause();
  };

  return (
    <div className={`voice${mine ? ' mine' : ''}`} onClick={(e) => e.stopPropagation()}>
      <audio
        ref={audio}
        src={fileUrl(f.id)}
        preload="none"
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onEnded={(e) => {
          setOn(false);
          setTime(0);
          // the next voice message of the chat plays on by itself, like in Telegram
          const all = [...document.querySelectorAll<HTMLAudioElement>('.messages .voice audio')];
          const at = all.indexOf(e.currentTarget);
          const next = at >= 0 ? all[at + 1] : undefined;
          const voice = next?.closest('.voice');
          if (!voice) return;
          voice.querySelector<HTMLButtonElement>('.voice-play')?.click();
          voice.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
      />
      <button className="voice-play" onClick={toggle} aria-label={on ? t.voice.pause : t.voice.play}>
        {on ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
      </button>
      <div className="voice-body">
        <div
          className="voice-wave"
          onClick={(e) => {
            const a = audio.current;
            if (!a || !total) return;
            const r = e.currentTarget.getBoundingClientRect();
            a.currentTime = ((e.clientX - r.left) / r.width) * total;
            setTime(a.currentTime);
            if (a.paused) toggle();
          }}
        >
          {bars.map((v, i) => (
            <i key={i} className={i / bars.length < progress ? 'on' : ''} style={{ height: `${Math.max(12, (v / 31) * 100)}%` }} />
          ))}
        </div>
        <div className="voice-meta">
          <span>{fmtDuration(on || time ? time : total) || '0:00'}</span>
          {(on || time > 0) && (
            <button
              className="voice-speed"
              onClick={() => {
                const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
                setSpeed(next);
                if (audio.current) audio.current.playbackRate = next;
                try {
                  localStorage.setItem('voiceSpeed', String(next));
                } catch {
                  /* ignore */
                }
              }}
            >
              {speed}x
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Video circle: plays silently in a loop; a click plays it with sound from the start. */
export function RoundPlayer({ f }: { f: FileDTO }) {
  const video = useRef<HTMLVideoElement>(null);
  const [sound, setSound] = useState(false);
  const [progress, setProgress] = useState(0);

  const click = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = video.current;
    if (!v) return;
    if (!sound) {
      claim(v);
      v.muted = false;
      v.loop = false;
      v.currentTime = 0;
      void v.play();
      setSound(true);
    } else if (v.paused) {
      claim(v);
      void v.play();
    } else v.pause();
  };

  return (
    <div className={`round${sound ? ' sound' : ''}`} onClick={click}>
      <video
        ref={video}
        src={`${fileUrl(f.id)}#t=0.1`}
        muted
        loop
        autoPlay
        playsInline
        preload="metadata"
        onTimeUpdate={(e) => sound && setProgress(e.currentTarget.currentTime / (e.currentTarget.duration || f.duration || 1))}
        onEnded={(e) => {
          const v = e.currentTarget;
          v.muted = true;
          v.loop = true;
          setSound(false);
          setProgress(0);
          void v.play();
        }}
      />
      {sound && <ProgressCircle value={progress} size={240} />}
      {!sound && (
        <span className="round-badge">
          <Volume2 size={12} /> {fmtDuration(f.duration)}
        </span>
      )}
    </div>
  );
}
