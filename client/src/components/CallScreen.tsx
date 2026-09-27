import { Mic, MicOff, Phone, PhoneOff, SwitchCamera, Video, VideoOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { acceptCall, declineCall, flipCamera, hangup, toggleCamera, toggleMic, useCall } from '../lib/call';
import { fullName } from '../lib/format';
import { t } from '../strings';
import { Avatar } from './ui';

/** A ref that plays the stream in the element, also when the element mounts later. */
const attach = (stream: MediaStream | null) => (el: HTMLMediaElement | null) => {
  if (!el || el.srcObject === stream) return;
  el.srcObject = stream;
  if (stream) void el.play().catch(() => {});
};

function Timer({ since }: { since: number }) {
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

/** Full-screen call: remote video (or the avatar), own camera in the corner, four buttons. */
export default function CallScreen() {
  const c = useCall();

  if (c.status === 'idle' || !c.peer) return null;
  const name = fullName(c.peer);
  const showRemote = c.status === 'active' && c.peerCamOn && !!c.remote?.getVideoTracks().length;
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
    <div className={`call-screen${showRemote ? ' has-video' : ''}`}>
      {/* sound always plays through its own element; the video element stays muted */}
      <audio ref={attach(c.remote)} autoPlay />
      <video ref={attach(c.remote)} className="call-remote" autoPlay playsInline muted hidden={!showRemote} />

      <div className="call-top">
        {!showRemote && <Avatar id={c.peer.id} name={name} fileId={c.peer.avatarFileId} size={120} />}
        <h2>{name}</h2>
        <div className="call-status">
          {status ?? <Timer since={c.startedAt!} />}
          {c.status === 'active' && !c.peerMicOn && <span className="call-muted"> · {t.call.peerMuted}</span>}
        </div>
      </div>

      {c.camOn && c.local && (
        <video ref={attach(c.local)} className={`call-local${c.facing === 'user' ? ' mirror' : ''}`} autoPlay playsInline muted />
      )}

      <div className="call-buttons">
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
          <>
            {c.camOn && c.canFlip && (
              <CallButton label={t.call.flip} onClick={() => void flipCamera()}>
                <SwitchCamera size={26} />
              </CallButton>
            )}
            <CallButton label={c.camOn ? t.call.camOff : t.call.camOn} className={c.camOn ? 'on' : ''} onClick={() => void toggleCamera()}>
              {c.camOn ? <Video size={26} /> : <VideoOff size={26} />}
            </CallButton>
            <CallButton label={c.micOn ? t.call.micOff : t.call.micOn} className={c.micOn ? 'on' : ''} onClick={toggleMic}>
              {c.micOn ? <Mic size={26} /> : <MicOff size={26} />}
            </CallButton>
            <CallButton label={t.call.end} className="danger" onClick={() => hangup()}>
              <PhoneOff size={28} />
            </CallButton>
          </>
        )}
      </div>
    </div>
  );
}

function CallButton({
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
