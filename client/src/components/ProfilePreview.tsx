import type { UserProfileDTO } from '@timba/shared';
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
  const [p, setP] = useState<UserProfileDTO | null>(null);
  useEffect(() => {
    get<UserProfileDTO>('/api/me/profile-preview')
      .then(setP)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal title={t.settings.previewTitle} onClose={onClose} className="profile-preview">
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
