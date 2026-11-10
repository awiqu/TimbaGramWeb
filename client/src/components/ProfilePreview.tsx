import type { UserDTO, UserProfileDTO } from '@timba/shared';
import { AtSign, Info, Mail, Phone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { formatPhone, fullName, lastSeen } from '../lib/format';
import { toastError } from '../store';
import { t } from '../strings';
import { AwardsList, ProfileTags } from './Awards';
import { UserName } from './UserName';
import { Avatar, Modal, Spinner } from './ui';

/**
 * My own profile the way somebody else sees it: the server applies my privacy settings (photo, last seen, phone),
 * so it shows exactly what a stranger gets from /api/users/<id>. Nothing here can be changed.
 */
export function ProfilePreviewModal({ onClose }: { onClose: () => void }) {
  const [viewer, setViewer] = useState('');
  const [people, setPeople] = useState<UserDTO[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => { let stale = false; const timer = setTimeout(() => {
    get<{ users: UserDTO[] }>(`/api/search?q=${encodeURIComponent(query)}`).then(r => { if (!stale) setPeople(prev => [...new Map([...prev, ...r.users].map(u => [u.id, u])).values()]); }).catch(toastError);
  }, 250); return () => { stale = true; clearTimeout(timer); }; }, [query]);
  const [p, setP] = useState<UserProfileDTO | null>(null);
  useEffect(() => {
    let stale = false;
    setP(null);
    get<UserProfileDTO>(`/api/me/profile-preview${viewer ? `?viewer=${viewer}` : ''}`)
      .then(profile => { if (!stale) setP(profile); })
      .catch((e) => {
        if (stale) return;
        toastError(e);
        onClose();
      });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer]);

  return (
    <Modal title={t.settings.previewTitle} onClose={onClose} className="profile-preview">
      <label className="field"><span>{t.enhance.previewAs}</span><input placeholder={t.sidebar.search} value={query} onChange={e => setQuery(e.target.value)} /><select value={viewer} onChange={e => setViewer(e.target.value)}><option value="">{t.enhance.genericViewer}</option>{people.map(u => <option value={u.id} key={u.id}>{fullName(u)} · @{u.username}</option>)}</select></label>
      {!p ? (
        <Spinner />
      ) : (
        <>
          <p className="muted-text profile-preview-hint">{t.settings.previewHint}</p>
          <div className="profile-hero">
            <Avatar id={p.id} name={fullName(p)} fileId={p.avatarFileId} size={96} />
            <h2>
              <UserName user={p} size="0.95em" />
            </h2>
            <ProfileTags tags={p.tags} />
            <div className={`muted-text${p.online ? ' accent' : ''}`}>{lastSeen(p)}</div>
          </div>
          <div className="info-rows">
            <div className="info-row">
              <AtSign size={22} />
              <div>
                <div>@{p.username}</div>
                <small>{t.info.usernameLabel}</small>
              </div>
            </div>
            {p.phone && (
              <div className="info-row">
                <Phone size={22} />
                <div>
                  <div>{formatPhone(p.phone)}</div>
                  <small>{t.info.phone}</small>
                </div>
              </div>
            )}
            {p.email && (
              <div className="info-row">
                <Mail size={22} />
                <div>
                  <div className="break">{p.email}</div>
                  <small>Почта</small>
                </div>
              </div>
            )}
            {p.bio && (
              <div className="info-row">
                <Info size={22} />
                <div>
                  <div className="pre-wrap">{p.bio}</div>
                  <small>{t.info.bio}</small>
                </div>
              </div>
            )}
          </div>
          <AwardsList awards={p.awards} />
        </>
      )}
    </Modal>
  );
}
