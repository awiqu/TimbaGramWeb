import type { UserDTO, UserTagDTO } from '@timba/shared';
import { Copy } from 'lucide-react';
import type { ReactNode } from 'react';
import { copyText } from '../lib/clipboard';
import { fullName, lastSeen } from '../lib/format';
import { toast } from '../store';
import { t } from '../strings';
import { ProfileTags } from './Awards';
import { UserName } from './UserName';
import { Avatar } from './ui';

export function ProfileIdentity({ user, tags, saved, subtitle, size = 104, children }: {
  user: UserDTO; tags?: UserTagDTO[]; saved?: boolean; subtitle?: string; size?: number; children?: ReactNode;
}) {
  return <div className="profile-hero profile-cover" data-tone={user.id % 4}>
    <Avatar id={user.id} name={fullName(user)} fileId={user.avatarFileId} size={size} saved={saved} />
    <h2>{saved ? t.common.savedMessages : <UserName user={user} size="0.95em" />}</h2>
    <ProfileTags tags={tags} />
    {!saved && <div className="profile-subtitle">
      {user.online && subtitle === undefined && <span className="profile-presence" aria-hidden="true" />}
      {subtitle ?? lastSeen(user)}
    </div>}
    {children}
  </div>;
}

export function ProfileFact({ label, children, copy, copied }: {
  label: string; children: ReactNode; copy?: string; copied?: string;
}) {
  const content = <span className="profile-fact-text">
    <span className="profile-fact-label">{label}</span>
    <span className="profile-fact-value">{children}</span>
  </span>;
  if (copy === undefined) return <div className="profile-fact">{content}</div>;
  return <button type="button" className="profile-fact" onClick={async () =>
    toast((await copyText(copy)) ? (copied ?? t.common.copied) : t.common.copyFailed)}>
    {content}<Copy size={17} aria-hidden="true" />
  </button>;
}
