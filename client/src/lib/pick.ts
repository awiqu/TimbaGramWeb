import { cropAvatar } from '../components/AvatarCropper';
import type { FileDTO } from '@timba/shared';
import { uploadFile } from './api';
import { t } from '../strings';

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

/** Ask the user for an image and upload it; returns the stored photo. */
export async function pickAndUploadPhoto(): Promise<FileDTO | null> {
  const file = await pickFile('image/jpeg,image/png,image/webp,image/gif');
  if (!file) return null;
  if (!file.type.startsWith('image/')) throw new Error(t.errors.needImage);
  // choose the part of the photo for the round avatar
  const cropped = await cropAvatar(file);
  if (!cropped) return null;
  const f = await uploadFile(new File([cropped], 'avatar.jpg', { type: 'image/jpeg' })).promise;
  if (f.kind !== 'photo') throw new Error(t.errors.needImage);
  return f;
}
