import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../strings';
import { openExternalLink } from '../lib/externalLinks';
import { Confirm, Modal } from './ui';

/**
 * Asks before a [text](url) link opens, as Telegram does: the text can name one site and lead to another.
 * One instance lives in MainPage; message links trigger it with askOpenLink.
 */
export function LinkConfirmHost() {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const onOpen = (e: Event) => setUrl((e as CustomEvent<string>).detail);
    window.addEventListener('tg-open-link', onOpen);
    return () => window.removeEventListener('tg-open-link', onOpen);
  }, []);
  if (!url) return null;
  return (
    <Confirm
      title={t.format.openLinkTitle}
      text={
        <>
          {t.format.openLinkText}
          <span className="link-confirm-url">
            <ExternalLink size={15} /> <span>{url}</span>
          </span>
        </>
      }
      confirmLabel={t.format.openLink}
      onClose={() => setUrl(null)}
      onConfirm={() => openExternalLink(url)}
    />
  );
}

const LINK_RE = /^https?:\/\/(?:[^\s()]|\([^\s()]*\))+$/i;

/** What the user typed as an address: "example.com" becomes https://example.com; null if it cannot be a link. */
export function normalizeLink(input: string): string | null {
  let url = input.trim();
  if (!url) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url) && /^[^\s/]+\.[^\s/.]{2,}(?:[/?#]\S*)?$/.test(url)) url = `https://${url}`;
  return LINK_RE.test(url) ? url : null;
}

/** The address for the selected text: it becomes [text](address) in the message. */
export function LinkEditModal({ label, onClose, onSubmit }: { label: string; onClose: () => void; onSubmit: (url: string) => void }) {
  const [value, setValue] = useState('');
  const url = normalizeLink(value);
  const submit = () => {
    if (!url) return;
    onClose();
    onSubmit(url);
  };
  return (
    <Modal
      title={t.format.linkTitle}
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={!url} onClick={submit}>
            {t.format.linkAdd}
          </button>
        </>
      }
    >
      <p className="muted-text link-edit-label">{label}</p>
      <label className="field">
        <input
          autoFocus
          type="url"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="format-link-input"
          value={value}
          placeholder={t.format.linkPlaceholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
      </label>
      {value.trim() && !url && <div className="muted-text small">{t.format.linkInvalid}</div>}
    </Modal>
  );
}
