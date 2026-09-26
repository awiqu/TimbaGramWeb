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

export default function NewGroup() {
  const [step, setStep] = useState<1 | 2>(1);
  const [selected, setSelected] = useState<Map<number, UserDTO>>(new Map());
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [publicUsername, setPublicUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const toggle = (u: UserDTO) =>
    setSelected((s) => {
      const n = new Map(s);
      if (n.has(u.id)) n.delete(u.id);
      else n.set(u.id, u);
      return n;
    });

  async function create() {
    setBusy(true);
    try {
      const c = await post<ChatDTO>('/api/chats/group', {
        title,
        description,
        avatarFileId: avatar,
        isPublic,
        publicUsername: isPublic ? publicUsername : null,
        memberIds: [...selected.keys()],
      });
      upsertChat(c);
      ui.setSidebar('chats');
      navigate(`/c/${c.id}`);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="side-head">
        <button className="icon-btn" onClick={() => (step === 2 ? setStep(1) : ui.setSidebar('chats'))}>
          <ArrowLeft size={22} />
        </button>
        <div className="side-title">{step === 1 ? t.group.addMembersTitle : t.group.newGroupTitle}</div>
      </div>
      <div className="side-body scroll">
        {step === 1 ? (
          <UserPicker selected={selected} onToggle={toggle} />
        ) : (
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
              <span>{t.group.groupName}</span>
              <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={64} />
            </label>
            <label className="field">
              <span>{t.group.descriptionOptional}</span>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={255} rows={2} />
            </label>
            <div className="settings-group">
              <div className="settings-row">
                <div>
                  <div>{t.group.public}</div>
                  <small className="muted-text">
                    {isPublic ? t.group.newPublicHint : t.group.newPrivateHint}
                  </small>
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
                      placeholder="groupname"
                    />
                  </div>
                </label>
              )}
            </div>
            <div className="muted-text small">{t.group.membersCount(selected.size + 1)}</div>
          </div>
        )}
      </div>
      <button
        className="fab"
        disabled={busy || (step === 2 && !title.trim())}
        onClick={() => (step === 1 ? setStep(2) : void create())}
        aria-label={t.group.next}
      >
        {step === 1 ? <ArrowRight size={24} /> : <Check size={24} />}
      </button>
    </>
  );
}
