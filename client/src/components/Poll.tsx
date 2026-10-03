import type { ChatDTO, MessageDTO, PollDTO, PollVotersDTO } from '@timba/shared';
import { POLL_EXPLANATION_MAX, POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX } from '@timba/shared';
import { Check, Lightbulb, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import { fullName, timeLeft } from '../lib/format';
import { addMessage, rememberOwnClientId, toast, toastError, updatePoll } from '../store';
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
}: {
  chat: ChatDTO;
  replyToId: number | null;
  onClose: () => void;
  onCreated: () => void;
}) {
  const isChannel = chat.type === 'channel';
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '', '']);
  const [anonymous, setAnonymous] = useState(true);
  const [multiple, setMultiple] = useState(false);
  const [quiz, setQuiz] = useState(false);
  const [correct, setCorrect] = useState<number | null>(null);
  const [explanation, setExplanation] = useState('');
  const [limit, setLimit] = useState(false);
  const [period, setPeriod] = useState(86400);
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
    setCorrect((c) => (c === null || c === i ? null : c > i ? c - 1 : c));
  }

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const hasDup = new Set(filled.map((o) => o.toLowerCase())).size !== filled.length;
  const correctFilled = correct !== null && !!options[correct]?.trim();
  const valid = !!question.trim() && filled.length >= 2 && !hasDup && (!quiz || correctFilled);
  const left = POLL_MAX_OPTIONS - filled.length;

  async function submit() {
    if (!valid || busy) return;
    // map the correct option index onto the list without empty rows
    const correctOption =
      quiz && correct !== null ? options.slice(0, correct).filter((o) => o.trim()).length : null;
    const clientId = `p${Date.now()}`;
    rememberOwnClientId(clientId);
    setBusy(true);
    try {
      const m = await post<MessageDTO>(`/api/chats/${chat.id}/polls`, {
        question: question.trim(),
        options: filled,
        anonymous: isChannel || anonymous,
        multiple: !quiz && multiple,
        quiz,
        correctOption,
        explanation: quiz ? explanation.trim() : '',
        closePeriod: limit ? period : null,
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

  return (
    <Modal
      title={t.poll.createTitle}
      onClose={onClose}
      className="poll-modal"
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            {t.common.cancel}
          </button>
          <button className="btn text" disabled={!valid || busy} onClick={() => void submit()}>
            {t.poll.create}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t.poll.question}</span>
        <textarea
          autoFocus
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
          <div key={i} className={`poll-edit-option${quiz && correct === i ? ' correct' : ''}`}>
            {quiz && (
              <button
                type="button"
                className={`poll-radio${correct === i ? ' on' : ''}`}
                disabled={!o.trim()}
                onClick={() => setCorrect(i)}
                aria-label={t.poll.quizPickCorrect}
              >
                {correct === i && <Check size={14} />}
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
        <div className="settings-row">
          <div>
            <div>{t.poll.anonymous}</div>
            <small className="muted-text">{isChannel ? t.poll.anonymousChannel : t.poll.anonymousHint}</small>
          </div>
          <Toggle checked={isChannel || anonymous} disabled={isChannel} onChange={setAnonymous} />
        </div>
        <div className="settings-row">
          <div>
            <div>{t.poll.multiple}</div>
            <small className="muted-text">{t.poll.multipleHint}</small>
          </div>
          <Toggle
            checked={multiple && !quiz}
            disabled={quiz}
            onChange={(v) => {
              setMultiple(v);
              if (v) setQuiz(false);
            }}
          />
        </div>
        <div className="settings-row">
          <div>
            <div>{t.poll.quiz}</div>
            <small className="muted-text">{t.poll.quizHint}</small>
          </div>
          <Toggle
            checked={quiz}
            onChange={(v) => {
              setQuiz(v);
              if (v) setMultiple(false);
            }}
          />
        </div>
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
        <div className="settings-row">
          <span>{t.poll.limitTime}</span>
          <Toggle checked={limit} onChange={setLimit} />
        </div>
        {limit && (
          <div className="chip-select">
            {DURATIONS.map(([key, sec]) => (
              <button key={key} type="button" className={period === sec ? 'on' : ''} onClick={() => setPeriod(sec)}>
                {t.poll.duration[key]}
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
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

export function PollView({ msg, disabled }: { msg: MessageDTO; disabled?: boolean }) {
  const poll = msg.poll!;
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [voters, setVoters] = useState(false);
  const [, tick] = useState(0);
  const voted = pollVoted(poll);
  const expired = !!poll.closeAt && poll.closeAt <= Date.now();
  const closed = poll.closed || expired;
  const showResults = voted || closed;
  const pct = percents(poll);
  const max = Math.max(...poll.options.map((o) => o.voters));

  useEffect(() => {
    if (!poll.closeAt || poll.closed) return;
    const id = setInterval(() => tick((x) => x + 1), 30_000);
    return () => clearInterval(id);
  }, [poll.closeAt, poll.closed]);

  async function vote(options: number[]) {
    if (busy || disabled || msg.id < 0) return;
    setBusy(true);
    try {
      updatePoll(await post<PollDTO>(`/api/messages/${msg.id}/vote`, { options }));
      setPicked([]);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  const quizResult = poll.quiz && voted && poll.correctOption != null ? poll.myVotes!.includes(poll.correctOption) : null;

  return (
    <div className="poll" onClick={(e) => !disabled && e.stopPropagation()}>
      <div className="poll-question">{poll.question}</div>
      <div className="poll-type">
        {pollType(poll)}
        {poll.closeAt && !closed && <span> · {t.poll.timeLeft(timeLeft(poll.closeAt - Date.now()))}</span>}
        {quizResult !== null && (
          <span className={quizResult ? 'poll-ok' : 'poll-bad'}> · {quizResult ? t.poll.correct : t.poll.wrong}</span>
        )}
      </div>
      <div className="poll-options">
        {poll.options.map((o, i) => {
          const mine = poll.myVotes?.includes(i);
          const isCorrect = poll.quiz && poll.correctOption === i;
          const wrong = poll.quiz && mine && poll.correctOption != null && !isCorrect;
          if (showResults) {
            return (
              <div key={i} className={`poll-result${isCorrect ? ' correct' : ''}${wrong ? ' wrong' : ''}`}>
                <span className="poll-pct">{pct[i]}%</span>
                <div className="poll-result-body">
                  <div className="poll-result-text">
                    {o.text}
                    {mine && !poll.quiz && <Check size={14} className="poll-check" />}
                    {isCorrect && <Check size={14} className="poll-check" />}
                    {wrong && <X size={14} className="poll-check" />}
                  </div>
                  <div className="poll-bar">
                    <i style={{ width: `${o.voters && max ? Math.max(2, (o.voters / max) * 100) : 0}%` }} />
                  </div>
                </div>
              </div>
            );
          }
          const on = picked.includes(i);
          return (
            <button
              key={i}
              type="button"
              className={`poll-option${on ? ' on' : ''}`}
              disabled={busy || disabled}
              onClick={() =>
                poll.multiple ? setPicked((p) => (on ? p.filter((x) => x !== i) : [...p, i])) : void vote([i])
              }
            >
              <span className={`poll-mark${poll.multiple ? ' square' : ''}${on ? ' on' : ''}`}>{on && <Check size={12} />}</span>
              <span>{o.text}</span>
            </button>
          );
        })}
      </div>
      {showResults && poll.quiz && poll.explanation && (
        <div className="poll-explanation">
          <Lightbulb size={16} />
          <span>{poll.explanation}</span>
        </div>
      )}
      <div className="poll-foot">
        {!showResults && poll.multiple ? (
          <button className="poll-action" disabled={!picked.length || busy || disabled} onClick={() => void vote(picked)}>
            {t.poll.vote}
          </button>
        ) : showResults && !poll.anonymous && poll.totalVoters > 0 ? (
          <button className="poll-action" disabled={disabled} onClick={() => setVoters(true)}>
            {t.poll.viewResults}
          </button>
        ) : (
          <span className="poll-count">{poll.quiz ? t.poll.answers(poll.totalVoters) : t.poll.votes(poll.totalVoters)}</span>
        )}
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
  }, [msg.id, poll.totalVoters]);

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
