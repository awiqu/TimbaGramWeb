import type { MeDTO } from '@timba/shared';
import { ArrowLeft, KeyRound, LogOut, Mail, MailCheck, ShieldCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { ApiError, post } from '../lib/api';
import { fullName } from '../lib/format';
import { logout, setMe, toast, useStore } from '../store';
import { OtpCodeInput, ResendCodeBar, useCooldownTimer } from './OtpCodeInput';
import { Avatar, Modal } from './ui';

interface CodeSent {
  ok: true;
  email?: string;
  maskedEmail?: string;
  cooldownSec: number;
  expiresInSec: number;
}

/**
 * Mandatory full-screen gate for older accounts without a bound email address.
 * Every regular user must attach & confirm an email to continue; only @admin may defer for the session.
 */
export function BindEmailGate() {
  const me = useStore((s) => s.me);
  const [adminSkipped, setAdminSkipped] = useState(false);
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useCooldownTimer(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!me || me.email || me.impersonator || (me.isAdmin && adminSkipped)) {
    return null;
  }

  function handleErr(err: unknown) {
    if (err instanceof ApiError) {
      const retry = Number(err.data?.retryAfterSec);
      if (retry > 0) setCooldown(retry);
    }
    setError(err instanceof Error ? err.message : 'Ошибка');
  }

  async function requestCode(e?: FormEvent) {
    e?.preventDefault();
    if (!email.trim() || busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await post<CodeSent>('/api/me/email/send-code', {
        email: email.trim().toLowerCase(),
      });
      setCode('');
      setCooldown(res.cooldownSec || 60);
      setStep('code');
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(otpOverride?: string) {
    const finalCode = (otpOverride ?? code).trim();
    if (finalCode.length !== 6 || busy) return;
    setError('');
    setBusy(true);
    try {
      const updated = await post<MeDTO>('/api/me/email/confirm', {
        email: email.trim().toLowerCase(),
        code: finalCode,
      });
      setMe(updated);
      toast('Почта успешно привязана');
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="email-gate-backdrop" role="dialog" aria-modal="true" aria-label="Привязка электронной почты">
      <div className="email-gate-card">
        <div className="email-gate-user">
          <Avatar id={me.id} name={fullName(me)} fileId={me.avatarFileId} size={44} />
          <div className="email-gate-user-meta">
            <b>{fullName(me)}</b>
            <small className="muted-text">@{me.username}</small>
          </div>
          <button type="button" className="btn text small" onClick={() => void logout()} title="Выйти из аккаунта">
            <LogOut size={16} />
            <span>Выйти</span>
          </button>
        </div>

        {step === 'email' ? (
          <form onSubmit={requestCode} className="email-gate-body">
            <div className="otp-hero-badge">
              <ShieldCheck size={28} />
            </div>
            <h2>Привяжите электронную почту</h2>
            <p className="muted-text center otp-subtitle">
              Теперь для всех аккаунтов требуется подтверждённая почта — она защищает профиль и позволяет в любой момент восстановить пароль.
            </p>

            <label className="field">
              <span>Ваша электронная почта</span>
              <div className="input-prefix">
                <b>
                  <Mail size={16} />
                </b>
                <input
                  autoFocus
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="off"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value.replace(/\s/g, ''));
                    if (error) setError('');
                  }}
                  placeholder="you@example.ru"
                  required
                />
              </div>
            </label>

            {error && <div className="form-error">{error}</div>}

            <button className="btn primary block" disabled={busy || !email.trim()}>
              {busy ? 'Отправляем код…' : 'Получить код подтверждения'}
            </button>

            {me.isAdmin && (
              <button type="button" className="btn text block small" onClick={() => setAdminSkipped(true)}>
                Отложить сейчас (только для @admin)
              </button>
            )}
          </form>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void confirmCode();
            }}
            className="email-gate-body"
          >
            <div className="otp-hero-badge">
              <MailCheck size={28} />
            </div>
            <h2>Введите код из письма</h2>
            <p className="muted-text center otp-subtitle">
              Код отправлен на адрес
              <span className="otp-email-pill">{email.trim().toLowerCase()}</span>
            </p>

            <OtpCodeInput
              value={code}
              onChange={(v) => {
                setCode(v);
                if (error) setError('');
              }}
              onComplete={(v) => void confirmCode(v)}
              disabled={busy}
              hasError={Boolean(error)}
            />

            {error && <div className="form-error center">{error}</div>}

            <button className="btn primary block" disabled={busy || code.length !== 6}>
              {busy ? 'Проверяем…' : 'Подтвердить и продолжить'}
            </button>

            <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void requestCode()} />

            <button
              type="button"
              className="btn text block otp-back-btn"
              disabled={busy}
              onClick={() => {
                setError('');
                setStep('email');
              }}
            >
              <ArrowLeft size={16} />
              <span>Указать другую почту</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/** Modal inside Settings -> Profile Edit to bind or change the user's email via a 6-digit code. */
export function ChangeEmailModal({ currentEmail, onClose }: { currentEmail: string | null; onClose: () => void }) {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useCooldownTimer(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function handleErr(err: unknown) {
    if (err instanceof ApiError) {
      const retry = Number(err.data?.retryAfterSec);
      if (retry > 0) setCooldown(retry);
    }
    setError(err instanceof Error ? err.message : 'Ошибка');
  }

  async function sendCode(e?: FormEvent) {
    e?.preventDefault();
    if (!email.trim() || busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await post<CodeSent>('/api/me/email/send-code', {
        email: email.trim().toLowerCase(),
      });
      setCode('');
      setCooldown(res.cooldownSec || 60);
      setStep('code');
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(otpOverride?: string) {
    const finalCode = (otpOverride ?? code).trim();
    if (finalCode.length !== 6 || busy) return;
    setError('');
    setBusy(true);
    try {
      const updated = await post<MeDTO>('/api/me/email/confirm', {
        email: email.trim().toLowerCase(),
        code: finalCode,
      });
      setMe(updated);
      toast(currentEmail ? 'Почта успешно изменена' : 'Почта успешно привязана');
      onClose();
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={currentEmail ? 'Смена электронной почты' : 'Привязка электронной почты'} onClose={onClose}>
      {step === 'email' ? (
        <form onSubmit={sendCode} className="otp-modal-form">
          {currentEmail && (
            <div className="muted-text small" style={{ marginBottom: 8 }}>
              Текущая почта: <b>{currentEmail}</b>
            </div>
          )}
          <label className="field">
            <span>Новый адрес почты</span>
            <div className="input-prefix">
              <b>
                <Mail size={16} />
              </b>
              <input
                autoFocus
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value.replace(/\s/g, ''));
                  if (error) setError('');
                }}
                placeholder="you@example.ru"
                required
              />
            </div>
            <small className="muted-text">Мы отправим 6-значный код подтверждения на новый адрес.</small>
          </label>
          {error && <div className="form-error">{error}</div>}
          <button className="btn primary block" disabled={busy || !email.trim()}>
            {busy ? 'Отправляем код…' : 'Получить код подтверждения'}
          </button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
          className="otp-modal-form"
        >
          <p className="muted-text center otp-subtitle">
            Введите 6-значный код, отправленный на
            <span className="otp-email-pill">{email.trim().toLowerCase()}</span>
          </p>
          <OtpCodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError('');
            }}
            onComplete={(v) => void confirm(v)}
            disabled={busy}
            hasError={Boolean(error)}
          />
          {error && <div className="form-error center">{error}</div>}
          <button className="btn primary block" disabled={busy || code.length !== 6}>
            {busy ? 'Проверяем…' : 'Подтвердить почту'}
          </button>
          <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void sendCode()} />
          <button
            type="button"
            className="btn text block otp-back-btn"
            disabled={busy}
            onClick={() => {
              setError('');
              setStep('email');
            }}
          >
            <ArrowLeft size={16} />
            <span>Изменить адрес</span>
          </button>
        </form>
      )}
    </Modal>
  );
}

/** Modal inside Settings -> Change Password to confirm user-initiated password change via email code. */
export function ConfirmPasswordChangeModal({
  oldPassword,
  newPassword,
  maskedEmail,
  initialCooldown,
  onSuccess,
  onClose,
}: {
  oldPassword: string;
  newPassword: string;
  maskedEmail: string;
  initialCooldown: number;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useCooldownTimer(initialCooldown || 60);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  function handleErr(err: unknown) {
    if (err instanceof ApiError) {
      const retry = Number(err.data?.retryAfterSec);
      if (retry > 0) setCooldown(retry);
    }
    setError(err instanceof Error ? err.message : 'Ошибка');
  }

  async function resend() {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const res = await post<CodeSent>('/api/me/password/send-code', { oldPassword, newPassword });
      setCooldown(res.cooldownSec || 60);
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(otpOverride?: string) {
    const finalCode = (otpOverride ?? code).trim();
    if (finalCode.length !== 6 || busy) return;
    setError('');
    setBusy(true);
    try {
      await post('/api/me/password', { oldPassword, newPassword, code: finalCode });
      onSuccess();
    } catch (err) {
      handleErr(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Подтвердите смену пароля" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void confirm();
        }}
        className="otp-modal-form"
      >
        <div className="otp-hero-badge small">
          <KeyRound size={22} />
        </div>
        <p className="muted-text center otp-subtitle">
          Введите 6-значный код подтверждения, отправленный на вашу почту
          <span className="otp-email-pill">{maskedEmail}</span>
        </p>
        <OtpCodeInput
          value={code}
          onChange={(v) => {
            setCode(v);
            if (error) setError('');
          }}
          onComplete={(v) => void confirm(v)}
          disabled={busy}
          hasError={Boolean(error)}
        />
        {error && <div className="form-error center">{error}</div>}
        <button className="btn primary block" disabled={busy || code.length !== 6}>
          {busy ? 'Сменяем пароль…' : 'Подтвердить и сменить пароль'}
        </button>
        <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void resend()} />
      </form>
    </Modal>
  );
}
