import type { CallLinkDTO } from '@timba/shared';
import { Copy, Maximize2, Minimize2, MicOff, Phone, Share2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { get, post } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { fullName } from '../lib/format';
import {
  type GroupPeer,
  flipGroupCamera,
  joinGroupCall,
  leaveGroupCall,
  setGroupCallMinimized,
  switchGroupOutput,
  toggleGroupCamera,
  toggleGroupMic,
  toggleGroupScreen,
  useGroupCall,
} from '../lib/groupCall';
import { toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { CallControls, Timer, attach, useBarsToggle } from './CallScreen';
import { Avatar, Modal, Spinner } from './ui';
import { UserName } from './UserName';

function Tile({ peer, sinkId }: { peer: GroupPeer; sinkId: string }) {
  const name = fullName(peer.user);
  const video = peer.cam && !!peer.stream?.getVideoTracks().length;
  return (
    <div className={`gcall-tile${video ? ' has-video' : ''}`}>
      <audio ref={attach(peer.stream, sinkId)} autoPlay />
      {video ? (
        <video ref={attach(peer.stream)} className={peer.screen ? 'screen' : ''} autoPlay playsInline muted />
      ) : (
        <Avatar id={peer.user.id} name={name} fileId={peer.user.avatarFileId} size={72} />
      )}
      <div className="gcall-name">
        {!peer.mic && <MicOff size={14} />}
        <span>
          <UserName user={peer.user} />
        </span>
        {!peer.connected && <Spinner size={12} />}
      </div>
    </div>
  );
}

/** Everybody in the call as tiles, the same buttons as a one-to-one call, or a bar when minimized. */
export default function GroupCallScreen() {
  const c = useGroupCall();
  const me = useStore((s) => s.me);
  const peers = Object.values(c.peers);
  const selfVideo = (c.camOn || c.screenOn) && !!c.local?.getVideoTracks().length;
  // with video on, a tap anywhere hides the header and the buttons (the tiles take their room), another tap brings them back
  const { hidden, onClick } = useBarsToggle(c.status === 'active' && !c.minimized && (selfVideo || peers.some((p) => p.cam && !!p.stream?.getVideoTracks().length)));
  if (c.status === 'idle' || !me) return null;

  if (c.minimized) {
    return (
      <button className="gcall-bar" onClick={() => setGroupCallMinimized(false)}>
        <Phone size={16} />
        <span>{c.title || t.gcall.title}</span>
        <span className="gcall-bar-count">{t.gcall.participants(peers.length + 1)}</span>
        <Maximize2 size={16} />
      </button>
    );
  }

  return (
    <div className={`call-screen gcall-screen${hidden ? ' bars-hidden' : ''}`} onClick={onClick}>
      <div className="bar-fold">
        <div className="bar-fold-in">
          <div className="gcall-head">
            <button className="icon-btn" onClick={() => setGroupCallMinimized(true)} aria-label={t.gcall.minimize} title={t.gcall.minimize}>
              <Minimize2 size={20} />
            </button>
            <div className="gcall-head-text">
              <b>{c.title || t.gcall.title}</b>
              <small>
                {c.status === 'joining' || !c.startedAt ? t.call.connecting : <Timer since={c.startedAt} />} · {t.gcall.participants(peers.length + 1)}
              </small>
            </div>
            <span className="icon-btn" />
          </div>
        </div>
      </div>

      <div className={`gcall-grid n${Math.min(peers.length + 1, 9)}`}>
        <div className={`gcall-tile self${selfVideo ? ' has-video' : ''}`}>
          {selfVideo ? (
            <video ref={attach(c.local)} className={c.camOn && c.facing === 'user' ? 'mirror' : 'screen'} autoPlay playsInline muted />
          ) : (
            <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={72} />
          )}
          <div className="gcall-name">
            {!c.micOn && <MicOff size={14} />}
            <span>{t.gcall.you}</span>
          </div>
        </div>
        {peers.map((p) => (
          <Tile key={p.peerId} peer={p} sinkId={c.sinkId} />
        ))}
      </div>

      <div className="bar-fold">
        <div className="bar-fold-in">
          <div className="call-buttons">
            <CallControls
              micOn={c.micOn}
              camOn={c.camOn}
              screenOn={c.screenOn}
              canFlip={c.canFlip}
              outputs={c.outputs}
              sinkId={c.sinkId}
              onMic={toggleGroupMic}
              onCam={() => void toggleGroupCamera()}
              onFlip={() => void flipGroupCamera()}
              onScreen={() => void toggleGroupScreen()}
              onOutput={switchGroupOutput}
              onEnd={leaveGroupCall}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** "Идёт групповой звонок · 3 участника  [Присоединиться]" under the group's header. */
export function GroupCallBanner({ chatId }: { chatId: number }) {
  const call = useGroupCall((s) => s.active[chatId]);
  const inThisCall = useGroupCall((s) => s.status !== 'idle' && s.chatId === chatId);
  const users = useStore((s) => s.users);
  if (!call || inThisCall) return null;
  const names = call.userIds
    .slice(0, 3)
    .map((id) => users[id]?.firstName || users[id]?.username)
    .filter(Boolean)
    .join(', ');
  return (
    <div className="gcall-banner">
      <Phone size={18} className="accent" />
      <div className="gcall-banner-text">
        <b>{t.gcall.ongoing}</b>
        <small>{names ? `${names} · ` : ''}{t.gcall.participants(call.count)}</small>
      </div>
      <button className="btn small primary" onClick={() => void joinGroupCall({ chatId })}>
        {t.gcall.join}
      </button>
    </div>
  );
}

const linkUrl = (l: CallLinkDTO) => `${location.origin}${l.url}`;

/** Create menu → "Звонок по ссылке": a link anyone signed in can open to join. */
export function NewCallLinkModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [link, setLink] = useState<CallLinkDTO | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      setLink(await post<CallLinkDTO>('/api/call-links', { title: title.trim() || undefined }));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!link) {
    return (
      <Modal
        title={t.gcall.newLink}
        onClose={onClose}
        footer={
          <>
            <button className="btn text" onClick={onClose}>
              {t.common.cancel}
            </button>
            <button className="btn text" disabled={busy} onClick={() => void create()}>
              {t.gcall.createLink}
            </button>
          </>
        }
      >
        <p className="muted-text">{t.gcall.newLinkHint}</p>
        <label className="field">
          <span>{t.gcall.linkTitle}</span>
          <input value={title} maxLength={64} placeholder={t.gcall.linkTitlePlaceholder} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </label>
      </Modal>
    );
  }

  const url = linkUrl(link);
  return (
    <Modal title={link.title} onClose={onClose}>
      <div className="call-link-box">
        <code>{url}</code>
        <div className="row gap">
          <button className="btn small" onClick={async () => toast((await copyText(url)) ? t.gcall.linkCopied : t.common.copyFailed)}>
            <Copy size={14} /> {t.gcall.copy}
          </button>
          {'share' in navigator && (
            <button className="btn small" onClick={() => void navigator.share({ title: link.title, url }).catch(() => {})}>
              <Share2 size={14} /> {t.gcall.share}
            </button>
          )}
        </div>
        <button
          className="btn primary"
          onClick={() => {
            onClose();
            void joinGroupCall({ token: link.token });
          }}
        >
          <Phone size={16} /> {t.gcall.join}
        </button>
      </div>
    </Modal>
  );
}

/** Opened /call/<token>: who invites, how many are talking, join. */
export function JoinCallModal({ token }: { token: string }) {
  const navigate = useNavigate();
  const [link, setLink] = useState<CallLinkDTO | null>(null);
  const close = () => navigate('/', { replace: true });

  useEffect(() => {
    get<CallLinkDTO>(`/api/call-links/${token}`)
      .then(setLink)
      .catch((e) => {
        toastError(e);
        close();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  if (!link) return null;
  return (
    <Modal onClose={close} className="join-modal">
      <div className="join-preview">
        <div className="call-link-icon">
          <Users size={44} />
        </div>
        <h2>{link.title}</h2>
        <div className="muted-text">
          {link.creator ? t.gcall.invitedBy(fullName(link.creator)) : ''}
          {link.count ? ` · ${t.gcall.nowTalking(link.count)}` : ''}
        </div>
        <div className="row gap">
          <button className="btn text" onClick={close}>
            {t.common.cancel}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              close();
              void joinGroupCall({ token });
            }}
          >
            {t.gcall.join}
          </button>
        </div>
      </div>
    </Modal>
  );
}
