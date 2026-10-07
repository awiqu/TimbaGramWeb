import { CONTACTS_IMPORT_CHUNK, type ImportContactsResult, type UserDTO } from '@timba/shared';
import { t } from '../strings';
import { contactsChanged, toast, useStore } from '../store';
import { del, post } from './api';
import { copyText } from './clipboard';

/** The phone book of the Contact Picker API: Chrome on Android. Safari on iPhone and the computers have none. */
interface ContactPicker {
  select(properties: string[], options?: { multiple?: boolean }): Promise<{ tel?: string[] }[]>;
}

const picker = () => (navigator as Navigator & { contacts?: ContactPicker }).contacts;

export function canPickContacts(): boolean {
  return typeof navigator !== 'undefined' && !!picker()?.select && 'ContactsManager' in window;
}

/**
 * Opens the phone's own list of contacts; the person ticks whom to send. Only the numbers are asked for.
 * It has to be called right in the tap handler (the browser wants a fresh touch). Null = nothing was chosen.
 */
export async function pickPhoneBook(): Promise<string[][] | null> {
  const chosen = await picker()!.select(['tel'], { multiple: true });
  const people = chosen.map((c) => c.tel ?? []).filter((phones) => phones.length);
  return people.length ? people : null;
}

/** Sends the numbers in parts (the server takes a few hundred people at once) and adds up the answers. */
export async function importPhones(people: string[][]): Promise<ImportContactsResult> {
  const out: ImportContactsResult = { found: 0, total: 0, added: [] };
  try {
    for (let i = 0; i < people.length; i += CONTACTS_IMPORT_CHUNK) {
      const r = await post<ImportContactsResult>('/api/contacts/import', { contacts: people.slice(i, i + CONTACTS_IMPORT_CHUNK) });
      out.found += r.found;
      out.total += r.total;
      out.added.push(...r.added);
    }
  } finally {
    // a part that went through stays in the list even if a later one failed
    if (out.added.length) contactsChanged();
  }
  return out;
}

export async function addContact(user: Pick<UserDTO, 'id'>): Promise<UserDTO> {
  const u = await post<UserDTO>('/api/contacts', { userId: user.id });
  contactsChanged();
  return u;
}

export async function removeContact(user: Pick<UserDTO, 'id'>) {
  await del(`/api/contacts/${user.id}`);
  contactsChanged();
}

/** The system share sheet where there is one, the link in the clipboard otherwise. */
export async function inviteFriends() {
  const url = location.origin;
  const appName = useStore.getState().status?.appName ?? '';
  if ('share' in navigator) {
    try {
      await navigator.share({ title: appName, text: t.contacts.inviteText(appName), url });
      return;
    } catch {
      /* cancelled or not allowed: copy instead */
    }
  }
  toast((await copyText(url)) ? t.contacts.linkCopied : t.common.copyFailed);
}
