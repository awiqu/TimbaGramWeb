export type Role = 'owner' | 'admin' | 'member';
export type ChatType = 'private' | 'group' | 'channel';
export type FileKind = 'photo' | 'video' | 'file';
export type MessageKind = 'text' | 'media' | 'service' | 'poll';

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
  /** in-app sound for new messages */
  notifySound?: boolean;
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

export interface PollOptionDTO {
  text: string;
  voters: number;
}

export interface PollDTO {
  id: number;
  question: string;
  options: PollOptionDTO[];
  totalVoters: number;
  anonymous: boolean;
  multiple: boolean;
  quiz: boolean;
  closed: boolean;
  /** ms timestamp when the poll closes automatically */
  closeAt: number | null;
  /** quiz only: known once the viewer voted or the poll is closed */
  correctOption?: number | null;
  explanation?: string;
  /** options the viewer voted for; absent in broadcasts that are not addressed to the viewer */
  myVotes?: number[];
}

export interface PollVotersDTO {
  option: number;
  users: UserDTO[];
}

export interface MessageDTO {
  id: number;
  chatId: number;
  /** In channels the author is hidden (null) for everybody except the author themself */
  senderId: number | null;
  sender: UserDTO | null;
  kind: MessageKind;
  text: string;
  replyTo: ReplyPreview | null;
  forwardedFrom: { id: number | null; name: string } | null;
  attachments: FileDTO[];
  poll: PollDTO | null;
  /** channel posts: author name when signatures are on */
  signature: string | null;
  /** channel posts: view count */
  views: number | null;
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
  /** channels: publish posts */
  postMessages: boolean;
  /** channels: edit posts of other admins */
  editMessages: boolean;
}

export interface GroupPermissions {
  sendMessages: boolean;
  sendMedia: boolean;
  sendPolls: boolean;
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
  canSendPolls: boolean;
  canInvite: boolean;
  canPin: boolean;
  /** channels: may see the subscriber list */
  canSeeMembers: boolean;
  isBanned: boolean;
  /** notifications for this chat are switched off */
  notificationsMuted: boolean;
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
  /** channels: show the author's name under posts */
  signMessages: boolean;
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
  channels: number;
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
  type: ChatType;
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

export interface InvitePreview {
  id: number;
  type: ChatType;
  title: string;
  description: string;
  avatarFileId: string | null;
  memberCount: number;
  isMember: boolean;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  chatId: number;
  url: string;
  tag: string;
}

export interface ApiErrorBody {
  error: string;
  message: string;
  [k: string]: unknown;
}
