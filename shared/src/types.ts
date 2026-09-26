export type Role = 'owner' | 'admin' | 'member';
export type ChatType = 'private' | 'group';
export type FileKind = 'photo' | 'video' | 'file';
export type MessageKind = 'text' | 'media' | 'service';

export interface UserDTO {
  id: number;
  username: string;
  firstName: string;
  lastName: string;
  bio: string;
  avatarFileId: string | null;
  lastSeenAt: number | null;
  online: boolean;
}

export interface MeDTO extends UserDTO {
  isAdmin: boolean;
  prefs: Prefs;
}

export interface Prefs {
  theme?: 'light' | 'dark' | 'system';
  accent?: string;
  wallpaper?: string;
  fontSize?: number;
}

export interface FileDTO {
  id: string;
  kind: FileKind;
  mime: string;
  size: number;
  name: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  hasThumb: boolean;
}

export interface ReplyPreview {
  id: number;
  senderName: string;
  text: string;
  kind: MessageKind;
  deleted: boolean;
}

export interface MessageDTO {
  id: number;
  chatId: number;
  senderId: number | null;
  sender: UserDTO | null;
  kind: MessageKind;
  text: string;
  replyTo: ReplyPreview | null;
  forwardedFrom: { id: number | null; name: string } | null;
  attachments: FileDTO[];
  editedAt: number | null;
  createdAt: number;
  clientId?: string;
}

export interface AdminRights {
  changeInfo: boolean;
  deleteMessages: boolean;
  banUsers: boolean;
  inviteUsers: boolean;
  pinMessages: boolean;
  addAdmins: boolean;
}

export interface GroupPermissions {
  sendMessages: boolean;
  sendMedia: boolean;
  inviteUsers: boolean;
  pinMessages: boolean;
}

export interface MyMembership {
  isMember: boolean;
  role: Role | null;
  rights: AdminRights;
  mutedUntil: number | null;
  canSend: boolean;
  canSendMedia: boolean;
  canInvite: boolean;
  canPin: boolean;
  isBanned: boolean;
}

export interface ChatDTO {
  id: number;
  type: ChatType;
  title: string;
  description: string;
  avatarFileId: string | null;
  isPublic: boolean;
  publicUsername: string | null;
  inviteToken: string | null;
  ownerId: number | null;
  memberCount: number;
  onlineCount: number;
  peer: UserDTO | null;
  lastMessage: MessageDTO | null;
  unreadCount: number;
  lastReadId: number;
  othersReadId: number;
  pinned: MessageDTO[];
  defaultPermissions: GroupPermissions;
  me: MyMembership;
  createdAt: number;
  lastActivityAt: number;
}

export interface MemberDTO {
  user: UserDTO;
  role: Role;
  rights: AdminRights;
  customTitle: string;
  mutedUntil: number | null;
  joinedAt: number;
}

export interface BanDTO {
  user: UserDTO;
  bannedBy: number | null;
  until: number | null;
  createdAt: number;
}

export interface SessionDTO {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: number;
  lastUsedAt: number;
  current: boolean;
}

export interface AppStatus {
  maintenance: boolean;
  maintenanceMessage: string;
  registrationOpen: boolean;
  maxUploadMb: number;
  version: string;
}

export interface AdminStats {
  users: number;
  bannedUsers: number;
  groups: number;
  privateChats: number;
  messages: number;
  files: number;
  filesBytes: number;
  online: number;
}

export interface AdminUserDTO extends UserDTO {
  isBanned: boolean;
  banReason: string;
  createdAt: number;
}

export interface AdminGroupDTO {
  id: number;
  title: string;
  avatarFileId: string | null;
  isPublic: boolean;
  publicUsername: string | null;
  memberCount: number;
  messageCount: number;
  owner: UserDTO | null;
  createdAt: number;
}

export interface SearchResult {
  users: UserDTO[];
  groups: ChatDTO[];
}

export interface ApiErrorBody {
  error: string;
  message: string;
  [k: string]: unknown;
}
