import type { ImportContactsResult, SearchResult, UserDTO } from '@timba/shared';
import { BookUser, Check, FileUp, Search, Send, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { addContact, canPickContacts, importPhones, inviteFriends, parseVcf, pickPhoneBook } from '../lib/contacts';
import { fullName } from '../lib/format';
import { toast, toastError, useStore } from '../store';
import { t } from '../strings';
import { Avatar, Modal, Spinner } from './ui';
import { UserName } from './UserName';

/**
 * "Новый контакт": a search by name, @name or the whole number, and the ways to bring in the phone book.
 * `have` are the people who are contacts already.
 */
export function AddContactModal({ have, initialQuery = '', onClose }: { have: Set<number>; initialQuery?: string; onClose: () => void }) {
  const [q, setQ] = useState(initialQuery);
  const [found, setFound] = useState<UserDTO[] | null>(null);
  const [added, setAdded] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportContactsResult | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const pickable = canPickContacts();
  const meId = useStore((s) => s.me?.id);

  useEffect(() => {
    const s = q.trim();
    if (s.replace(/^@/, '').length < 2) return setFound(null);
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(s)}`)
        .then((r) => setFound(r.users.filter((u) => !u.isBot && u.id !== meId)))
        .catch(toastError);
    }, 250);
    return () => clearTimeout(timer);
  }, [q, meId]);

  const add = async (u: UserDTO) => {
    try {
      await addContact(u);
      setAdded((s) => new Set(s).add(u.id));
      toast(t.contacts.addedToast(fullName(u)));
    } catch (e) {
      toastError(e);
    }
  };

  const send = async (people: string[][]) => {
    setBusy(true);
    try {
      setResult(await importPhones(people));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  // the picker wants a fresh tap: nothing may be awaited before it opens
  const fromPhone = async () => {
    try {
      const people = await pickPhoneBook();
      if (people) await send(people);
    } catch (e) {
      // "SecurityError" and the like: the browser said no, a file still works
      toast(e instanceof DOMException && e.name === 'NotSupportedError' ? t.contacts.importNotSupported : t.contacts.importFailed, 'error');
    }
  };

  const fromFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const people = parseVcf(await f.text());
      if (!people.length) return toast(t.contacts.importNoPhones, 'error');
      await send(people);
    } catch (e) {
      toastError(e);
    }
  };

  if (result) {
    const rest = result.total - result.found;
    return (
      <Modal
        title={t.contacts.importTitle}
        onClose={onClose}
        className="add-contact"
        footer={
          <button className="btn primary" onClick={onClose}>
            {t.contacts.done}
          </button>
        }
      >
        <div className="import-result">
          <b>{t.contacts.importFound(result.found, result.total)}</b>
          <small>
            {result.added.length
              ? t.contacts.importAdded(result.added.length)
              : result.found
                ? t.contacts.importNothingNew
                : t.contacts.importNobody}
          </small>
        </div>
        <div className="call-picker-list">
          {result.added.map((u) => (
            <div key={u.id} className="contact-row">
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={40} />
              <div className="contact-text">
                <b><UserName user={u} /></b>
                <small>@{u.username}</small>
              </div>
            </div>
          ))}
        </div>
        {rest > 0 && (
          <div className="ios-actions">
            <button onClick={() => void inviteFriends()}>
              <Send size={22} /> {t.contacts.importInviteRest(rest)}
            </button>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal title={t.contacts.addTitle} onClose={onClose} className="add-contact">
      <div className="search-box inline">
        <Search size={18} />
        <input
          // a phone would put the keyboard over the rows below
          autoFocus={matchMedia('(pointer: fine)').matches}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.contacts.addSearch}
          autoCapitalize="off"
          autoCorrect="off"
          enterKeyHint="search"
        />
        {q && (
          <button className="icon-btn small" onClick={() => setQ('')} aria-label={t.common.clear}>
            <X size={16} />
          </button>
        )}
      </div>
      {busy ? (
        <div className="import-busy">
          <Spinner />
          <small>{t.contacts.importing}</small>
        </div>
      ) : q.trim().replace(/^@/, '').length >= 2 ? (
        !found ? (
          <Spinner />
        ) : (
          <div className="call-picker-list">
            {found.map((u) => {
              const isContact = have.has(u.id) || added.has(u.id);
              return (
                <div key={u.id} className="contact-row">
                  <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={40} online={u.online} />
                  <div className="contact-text">
                    <b><UserName user={u} /></b>
                    <small>@{u.username}</small>
                  </div>
                  {isContact ? (
                    <span className="contact-have">
                      <Check size={16} /> {t.contacts.inContacts}
                    </span>
                  ) : (
                    <button className="btn small primary" onClick={() => void add(u)}>
                      {t.contacts.addButton}
                    </button>
                  )}
                </div>
              );
            })}
            {!found.length && <div className="list-hint">{t.common.nothingFound}</div>}
          </div>
        )
      ) : (
        <>
          <div className="list-hint tight">{t.contacts.addHint}</div>
          <div className="ios-actions with-hints">
            {pickable && (
              <button onClick={() => void fromPhone()}>
                <BookUser size={22} />
                <span>
                  {t.contacts.importPhone}
                  <small>{t.contacts.importPhoneHint}</small>
                </span>
              </button>
            )}
            <button onClick={() => file.current?.click()}>
              <FileUp size={22} />
              <span>
                {t.contacts.importFile}
                <small>{t.contacts.importFileHint}</small>
              </span>
            </button>
            <button onClick={() => void inviteFriends()}>
              <UserPlus size={22} />
              <span>{t.contacts.invite}</span>
            </button>
          </div>
          <div className="list-hint tight">{t.contacts.importPrivacy}</div>
        </>
      )}
      <input
        ref={file}
        type="file"
        hidden
        accept=".vcf,.vcard,text/vcard,text/x-vcard,text/directory"
        onChange={(e) => {
          const f = e.target.files?.[0];
          // the same file may be chosen again later
          e.target.value = '';
          void fromFile(f);
        }}
      />
    </Modal>
  );
}
