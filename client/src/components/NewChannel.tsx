import { ArticleSettings } from './ArticleSettings';
import type { ChatDTO, UserDTO } from '@timba/shared';
import { ArrowLeft, ArrowRight, Camera, Check } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../lib/api';
import { pickAndUploadPhoto } from '../lib/pick';
import { toastError, ui, upsertChat } from '../store';
import { UserPicker } from './GroupModals';
import { Avatar, Toggle } from './ui';
import { t } from '../strings';

/** Like Telegram: name and type first, then (optionally) the first subscribers. */
export default function NewChannel({ onDone }: { onDone?: (chat?: ChatDTO) => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [publicUsername, setPublicUsername] = useState('');
  const [articleLimit,setArticleLimit] = useState(300);
  const [signMessages, setSignMessages] = useState(false);
  const [selected, setSelected] = useState<Map<number, UserDTO>>(new Map());
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const toggle = (u: UserDTO) =>
    setSelected((s) => {
      const n = new Map(s);
      if (n.has(u.id)) n.delete(u.id);
      else n.set(u.id, u);
      return n;
    });

  const step1Valid = !!title.trim() && (!isPublic || publicUsername.trim().length >= 3);

  async function create() {
    setBusy(true);
    try {
      const c = await post<ChatDTO>('/api/chats/channel', {
        title,
        description,
        avatarFileId: avatar,
        isPublic,
        publicUsername: isPublic ? publicUsername : null,
        signMessages,
        articleLimit,
        memberIds: [...selected.keys()],
      });
      upsertChat(c);
      if (onDone) return onDone(c);
      ui.setSidebar('chats');
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
      setStep(1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="side-head">
        <button className="icon-btn" onClick={() => (step === 2 ? setStep(1) : onDone ? onDone() : ui.setSidebar('chats'))}>
          <ArrowLeft size={22} />
        </button>
        <div className="side-title">{step === 1 ? t.group.newChannelTitle : t.group.addSubscribersTitle}</div>
        {step === 2 && (
          <button className="btn text small" disabled={busy} onClick={() => void create()}>
            {t.group.skip}
          </button>
        )}
      </div>
      <div className="side-body scroll">
        {step === 1 ? (
          <div className="form-pad">
            <div className="avatar-edit">
              <button
                className="avatar-upload"
                onClick={async () => {
                  try {
                    const f = await pickAndUploadPhoto();
                    if (f) setAvatar(f.id);
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                <Avatar id={0} name={title || '?'} fileId={avatar} size={96} />
                <span className="avatar-upload-icon">
                  <Camera size={26} />
                </span>
              </button>
            </div>
            <label className="field">
              <span>{t.group.channelName}</span>
              <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={64} />
            </label>
            <label className="field">
              <span>{t.group.descriptionOptional}</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={255} rows={2} />
            </label>
            <div className="muted-text small">{t.group.channelDescriptionHint}</div>
            <div className="settings-group">
              <ArticleSettings value={articleLimit} onChange={setArticleLimit} />
              <div className="settings-row">
                <div>
                  <div>{t.group.publicChannel}</div>
                  <small className="muted-text">{isPublic ? t.group.publicChannelHint : t.group.privateChannelHint}</small>
                </div>
                <Toggle checked={isPublic} onChange={setIsPublic} />
              </div>
              {isPublic && (
                <label className="field">
                  <span>{t.group.publicLink}</span>
                  <div className="input-prefix">
                    <b>@</b>
                    <input
                      value={publicUsername}
                      onChange={(e) => setPublicUsername(e.target.value.replace(/\s/g, ''))}
                      placeholder="channelname"
                    />
                  </div>
                </label>
              )}
              <div className="settings-row">
                <div>
                  <div>{t.group.signMessages}</div>
                  <small className="muted-text">{t.group.signMessagesHint}</small>
                </div>
                <Toggle checked={signMessages} onChange={setSignMessages} />
              </div>
            </div>
          </div>
        ) : (
          <>
            <UserPicker selected={selected} onToggle={toggle} />
            <div className="muted-text small form-pad">{t.group.subscribersCount(selected.size)}</div>
          </>
        )}
      </div>
      <button
        className="fab"
        disabled={busy || (step === 1 && !step1Valid)}
        onClick={() => (step === 1 ? setStep(2) : void create())}
        aria-label={t.group.next}
      >
        {step === 1 ? <ArrowRight size={24} /> : <Check size={24} />}
      </button>
    </>
  );
}
