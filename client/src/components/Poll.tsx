import type { ChatDTO, MessageDTO, PollDTO, PollVotersDTO } from '@timba/shared';
import { POLL_EXPLANATION_MAX, POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX } from '@timba/shared';
import { Check, Lightbulb, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import { fullName, timeLeft } from '../lib/format';
import { addMessage, rememberOwnClientId, toast, toastError, updatePoll, useStore } from '../store';
import { Avatar, Modal, Spinner, Toggle } from './ui';
import { t } from '../strings';
import { UserName } from './UserName';

const DURATIONS: [string, number][] = [
  ['m5', 5 * 60],
  ['h1', 3600],
  ['h6', 6 * 3600],
  ['d1', 86400],
  ['d3', 3 * 86400],
  ['w1', 7 * 86400],
];

// ---------- create ----------
export function PollCreateModal({
  chat,
  replyToId,
  onClose,
  onCreated,
  inline = false,
}: {
  chat: ChatDTO;
  replyToId: number | null;
  onClose: () => void;
  onCreated: () => void;
  inline?: boolean;
}) {
  const isChannel = chat.type === 'channel';
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '']);
  const [anonymous, setAnonymous] = useState(true);
  const [multiple, setMultiple] = useState(false);
  const [quiz, setQuiz] = useState(false);
  const [correct, setCorrect] = useState<number[]>([]);
  const [allowNewOptions, setAllowNewOptions] = useState(false);
  const [allowVoteChanges, setAllowVoteChanges] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [explanation, setExplanation] = useState('');
  const [limit, setLimit] = useState(false);
  const [period, setPeriod] = useState(86400);
  const [deadlineMode, setDeadlineMode] = useState<'period' | 'date'>('period');
  const [date, setDate] = useState('');
  const closeAt = limit && deadlineMode === 'date' ? new Date(date).getTime() : undefined;
  const [busy, setBusy] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  // keep exactly one empty row at the end (like Telegram), up to the limit
  function setOption(i: number, value: string) {
    setOptions((list) => {
      const next = [...list];
      next[i] = value;
      while (next.length > 2 && next[next.length - 1] === '' && next[next.length - 2] === '') next.pop();
      if (next[next.length - 1] !== '' && next.length < POLL_MAX_OPTIONS) next.push('');
      return next;
    });
  }

  function removeOption(i: number) {
    setOptions((list) => {
      const next = list.filter((_, j) => j !== i);
      while (next.length < 2) next.push('');
      if (next[next.length - 1] !== '' && next.length < POLL_MAX_OPTIONS) next.push('');
      return next;
    });
    setCorrect(list => list.filter(j => j !== i).map(j => j > i ? j - 1 : j));
  }

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const hasDup = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length;
  const correctFilled = correct.some(i => options[i]?.trim());
  const valid = !!question.trim() && filled.length >= 2 && !hasDup && (!quiz || correctFilled) && (closeAt === undefined || closeAt > Date.now());
  const left = POLL_MAX_OPTIONS - filled.length;

  async function submit() {
    if (!valid || busy) return;
    // map the correct option index onto the list without empty rows
    const correctOptions = correct.filter(i => options[i]?.trim())
      .map(i => options.slice(0, i).filter(o => o.trim()).length);
    const clientId = `p${Date.now()}`;
    rememberOwnClientId(clientId);
    setBusy(true);
    try {
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/polls`, {
        question: question.trim(),
        options: filled,
        anonymous: isChannel || anonymous,
        multiple,
        quiz,
        correctOptions: quiz ? correctOptions : undefined,
        allowNewOptions,
        allowVoteChanges: !quiz && allowVoteChanges,
        shuffleOptions,
        explanation: quiz ? explanation.trim() : '',
        closePeriod: limit && deadlineMode === 'period' ? period : null,
        closeAt,
        replyToId,
        clientId,
      });
      addMessage(m, { fromSelf: true });
      onCreated();
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const submitButton = <button className="btn primary" disabled={!valid || busy} onClick={() => void submit()}>{t.poll.create}</button>;
  const fields = (
    <>
      <label className="field">
        <span>{t.poll.question}</span>
        <textarea
          autoFocus={!inline}
          rows={2}
          value={question}
          maxLength={POLL_QUESTION_MAX}
          placeholder={t.poll.questionPlaceholder}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              inputs.current[0]?.focus();
            }
          }}
        />
      </label>

      <div className="settings-caption">{t.poll.options}</div>
      <div className="poll-edit-options">
        {options.map((o, i) => (
          <div key={i} className={`poll-edit-option${quiz && correct.includes(i) ? ' correct' : ''}`}>
            {quiz && (
              <button
                type="button"
                className={`poll-radio${correct.includes(i) ? ' on' : ''}`}
                disabled={!o.trim()}
                aria-pressed={correct.includes(i)}
                onClick={() => setCorrect(list => list.includes(i) ? list.filter(j => j !== i) : multiple ? [...list, i] : [i])}
                aria-label={t.poll.quizPickCorrect}
              >
                {correct.includes(i) && <Check size={14} />}
              </button>
            )}
            <input
              ref={(el) => {
                inputs.current[i] = el;
              }}
              value={o}
              maxLength={POLL_OPTION_MAX}
              placeholder={i === options.length - 1 && o === '' && i >= 2 ? t.poll.addOption : t.poll.optionPlaceholder}
              onChange={(e) => setOption(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  inputs.current[i + 1]?.focus();
                } else if (e.key === 'Backspace' && !o && options.length > 2) {
                  e.preventDefault();
                  removeOption(i);
                  inputs.current[Math.max(0, i - 1)]?.focus();
                }
              }}
            />
            {o && (
              <button type="button" className="icon-btn small" onClick={() => removeOption(i)} aria-label={t.composer.remove}>
                <X size={16} />
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="muted-text small poll-hint">
        {hasDup ? <span className="danger-text">{t.poll.errDuplicate}</span> : left > 0 ? t.poll.optionsLeft(left) : ''}
      </div>

      <div className="settings-group">
        <div className="settings-caption">{t.poll.settings}</div>
        <PollSetting label={t.poll.names} hint={isChannel ? t.poll.anonymousChannel : t.poll.namesHint}
          on={!isChannel && !anonymous} disabled={isChannel} change={v => setAnonymous(!v)} />
        <PollSetting label={t.poll.multiple} hint={t.poll.multipleHint} on={multiple}
          change={v => { setMultiple(v); if (!v) setCorrect(list => list.slice(0, 1)); }} />
        <PollSetting label={t.poll.allowNew} hint={t.poll.allowNewHint} on={allowNewOptions} change={setAllowNewOptions} />
        <PollSetting label={t.poll.allowChanges} hint={t.poll.allowChangesHint} on={!quiz && allowVoteChanges}
          disabled={quiz} change={setAllowVoteChanges} />
        <PollSetting label={t.poll.shuffle} hint={t.poll.shuffleHint} on={shuffleOptions} change={setShuffleOptions} />
        <PollSetting label={t.poll.quiz} hint={t.poll.quizHint} on={quiz} change={setQuiz} />
        {quiz && (
          <label className="field">
            <span>{t.poll.explanation}</span>
            <textarea
              rows={2}
              value={explanation}
              maxLength={POLL_EXPLANATION_MAX}
              placeholder={t.poll.explanationPlaceholder}
              onChange={(e) => setExplanation(e.target.value)}
            />
          </label>
        )}
        {quiz && !correctFilled && <div className="muted-text small">{t.poll.quizPickCorrect}</div>}
        <PollSetting label={t.poll.limitTime} on={limit} change={setLimit} />
        {limit && <>
          <div className="chip-select">
            <button type="button" className={deadlineMode === 'period' ? 'on' : ''} onClick={() => setDeadlineMode('period')}>{t.poll.after}</button>
            <button type="button" className={deadlineMode === 'date' ? 'on' : ''} onClick={() => setDeadlineMode('date')}>{t.poll.atDate}</button>
          </div>
          {deadlineMode === 'period' ? <div className="chip-select">
            {DURATIONS.map(([key, sec]) => (
              <button key={key} type="button" className={period === sec ? 'on' : ''} onClick={() => setPeriod(sec)}>
                {t.poll.duration[key]}
              </button>
            ))}
          </div> : <input aria-label={t.poll.atDate} type="datetime-local" value={date} onChange={e => setDate(e.target.value)} />}
        </>}
      </div>
    </>
  );

  return inline ? <div className="poll-modal poll-inline">{fields}{submitButton}</div>
    : <Modal title={t.poll.createTitle} onClose={onClose} dismissible={!busy} className="poll-modal"
        footer={<><button className="btn text" onClick={onClose} disabled={busy}>{t.common.cancel}</button>{submitButton}</>}>
        {fields}
      </Modal>;
}

function PollSetting({ label, hint, on, change, disabled }: {
  label: string; hint?: string; on: boolean; change: (on: boolean) => void; disabled?: boolean;
}) {
  return <div className="settings-row">
    <div><div>{label}</div>{hint && <small className="muted-text">{hint}</small>}</div>
    <Toggle checked={on} disabled={disabled} label={label} onChange={change} />
  </div>;
}

// ---------- bubble ----------
export const pollVoted = (p: PollDTO) => (p.myVotes?.length ?? 0) > 0;

function pollType(p: PollDTO) {
  if (p.closed) return t.poll.closed;
  if (p.quiz) return p.anonymous ? t.poll.typeAnonQuiz : t.poll.typeQuiz;
  return p.anonymous ? t.poll.typeAnon : t.poll.typePublic;
}

/** Percentages that add up to 100 (largest remainder), like Telegram. */
function percents(p: PollDTO): number[] {
  const total = p.options.reduce((a, o) => a + o.voters, 0);
  if (!total) return p.options.map(() => 0);
  const raw = p.options.map((o) => (o.voters * 100) / total);
  const base = raw.map(Math.floor);
  let rest = 100 - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    if (raw[i]! > 0) {
      base[i]!++;
      rest--;
    }
  }
  return base;
}

function optionOrder(length: number, poll: number, viewer: number, shuffle?: boolean) {
  const indices = Array.from({ length }, (_, i) => i);
  if (!shuffle) return indices;
  const rank = (option: number) => {
    let value = Math.imul(poll, 0x9e3779b1) ^ Math.imul(viewer, 0x85ebca77) ^ Math.imul(option + 1, 0xc2b2ae3d);
    value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
    return (value ^ (value >>> 16)) >>> 0;
  };
  return indices.sort((a, b) => rank(a) - rank(b) || a - b);
}

export function PollView({ msg, disabled }: { msg: MessageDTO; disabled?: boolean }) {
  const poll = msg.poll!;
  const viewer = useStore(s => s.me?.id ?? 0);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [voters, setVoters] = useState(false);
  const [editing, setEditing] = useState(false);
  const [newOption, setNewOption] = useState<string | null>(null);
  const [, tick] = useState(0);
  const voted = pollVoted(poll);
  const closed = poll.closed || (!!poll.closeAt && poll.closeAt <= Date.now());
  const canVote = !closed && !disabled && (!voted || editing);
  const pct = percents(poll);
  const order = optionOrder(poll.options.length, poll.id, viewer, poll.shuffleOptions);
  const correct = poll.correctOptions ?? (poll.correctOption == null ? [] : [poll.correctOption]);
  const score = voted && correct.length ? poll.myVotes!.filter(i => correct.includes(i)).length : null;

  useEffect(() => {
    if (!poll.closeAt || closed) return;
    const id = setTimeout(() => tick(x => x + 1), Math.min(30_000, Math.max(0, poll.closeAt - Date.now())));
    return () => clearTimeout(id);
  });

  async function submit(path: string, body: { options: number[] } | { text: string }) {
    if (busy || disabled || closed || msg.id < 0) return;
    setBusy(true);
    try {
      updatePoll(await post<PollDTO>(`/api/messages/${msg.id}/${path}`, body));
      if ('options' in body) {
        setPicked([]);
        setEditing(false);
      } else setNewOption(null);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }
  const vote = (options: number[]) => void submit('vote', { options });

  return (
    <div className="poll" onClick={e => !disabled && e.stopPropagation()}>
      <div className="poll-question">{poll.question}</div>
      <div className="poll-type">
        {pollType(poll)}
        {poll.closeAt && !closed && <span> · {t.poll.timeLeft(timeLeft(poll.closeAt - Date.now()))}</span>}
        {score !== null && <span> · {t.poll.score(score, correct.length)}</span>}
      </div>
      <div className="poll-options">
        {order.map(i => {
          const option = poll.options[i]!;
          const mine = poll.myVotes?.includes(i);
          const isCorrect = correct.includes(i);
          const wrong = !!(mine && correct.length && !isCorrect);
          const on = picked.includes(i);
          const details = <>
            <div className="poll-result-body">
              <span className="poll-result-text">{option.text}
                {(isCorrect || (mine && !poll.quiz)) && <Check size={14} className="poll-check" />}
                {wrong && <X size={14} className="poll-check" />}
              </span>
              {(closed || poll.totalVoters > 0) && <span className="poll-bar"><i style={{ width: `${pct[i]}%` }} /></span>}
            </div>
            {(closed || poll.totalVoters > 0) && <span className="poll-pct">{pct[i]}%</span>}
          </>;
          if (!canVote) return <div key={i} className={`poll-result${isCorrect ? ' correct' : ''}${wrong ? ' wrong' : ''}`}>{details}</div>;
          return <button type="button" key={i} className={`poll-option${on ? ' on' : ''}`} disabled={busy}
            aria-pressed={poll.multiple ? on : undefined}
            onClick={() => poll.multiple ? setPicked(list => on ? list.filter(x => x !== i) : [...list, i]) : vote([i])}>
            <span className={`poll-mark${poll.multiple ? ' square' : ''}${on ? ' on' : ''}`}>{on && <Check size={12} />}</span>
            {details}
          </button>;
        })}
      </div>
      {poll.quiz && poll.explanation && <div className="poll-explanation"><Lightbulb size={16} /><span>{poll.explanation}</span></div>}
      {newOption !== null && !closed && <form className="poll-add" onSubmit={e => {
        e.preventDefault();
        if (newOption.trim()) void submit('poll/options', { text: newOption.trim() });
      }}>
        <input aria-label={t.poll.addOption} maxLength={POLL_OPTION_MAX} autoFocus value={newOption} onChange={e => setNewOption(e.target.value)} />
        <button className="btn" disabled={!newOption.trim() || busy}>{t.poll.addOption}</button>
        <button type="button" className="icon-btn" aria-label={t.common.cancel} onClick={() => setNewOption(null)}><X size={16} /></button>
      </form>}
      <div className="poll-foot">
        {canVote && poll.multiple && <button className="poll-action" disabled={!picked.length || busy} onClick={() => vote(picked)}>{t.poll.vote}</button>}
        {!closed && voted && (poll.allowVoteChanges ?? !poll.quiz) && !disabled && (
          editing ? <button className="poll-action" onClick={() => { setEditing(false); setPicked([]); }}>{t.common.cancel}</button>
            : <button className="poll-action" onClick={() => { setPicked(poll.myVotes ?? []); setEditing(true); }}>{t.poll.editVote}</button>
        )}
        {poll.allowNewOptions && !closed && !disabled && poll.options.length < POLL_MAX_OPTIONS && newOption === null &&
          <button className="poll-action" onClick={() => setNewOption('')}>{t.poll.addOption}</button>}
        {!poll.anonymous && poll.totalVoters > 0
          ? <button className="poll-action" disabled={disabled} onClick={() => setVoters(true)}>{t.poll.viewResults}</button>
          : <span className="poll-count">{poll.quiz ? t.poll.answers(poll.totalVoters) : t.poll.votes(poll.totalVoters)}</span>}
      </div>
      {voters && <PollVotersModal msg={msg} onClose={() => setVoters(false)} />}
    </div>
  );
}

export function PollVotersModal({ msg, onClose }: { msg: MessageDTO; onClose: () => void }) {
  const poll = msg.poll!;
  const [data, setData] = useState<PollVotersDTO[] | null>(null);
  const pct = percents(poll);

  useEffect(() => {
    get<PollVotersDTO[]>(`/api/messages/${msg.id}/poll/voters`)
      .then(setData)
      .catch((e) => {
        toastError(e);
        onClose();
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg.id, poll]);

  return (
    <Modal title={t.poll.resultsTitle} onClose={onClose} className="picker-modal">
      <div className="poll-voters-q">{poll.question}</div>
      {!data && <Spinner />}
      {data?.map((d) => (
        <div key={d.option} className="poll-voters-group">
          <div className="list-section">
            <span>{poll.options[d.option]?.text}</span>
            <span>
              {pct[d.option]}% · {d.users.length}
            </span>
          </div>
          {!d.users.length && <div className="list-hint">{t.poll.noVoters}</div>}
          {d.users.map((u) => (
            <div key={u.id} className="chat-item compact">
              <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={36} />
              <div className="chat-item-body">
                <span className="chat-item-title"><UserName user={u} /></span>
              </div>
            </div>
          ))}
        </div>
      ))}
    </Modal>
  );
}

export async function stopPoll(msg: MessageDTO) {
  try {
    updatePoll(await post<PollDTO>(`/api/messages/${msg.id}/poll/stop`));
    toast(t.chat.pollStopped);
  } catch (e) {
    toastError(e);
  }
}

export async function retractVote(msg: MessageDTO) {
  try {
    updatePoll(await post<PollDTO>(`/api/messages/${msg.id}/vote`, { options: [] }));
  } catch (e) {
    toastError(e);
  }
}
