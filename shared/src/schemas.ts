import { z } from 'zod';
import { MAX_ATTACHMENTS, MAX_MESSAGE_LENGTH, USERNAME_RE } from './constants.js';

export const usernameSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/^@/, ''))
  .pipe(
    z
      .string()
      .regex(USERNAME_RE, 'Юзернейм: 3–32 символа, латиница, цифры и _, начинается с буквы'),
  );

export const passwordSchema = z.string().min(6, 'Пароль минимум 6 символов').max(128);
const nameSchema = z.string().trim().max(64);

export const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
  firstName: nameSchema.optional().default(''),
  lastName: nameSchema.optional().default(''),
});

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});

export const updateProfileSchema = z.object({
  username: usernameSchema.optional(),
  firstName: nameSchema.optional(),
  lastName: nameSchema.optional(),
  bio: z.string().trim().max(200).optional(),
  avatarFileId: z.string().max(64).nullable().optional(),
});

export const changePasswordSchema = z.object({
  oldPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const prefsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  accent: z.string().max(16).optional(),
  wallpaper: z.string().max(32).optional(),
  fontSize: z.number().min(12).max(22).optional(),
});

export const sendMessageSchema = z
  .object({
    text: z.string().max(MAX_MESSAGE_LENGTH).optional().default(''),
    replyToId: z.number().int().positive().nullable().optional(),
    fileIds: z.array(z.string().max(64)).max(MAX_ATTACHMENTS).optional().default([]),
    clientId: z.string().max(64).optional(),
  })
  .refine((v) => v.text.trim().length > 0 || v.fileIds.length > 0, 'Пустое сообщение');

export const editMessageSchema = z.object({
  text: z.string().max(MAX_MESSAGE_LENGTH),
});

export const deleteMessagesSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
  forAll: z.boolean().optional().default(false),
});

export const forwardSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(100),
  fromChatId: z.number().int().positive(),
  toChatId: z.number().int().positive(),
});

export const groupPermissionsSchema = z.object({
  sendMessages: z.boolean(),
  sendMedia: z.boolean(),
  inviteUsers: z.boolean(),
  pinMessages: z.boolean(),
});

export const adminRightsSchema = z.object({
  changeInfo: z.boolean(),
  deleteMessages: z.boolean(),
  banUsers: z.boolean(),
  inviteUsers: z.boolean(),
  pinMessages: z.boolean(),
  addAdmins: z.boolean(),
});

export const createGroupSchema = z.object({
  title: z.string().trim().min(1, 'Введите название').max(64),
  description: z.string().trim().max(255).optional().default(''),
  avatarFileId: z.string().max(64).nullable().optional(),
  isPublic: z.boolean().optional().default(false),
  publicUsername: usernameSchema.nullable().optional(),
  memberIds: z.array(z.number().int().positive()).max(200).optional().default([]),
});

export const updateGroupSchema = z.object({
  title: z.string().trim().min(1).max(64).optional(),
  description: z.string().trim().max(255).optional(),
  avatarFileId: z.string().max(64).nullable().optional(),
  isPublic: z.boolean().optional(),
  publicUsername: usernameSchema.nullable().optional(),
  defaultPermissions: groupPermissionsSchema.optional(),
});

export const updateMemberSchema = z.object({
  role: z.enum(['admin', 'member']).optional(),
  rights: adminRightsSchema.optional(),
  customTitle: z.string().trim().max(16).optional(),
});

export const untilSchema = z.object({
  /** ms timestamp; null = forever */
  until: z.number().int().nullable().optional().default(null),
});

export const adminSettingsSchema = z.object({
  maintenance: z.boolean().optional(),
  maintenanceMessage: z.string().max(500).optional(),
  registrationOpen: z.boolean().optional(),
  maxUploadMb: z.number().int().min(1).max(4096).optional(),
});

export const banUserSchema = z.object({
  reason: z.string().trim().max(200).optional().default(''),
});
