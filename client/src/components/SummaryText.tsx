import { AlignLeft, Copy, Undo2, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { streamEdit } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { useIsPremium } from '../store';
import { t } from '../strings';

export function SummaryText({ text, messageId, disabled, children }: { text: string; messageId: number; disabled: boolean; children: (text: string) => ReactNode }) {
  const premium = useIsPremium();
  const [summary, setSummary] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { restore(); return () => controller.current?.abort(); }, [text, messageId]);
  function restore() { controller.current?.abort(); controller.current = null; setBusy(false); setSummary(null); setError(''); setCopied(false); }
  async function copy() { if (summary && await copyText(summary)) setCopied(true); else setError(t.common.copyFailed); }
  async function summarize() {
    if (busy || !premium || disabled) return;
    const abort = new AbortController(); controller.current = abort; setBusy(true); setError(''); setSummary('');
    try { await streamEdit({ mode: 'summarize', messageId }, delta => { if (!abort.signal.aborted) setSummary(prev => (prev ?? '') + delta); }, abort.signal); }
    catch(e) { if (!abort.signal.aborted) { setSummary(null); setError(e instanceof Error ? e.message : t.enhance.aiFailed); } }
    finally { if (controller.current === abort) setBusy(false); }
  }
  const eligible = messageId > 0 && (text.length >= 500 || text.split('\n').length >= 4);
  return <><span className="summary-content" key={summary === null ? 'original' : 'summary'}>{children(summary ?? text)}{busy && <span className="writing"><span className="ai-caret" /></span>}</span>
    {((premium && eligible) || summary !== null || error) && !disabled && <span className="summary-tools" style={{ flexWrap: 'wrap' }} onClick={e => e.stopPropagation()} onContextMenu={e => e.stopPropagation()}>
      {summary === null ? <button aria-label={t.enhance.summarize} title={t.enhance.summarize} onClick={() => void summarize()}><AlignLeft size={15} /></button> : <><em>{t.enhance.summary}</em><button onClick={restore}>{busy ? <X size={14} /> : <Undo2 size={14} />}{t.enhance.summaryBack}</button></>}
      {summary && !busy && <button aria-label={copied ? t.common.copied : t.enhance.copyResult} onClick={() => void copy()}><Copy size={14} />{copied ? t.common.copied : t.enhance.copyResult}</button>}
      {error && <span role="alert">{error}</span>}
    </span>}</>;
}
