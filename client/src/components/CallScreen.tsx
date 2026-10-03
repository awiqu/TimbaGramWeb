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

type Corner = 'tl' | 'tr' | 'bl' | 'br';

/**
 * Own camera in a small window: drag it with a finger (or the mouse) and it snaps to the nearest corner.
 * The bottom corners sit above the buttons however many rows they wrap into (--call-bottom).
 */
function LocalPreview({ stream, mirror }: { stream: MediaStream; mirror: boolean }) {
  const [corner, setCorner] = useState<Corner>('br');
  const [dragging, setDragging] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // where the window was when let go: it glides from there to the new corner
  const from = useRef<DOMRect | null>(null);

  useLayoutEffect(() => {
    const node = el.current;
    const start = from.current;
    from.current = null;
    if (!node || !start) return;
    const end = node.getBoundingClientRect();
    node.style.transition = 'none';
    node.style.transform = `translate(${start.left - end.left}px, ${start.top - end.top}px)`;
    void node.offsetWidth;
    node.style.transition = 'transform 0.2s ease-out';
    node.style.transform = '';
  }, [corner]);

  const onDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const node = el.current!;
    node.style.transition = 'none';
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !el.current) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    el.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const onUp = () => {
    const node = el.current;
    const screen = node?.closest<HTMLElement>('.call-screen');
    drag.current = null;
    setDragging(false);
    if (!node || !screen) return;
    const r = node.getBoundingClientRect();
    const s = screen.getBoundingClientRect();
    const reserved = parseFloat(screen.style.getPropertyValue('--call-bottom')) || 0;
    // the free area is above the buttons: its middle decides top or bottom
    const midY = s.top + (s.height - reserved) / 2;
    const next: Corner = `${r.top + r.height / 2 < midY ? 't' : 'b'}${r.left + r.width / 2 < s.left + s.width / 2 ? 'l' : 'r'}`;
    from.current = r;
    if (next === corner) {
      // same corner: glide back
      node.style.transition = 'transform 0.2s ease-out';
      node.style.transform = '';
      from.current = null;
    } else setCorner(next);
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

  // the corners of the own camera stay above the buttons, which wrap into two rows on a narrow phone
  useLayoutEffect(() => {
    const s = screen.current;
    const b = buttons.current;
    if (!s || !b) return;
    const measure = () => {
      const reserved = s.getBoundingClientRect().bottom - b.getBoundingClientRect().top + 12;
      s.style.setProperty('--call-bottom', `${Math.max(0, Math.round(reserved))}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    ro.observe(s);
    return () => ro.disconnect();
  }, [active, c.status, c.outputs.length, c.camOn, c.canFlip]);

  if (c.status === 'idle' || !c.peer) return null;
  const name = fullName(c.peer);
  const showRemote = c.status === 'active' && c.peerCamOn && !!c.remote?.getVideoTracks().length;
  const videoOn = c.camOn || c.screenOn;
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
    <div ref={screen} className={`call-screen${showRemote ? ' has-video' : ''}`}>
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
