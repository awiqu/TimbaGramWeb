import { Ear, Headphones, Mic, MicOff, MonitorUp, Phone, PhoneOff, SwitchCamera, Video, VideoOff, Volume2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  acceptCall,
  declineCall,
  flipCamera,
  hangup,
  screenShareSupported,
  switchOutput,
  toggleCamera,
  toggleMic,
  toggleScreen,
  useCall,
} from '../lib/call';
import { type AudioOutput, applySink, phonePair } from '../lib/speaker';
import { fullName } from '../lib/format';
import { t } from '../strings';
import { Avatar } from './ui';
import { UserName } from './UserName';

/** A ref that plays the stream in the element, also when the element mounts later. */
export const attach = (stream: MediaStream | null, sinkId?: string) => (el: HTMLMediaElement | null) => {
  if (el && sinkId !== undefined) applySink(el, sinkId);
  if (!el || el.srcObject === stream) return;
  el.srcObject = stream;
  if (stream) void el.play().catch(() => {});
};

export function Timer({ since }: { since: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(i);
  }, []);
  const s = Math.floor((Date.now() - since) / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0');
  return <>{`${h ? `${h}:` : ''}${mm}:${String(s % 60).padStart(2, '0')}`}</>;
}

/**
 * A tap anywhere on a call with video hides the header and the buttons, the next tap brings them back, so the picture
 * has the whole screen. The buttons, the small window of the own camera (it is carried, not tapped) and the other
 * controls keep their own taps. A call without a picture to look at, and a ringing one (Accept, Decline), always show everything.
 */
export function useBarsToggle(canHide: boolean) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!canHide) setShown(true);
  }, [canHide]);
  const onClick = (e: React.MouseEvent) => {
    if (!canHide || (e.target as HTMLElement).closest('button, a, input, .call-btn-wrap, .call-local')) return;
    setShown((v) => !v);
  };
  return { hidden: canHide && !shown, onClick };
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** how far the small window keeps from the edges of the screen while it is carried, px */
const EDGE = 8;
/** how far ahead a flick is looked at when the window is let go: it lands in the corner it was thrown towards */
const FLICK_MS = 160;
/** the glide into a corner, and the slide of the bottom corners when the buttons hide or come back */
const GLIDE = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), bottom 0.25s cubic-bezier(0.22, 1, 0.36, 1)';

interface Carry {
  /** where the finger touched */
  x: number;
  y: number;
  /** how far the window has been carried (kept inside the screen) */
  dx: number;
  dy: number;
  /** the room it has to move in */
  min: { dx: number; dy: number };
  max: { dx: number; dy: number };
  /** the last moves, for the speed of a flick */
  samples: { t: number; x: number; y: number }[];
  raf: number;
}

/**
 * Own camera in a small window: carry it with a finger (or the mouse) and it settles in the nearest corner, or in the one
 * it was thrown towards. The bottom corners sit above the buttons however many rows they wrap into (--call-bottom).
 *
 * While it is carried the window only moves by `transform`, once per frame, on its own layer (will-change): no layout,
 * no React render per move. On release it is put into its new corner and glides there from where it was let go.
 */
function LocalPreview({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const [corner, setCorner] = useState<Corner>('br');
  const [dragging, setDragging] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const carry = useRef<Carry | null>(null);
  // where the window was when let go: it glides from there to the new corner
  const from = useRef<DOMRect | null>(null);

  useLayoutEffect(() => {
    const node = el.current;
    const start = from.current;
    from.current = null;
    if (!node || !start) return;
    // the new corner is measured without the offset of the carrying, or the glide would start from the wrong place
    node.style.transition = 'none';
    node.style.transform = '';
    const end = node.getBoundingClientRect();
    node.style.transform = `translate3d(${start.left - end.left}px, ${start.top - end.top}px, 0)`;
    void node.offsetWidth;
    node.style.transition = GLIDE;
    node.style.transform = '';
  }, [corner]);

  useEffect(() => () => cancelAnimationFrame(carry.current?.raf ?? 0), []);

  const paint = () => {
    const c = carry.current;
    if (!c) return;
    c.raf = 0;
    if (el.current) el.current.style.transform = `translate3d(${c.dx}px, ${c.dy}px, 0)`;
  };

  const onDown = (e: React.PointerEvent) => {
    const node = el.current;
    const screen = node?.closest<HTMLElement>('.call-screen');
    if (!node || !screen || carry.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // a glide may still be running when the window is taken again: it is taken from where it is now
    const now = new DOMMatrix(getComputedStyle(node).transform);
    node.style.transition = 'none';
    node.style.transform = `translate3d(${now.m41}px, ${now.m42}px, 0)`;
    const r = node.getBoundingClientRect();
    const s = screen.getBoundingClientRect();
    carry.current = {
      x: e.clientX - now.m41,
      y: e.clientY - now.m42,
      dx: now.m41,
      dy: now.m42,
      // the room is counted from the corner the window belongs to (without the offset it has now)
      min: { dx: s.left - (r.left - now.m41) + EDGE, dy: s.top - (r.top - now.m42) + EDGE },
      max: { dx: s.right - (r.right - now.m41) - EDGE, dy: s.bottom - (r.bottom - now.m42) - EDGE },
      samples: [{ t: performance.now(), x: e.clientX, y: e.clientY }],
      raf: 0,
    };
    setDragging(true);
  };

  const onMove = (e: React.PointerEvent) => {
    const c = carry.current;
    if (!c) return;
    c.dx = Math.min(Math.max(e.clientX - c.x, c.min.dx), c.max.dx);
    c.dy = Math.min(Math.max(e.clientY - c.y, c.min.dy), c.max.dy);
    const t = performance.now();
    c.samples.push({ t, x: e.clientX, y: e.clientY });
    while (c.samples.length > 2 && t - c.samples[0]!.t > 100) c.samples.shift();
    if (!c.raf) c.raf = requestAnimationFrame(paint);
  };

  const onUp = () => {
    const node = el.current;
    const screen = node?.closest<HTMLElement>('.call-screen');
    const c = carry.current;
    carry.current = null;
    setDragging(false);
    if (!c || !node || !screen) return;
    cancelAnimationFrame(c.raf);
    node.style.transform = `translate3d(${c.dx}px, ${c.dy}px, 0)`;
    const r = node.getBoundingClientRect();
    const s = screen.getBoundingClientRect();
    // the speed of the last moments: a quick flick carries the window on towards a corner
    const a = c.samples[0]!;
    const z = c.samples[c.samples.length - 1]!;
    const dt = Math.max(1, z.t - a.t);
    const cx = r.left + r.width / 2 + ((z.x - a.x) / dt) * FLICK_MS;
    const cy = r.top + r.height / 2 + ((z.y - a.y) / dt) * FLICK_MS;
    const reserved = parseFloat(screen.style.getPropertyValue('--call-bottom')) || 0;
    // the free area is above the buttons: its middle decides top or bottom
    const midY = s.top + (s.height - reserved) / 2;
    const next: Corner = `${cy < midY ? 't' : 'b'}${cx < s.left + s.width / 2 ? 'l' : 'r'}`;
    if (next === corner) {
      // the same corner: glide back
      node.style.transition = GLIDE;
      node.style.transform = '';
    } else {
      from.current = r;
      setCorner(next);
    }
  };

  return (
    <div
      ref={el}
      className={`call-local ${corner}${dragging ? ' dragging' : ''}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      <video ref={attach(stream)} className={mirror ? 'mirror' : ''} autoPlay playsInline muted />
    </div>
  );
}

/** Full-screen call: remote video (or the avatar), own camera in the corner, four buttons. */
export default function CallScreen() {
  const c = useCall();
  const screen = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const active = c.status !== 'idle' && !!c.peer;
  const showRemote = c.status === 'active' && c.peerCamOn && !!c.remote?.getVideoTracks().length;
  const videoOn = c.camOn || c.screenOn;
  // the other person's picture fills the screen: then the header and the buttons can go (without it the header is the avatar)
  const { hidden, onClick } = useBarsToggle(c.status === 'active' && showRemote);

  // the corners of the own camera stay above the buttons, which wrap into two rows on a narrow phone;
  // with the buttons hidden the bottom corners are at the edge of the screen
  useLayoutEffect(() => {
    const s = screen.current;
    const b = buttons.current;
    if (!s || !b) return;
    const measure = () => {
      const reserved = hidden
        ? parseFloat(getComputedStyle(s).paddingBottom) - 16
        : s.getBoundingClientRect().bottom - b.getBoundingClientRect().top + 12;
      s.style.setProperty('--call-bottom', `${Math.max(0, Math.round(reserved))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(s);
    return () => ro.disconnect();
  }, [active, c.status, c.outputs.length, c.camOn, c.canFlip, hidden]);

  if (c.status === 'idle' || !c.peer) return null;
  const name = fullName(c.peer);
  const status =
    c.status === 'incoming'
      ? c.video
        ? t.call.incomingVideo
        : t.call.incoming
      : c.status === 'outgoing'
        ? t.call.calling
        : c.status === 'connecting' || !c.startedAt
          ? t.call.connecting
          : null;

  return (
    <div ref={screen} className={`call-screen${showRemote ? ' has-video' : ''}${hidden ? ' bars-hidden' : ''}`} onClick={onClick}>
      {/* sound always plays through its own element; the video element stays muted */}
      <audio ref={attach(c.remote, c.sinkId)} autoPlay />
      <video ref={attach(c.remote)} className={`call-remote${c.peerScreenOn ? ' screen' : ''}`} autoPlay playsInline muted hidden={!showRemote} />

      <div className="call-top">
        {!showRemote && <Avatar id={c.peer.id} name={name} fileId={c.peer.avatarFileId} size={120} />}
        <h2>
          <UserName user={c.peer} />
        </h2>
        <div className="call-status">
          {status ?? <Timer since={c.startedAt!} />}
          {c.status === 'active' && !c.peerMicOn && <span className="call-muted"> · {t.call.peerMuted}</span>}
        </div>
      </div>

      {videoOn && c.local && <LocalPreview stream={c.local} mirror={c.camOn && c.facing === 'user'} />}

      <div className="call-buttons" ref={buttons}>
        {c.status === 'incoming' ? (
          <>
            <CallButton label={t.call.decline} className="danger" onClick={declineCall}>
              <PhoneOff size={28} />
            </CallButton>
            <CallButton label={t.call.accept} className="accept" onClick={() => void acceptCall()}>
              {c.video ? <Video size={28} /> : <Phone size={28} />}
            </CallButton>
          </>
        ) : (
          <CallControls
            micOn={c.micOn}
            camOn={c.camOn}
            screenOn={c.screenOn}
            canFlip={c.canFlip}
            outputs={c.outputs}
            sinkId={c.sinkId}
            onMic={toggleMic}
            onCam={() => void toggleCamera()}
            onFlip={() => void flipCamera()}
            onScreen={() => void toggleScreen()}
            onOutput={switchOutput}
            onEnd={() => hangup()}
          />
        )}
      </div>
    </div>
  );
}

/** Camera, screen, sound output, microphone and hang up: the same row in one-to-one and group calls. */
export function CallControls(p: {
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  canFlip: boolean;
  outputs: AudioOutput[];
  sinkId: string;
  onMic: () => void;
  onCam: () => void;
  onFlip: () => void;
  onScreen: () => void;
  onOutput: () => void;
  onEnd: () => void;
}) {
  const pair = phonePair(p.outputs);
  const loud = pair ? p.sinkId === pair.speaker.id : false;
  return (
    <>
      {p.camOn && p.canFlip && (
        <CallButton label={t.call.flip} onClick={p.onFlip}>
          <SwitchCamera size={26} />
        </CallButton>
      )}
      {p.outputs.length > 1 && (
        <CallButton label={pair ? t.call.speaker : t.call.output} className={loud ? 'on' : ''} onClick={p.onOutput}>
          {pair ? loud ? <Volume2 size={26} /> : <Ear size={26} /> : <Headphones size={26} />}
        </CallButton>
      )}
      <CallButton label={p.camOn ? t.call.camOff : t.call.camOn} className={p.camOn ? 'on' : ''} onClick={p.onCam}>
        {p.camOn ? <Video size={26} /> : <VideoOff size={26} />}
      </CallButton>
      {screenShareSupported() && (
        <CallButton label={p.screenOn ? t.call.screenOff : t.call.screenOn} className={p.screenOn ? 'on' : ''} onClick={p.onScreen}>
          <MonitorUp size={26} />
        </CallButton>
      )}
      <CallButton label={p.micOn ? t.call.micOff : t.call.micOn} className={p.micOn ? 'on' : ''} onClick={p.onMic}>
        {p.micOn ? <Mic size={26} /> : <MicOff size={26} />}
      </CallButton>
      <CallButton label={t.call.end} className="danger" onClick={p.onEnd}>
        <PhoneOff size={28} />
      </CallButton>
    </>
  );
}

export function CallButton({
  label,
  className = '',
  onClick,
  children,
}: {
  label: string;
  className?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="call-btn-wrap">
      <button className={`call-btn ${className}`} onClick={onClick} aria-label={label} title={label}>
        {children}
      </button>
      <small>{label}</small>
    </div>
  );
}
