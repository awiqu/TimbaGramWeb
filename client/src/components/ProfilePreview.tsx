import type { UserDTO, UserProfileDTO } from '@timba/shared';
import { Eye, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { get } from '../lib/api';
import { formatPhone, fullName } from '../lib/format';
import { toastError, ui, useStore } from '../store';
import { t } from '../strings';
import { AwardsList } from './Awards';
import { GiftEntry } from './gifts/Gifts';
import { ProfileFact, ProfileIdentity } from './ProfileIdentity';
import { Modal, Spinner } from './ui';

export function MyProfileModal({ onClose }: { onClose: () => void }) {
  const me = useStore(s => s.me);
  const [preview, setPreview] = useState(false);
  if (!me) return null;
  return <>
    <Modal title={t.settings.profile} onClose={onClose} className="my-profile">
      <ProfileIdentity user={me} tags={me.tags}>
        <div className="profile-actions">
          <button onClick={() => { onClose(); ui.setSidebar('profile'); }}><Pencil size={20} /><span>{t.settings.editProfile}</span></button>
          <button onClick={() => setPreview(true)}><Eye size={20} /><span>{t.settings.previewButton}</span></button>
        </div>
      </ProfileIdentity>
      <div className="profile-facts">
        {me.phone && <ProfileFact label={t.info.phone} copy={me.phone} copied={t.info.phoneCopied}>{formatPhone(me.phone)}</ProfileFact>}
        <ProfileFact label={t.info.usernameLabel} copy={`@${me.username}`} copied={t.info.usernameCopied}>@{me.username}</ProfileFact>
        <ProfileFact label={t.info.profileLink} copy={`${location.origin}/u/${me.username}`}
          copied={t.info.profileLinkCopied}>{location.host}/u/{me.username}</ProfileFact>
        <ProfileFact label={t.settings.profileId} copy={String(me.id)}>{me.id}</ProfileFact>
        {me.email && <ProfileFact label={t.info.email} copy={me.email} copied={t.info.emailCopied}>{me.email}</ProfileFact>}
        {me.bio && <ProfileFact label={t.info.bio}>{me.bio}</ProfileFact>}
      </div>
      {!me.impersonator && <GiftEntry owner={{ type: 'user', id: me.id }} preview />}
      <AwardsList awards={me.awards} />
    </Modal>
    {preview && <ProfilePreviewModal onClose={() => setPreview(false)} />}
  </>;
}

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
      <div className="profile-preview-controls">
        <label className="field"><span>{t.enhance.previewAs}</span><input placeholder={t.sidebar.search} value={query} onChange={e => setQuery(e.target.value)} /><select value={viewer} onChange={e => setViewer(e.target.value)}><option value="">{t.enhance.genericViewer}</option>{people.map(u => <option value={u.id} key={u.id}>{fullName(u)} · @{u.username}</option>)}</select></label>
        <p className="muted-text profile-preview-hint">{t.settings.previewHint}</p>
      </div>
      {!p ? (
        <Spinner />
      ) : (
        <>
          <ProfileIdentity user={p} tags={p.tags} />
          <div className="profile-facts">
            {p.phone && <ProfileFact label={t.info.phone}>{formatPhone(p.phone)}</ProfileFact>}
            <ProfileFact label={t.info.usernameLabel}>@{p.username}</ProfileFact>
            {p.email && <ProfileFact label={t.info.email}>{p.email}</ProfileFact>}
            {p.bio && <ProfileFact label={t.info.bio}>{p.bio}</ProfileFact>}
          </div>
          <AwardsList awards={p.awards} />
        </>
      )}
    </Modal>
  );
}
