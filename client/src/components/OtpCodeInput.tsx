import { RefreshCw } from 'lucide-react';
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';

interface OtpCodeInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  autoFocus?: boolean;
  length?: number;
}

/**
 * Clean 6-cell numeric OTP code input:
 * - auto-advances on digit entry & submits when all 6 digits are filled
 * - supports pasting a 6-digit code into any cell (even with spaces or text around it)
 * - Backspace clears or steps back, ArrowLeft/ArrowRight navigate between cells
 */
export function OtpCodeInput({
  value,
  onChange,
  onComplete,
  disabled = false,
  hasError = false,
  autoFocus = true,
  length = 6,
}: OtpCodeInputProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const lastCompletedRef = useRef('');

  const digits = Array.from({ length }, (_, i) => {
    const ch = value[i];
    return ch && /^\d$/.test(ch) ? ch : '';
  });

  useEffect(() => {
    if (autoFocus && !disabled) {
      const idx = Math.min(value.length, length - 1);
      refs.current[idx]?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFocus]);

  useEffect(() => {
    if (value.length !== length || /\D/.test(value)) {
      lastCompletedRef.current = '';
    }
  }, [value, length]);

  function emit(nextDigits: string[], focusIdx?: number) {
    const joined = nextDigits.map(d => d || ' ').join('').trimEnd();
    onChange(joined);
    if (focusIdx !== undefined && focusIdx >= 0 && focusIdx < length) {
      refs.current[focusIdx]?.focus();
      refs.current[focusIdx]?.select();
    }
    if (nextDigits.every((d) => d !== '') && joined.length === length && lastCompletedRef.current !== joined) {
      lastCompletedRef.current = joined;
      onComplete?.(joined);
    }
  }

  function handleChange(index: number, raw: string) {
    if (disabled) return;
    const onlyDigits = raw.replace(/\D/g, '');
    if (!onlyDigits) {
      const next = [...digits];
      next[index] = '';
      onChange(next.map(d => d || ' ').join('').trimEnd());
      return;
    }
    if (onlyDigits.length > 1) {
      const next = [...digits];
      let cursor = onlyDigits.length >= length ? 0 : index;
      for (const ch of onlyDigits) {
        if (cursor >= length) break;
        next[cursor++] = ch;
      }
      emit(next, Math.min(cursor, length - 1));
      return;
    }
    const next = [...digits];
    next[index] = onlyDigits[0]!;
    emit(next, index < length - 1 ? index + 1 : index);
  }

  function handleKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = '';
        onChange(next.map(d => d || ' ').join('').trimEnd());
      } else if (index > 0) {
        next[index - 1] = '';
        onChange(next.map(d => d || ' ').join('').trimEnd());
        refs.current[index - 1]?.focus();
      }
      return;
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      refs.current[index - 1]?.focus();
      refs.current[index - 1]?.select();
    } else if (e.key === 'ArrowRight' && index < length - 1) {
      e.preventDefault();
      refs.current[index + 1]?.focus();
      refs.current[index + 1]?.select();
    }
  }

  function handlePaste(index: number, e: ClipboardEvent<HTMLInputElement>) {
    if (disabled) return;
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    const next = [...digits];
    let start = pasted.length >= length ? 0 : index;
    for (const ch of pasted.slice(0, length)) {
      if (start >= length) break;
      next[start++] = ch;
    }
    emit(next, Math.min(start, length - 1));
  }

  return (
    <div className={`otp-grid${hasError ? ' otp-error' : ''}`} role="group" aria-label="Код подтверждения из 6 цифр">
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={length}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          value={digit}
          aria-label={`Цифра ${i + 1}`}
          className={`otp-cell${digit ? ' filled' : ''}`}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => handlePaste(i, e)}
        />
      ))}
    </div>
  );
}

export function useCooldownTimer(initialSeconds = 0) {
  const [seconds, setSeconds] = useState(initialSeconds);

  useEffect(() => {
    if (seconds <= 0) return;
    const id = window.setInterval(() => {
      setSeconds((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [seconds]);

  return [seconds, setSeconds] as const;
}

export function ResendCodeBar({
  secondsLeft,
  busy,
  onResend,
}: {
  secondsLeft: number;
  busy?: boolean;
  onResend: () => void;
}) {
  const mm = Math.floor(secondsLeft / 60);
  const ss = String(secondsLeft % 60).padStart(2, '0');
  return (
    <div className="otp-resend">
      {secondsLeft > 0 ? (
        <span className="muted-text small">
          Отправить код повторно через <b>{mm}:{ss}</b>
        </span>
      ) : (
        <button type="button" className="btn text small otp-resend-btn" disabled={busy} onClick={onResend}>
          <RefreshCw size={14} />
          <span>Отправить код повторно</span>
        </button>
      )}
    </div>
  );
}
