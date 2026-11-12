import { useAnimatedText } from '../lib/animatedText';
import { MAX_AI_TEXT_LENGTH } from '@timba/shared';
import { CheckCheck, Copy, Languages, Sparkles, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { streamEdit } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { t } from '../strings';
import { Modal } from './ui';
import './AiEditor.css';

type Mode = 'fix' | 'style' | 'translate';
const styles = ['business', 'friendly', 'concise', 'polite'] as const;
const languages = ['ru', 'en', 'de', 'fr', 'es', 'it', 'tr', 'zh'] as const;
export function AiEditor({ text, onApply, onClose }: { text: string; onApply: (text: string) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('fix');
  const [style, setStyle] = useState<typeof styles[number]>('business');
  const [language, setLanguage] = useState<typeof languages[number]>('en');
  const [result, setResult] = useState(''); const [busy, setBusy] = useState(false); const [complete, setComplete] = useState(false);
  const [generation, setGeneration] = useState(0);
  const animated = useAnimatedText(result, generation);
  const [error, setError] = useState(''); const controller = useRef<AbortController | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    reset();
    return () => { controller.current?.abort(); };
  }, [text]);
  function reset() { controller.current?.abort(); controller.current = null; setBusy(false); setComplete(false); setResult(''); setError(''); setCopied(false); }
  async function copy() {
    if (await copyText(result)) setCopied(true);
    else setError(t.common.copyFailed);
  }
  async function run() {
    if (busy || !text.trim() || text.length > MAX_AI_TEXT_LENGTH) return;
    controller.current?.abort();
    setGeneration(n => n + 1);
    const abort = new AbortController(); controller.current = abort;
    setBusy(true); setResult(''); setComplete(false); setError(''); setCopied(false);
    try {
      await streamEdit({ text, mode, style, language }, delta => { if (!abort.signal.aborted) setResult(prev => prev + delta); }, abort.signal);
      if (!abort.signal.aborted) setComplete(true);
    } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : t.enhance.aiFailed); }
    finally { if (controller.current === abort) setBusy(false); }
  }
  return <Modal title={<span className="ai-heading"><Sparkles size={22} />{t.enhance.ai}</span>} onClose={onClose} className="ai-editor" footer={<div className="ai-actions"><button className="btn" disabled={!complete || busy || !result.trim()} onClick={() => void copy()}><Copy size={16} />{copied ? t.common.copied : t.enhance.copyResult}</button><button className="btn primary" disabled={!complete || busy || !result.trim()} onClick={() => { onApply(result); onClose(); }}>{t.enhance.apply}</button></div>}>
    <div className="ai-tabs">{(['fix', 'style', 'translate'] as Mode[]).map((m, i) => <button key={m} className={mode === m ? 'active' : ''} onClick={() => { if (mode !== m) { reset(); setMode(m); } }}>
      {i === 0 ? <CheckCheck size={21} /> : i === 1 ? <WandSparkles size={21} /> : <Languages size={21} />}{t.enhance[m]}</button>)}</div>
    {mode === 'style' && <div className="ai-styles">{styles.map((s, i) => <button key={s} aria-label={t.enhance[s]} className={style === s ? 'active' : ''} onClick={() => { if (style !== s) { reset(); setStyle(s); } }}><span>{['💼','☀️','⚡','🤝'][i]}</span>{t.enhance[s]}</button>)}</div>}
    {mode === 'translate' && <label className="field"><span>{t.enhance.translate}</span><select value={language} onChange={e => { reset(); setLanguage(e.target.value as typeof language); }}>{languages.map(l => <option value={l} key={l}>{t.enhance[l]}</option>)}</select></label>}
    <p className={text.length > MAX_AI_TEXT_LENGTH ? 'error-text' : 'muted-text'} role={text.length > MAX_AI_TEXT_LENGTH ? 'alert' : undefined}>{t.enhance.aiLength(text.length)}</p>
    <div className="ai-original"><small>{t.enhance.original}</small><p>{text}</p></div>
    <div className="ai-process"><button type="button" className="btn primary" disabled={!busy && (!text.trim() || text.length > MAX_AI_TEXT_LENGTH)} onClick={() => busy ? controller.current?.abort() : void run()}>{busy ? t.enhance.stop : complete ? t.enhance.again : t.enhance.generate}</button></div>
    {(result || busy) && <div className={`ai-result${busy ? ' writing' : ''}`} aria-live={busy ? 'polite' : 'off'}><small>{busy ? t.enhance.aiWriting : t.enhance.result}</small>{complete ? <label className="ai-edit-result"><span className="muted-text">{t.enhance.editResult}</span><textarea aria-label={t.enhance.result} value={result} maxLength={MAX_AI_TEXT_LENGTH} rows={6} onChange={e => { setResult(e.target.value); setCopied(false); }} /><small>{t.enhance.aiLength(result.length)}</small></label> : <p>{animated}{busy && <span className="ai-caret" />}</p>}</div>}
    {error && <p role="alert" className="error-text">{error}</p>}
    <p className="ai-disclosure muted-text">{t.enhance.aiNotice}</p>
  </Modal>;
}
