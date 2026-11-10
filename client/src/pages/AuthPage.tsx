import type { MeDTO } from '@timba/shared';
import { APP_NAME } from '@timba/shared';
import { ArrowLeft, Eye, EyeOff, KeyRound, Mail, MailCheck } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { AuthAccounts } from '../components/Accounts';
import { OtpCodeInput, ResendCodeBar, useCooldownTimer } from '../components/OtpCodeInput';
import { ApiError, post } from '../lib/api';
import { themedLogoUrl } from '../lib/branding';
import { setMe, toast, useStore } from '../store';
import { t } from '../strings';

type AuthView = 'login-code' | 'login' | 'register' | 'register-code' | 'forgot-request' | 'forgot-code' | 'forgot-newpass';

interface CodeSentResponse {
  ok: true;
  email?: string;
  maskedEmail?: string;
  cooldownSec: number;
  expiresInSec: number;
}

export default function AuthPage() {
  const status = useStore((s) => s.status);
  const [view, setView] = useState<AuthView>('login');

  // Login & Registration fields
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');

  // OTP & Password Reset fields
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [remember, setRemember] = useState(false);
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPassword2, setNewPassword2] = useState('');
  const [cooldown, setCooldown] = useCooldownTimer(0);

  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const appName = status?.appName ?? APP_NAME;
  const registrationOpen = status?.registrationOpen !== false;

  const isEmailIdentifier = (val: string) => val.includes('@') && !val.startsWith('@');

  function handleApiErr(err: unknown) {
    if (err instanceof ApiError) {
      if (err.code === 'banned') return;
      const retry = Number(err.data?.retryAfterSec);
      if (retry > 0) setCooldown(retry);
    }
    setError(err instanceof Error ? err.message : t.common.error);
  }

  async function submitLogin(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const me = await post<MeDTO | { twoFactorRequired: true; challenge: string; maskedEmail: string; cooldownSec: number }>('/api/auth/login', {
        username: identifier.trim(),
        password,
      });
      if ('twoFactorRequired' in me) { setChallenge(me.challenge); setMaskedEmail(me.maskedEmail); setCooldown(me.cooldownSec); setCode(''); setView('login-code'); return; }
      setMe(me);
      useStore.setState({ phase: 'main' });
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifyLogin() {
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy(true); setError('');
    try {
      const me = await post<MeDTO>('/api/auth/login/verify', { challenge, code, remember });
      setPassword(''); setMe(me); useStore.setState({ phase: 'main' });
    } catch (e) { handleApiErr(e); } finally { setBusy(false); }
  }
  async function resendLogin() {
    setBusy(true); setError('');
    try {
      const r = await post<{ challenge: string; cooldownSec: number }>('/api/auth/login/resend', { challenge });
      setChallenge(r.challenge); setCooldown(r.cooldownSec); setCode('');
    } catch (e) { handleApiErr(e); } finally { setBusy(false); }
  }

  async function requestRegisterCode(e?: FormEvent) {
    e?.preventDefault();
    setError('');
    if (password !== password2) {
      setError(t.auth.passwordsMismatch);
      return;
    }
    setBusy(true);
    try {
      const res = await post<CodeSentResponse>('/api/auth/register/send-code', {
        username,
        email: email.trim().toLowerCase(),
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
      });
      setCode('');
      setCooldown(res.cooldownSec || 60);
      setView('register-code');
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmRegister(otpOverride?: string) {
    const finalCode = (otpOverride ?? code).trim();
    if (!/^\d{6}$/.test(finalCode) || busy) return;
    setError('');
    setBusy(true);
    try {
      const me = await post<MeDTO>('/api/auth/register', {
        username,
        email: email.trim().toLowerCase(),
        code: finalCode,
        password,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
      });
      setMe(me);
      useStore.setState({ phase: 'main' });
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function requestResetCode(e?: FormEvent) {
    e?.preventDefault();
    if (!resetIdentifier.trim()) return;
    setError('');
    setBusy(true);
    try {
      const res = await post<CodeSentResponse>('/api/auth/password-reset/send-code', {
        identifier: resetIdentifier.trim(),
      });
      setMaskedEmail(res.maskedEmail ?? resetIdentifier.trim());
      setCode('');
      setCooldown(res.cooldownSec || 60);
      setView('forgot-code');
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifyResetCode(otpOverride?: string) {
    const finalCode = (otpOverride ?? code).trim();
    if (!/^\d{6}$/.test(finalCode) || busy) return;
    setError('');
    setBusy(true);
    try {
      await post('/api/auth/password-reset/verify', {
        identifier: resetIdentifier.trim(),
        code: finalCode,
      });
      setView('forgot-newpass');
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmResetPassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== newPassword2) {
      setError(t.auth.passwordsMismatch);
      return;
    }
    setBusy(true);
    try {
      const me = await post<MeDTO>('/api/auth/password-reset/confirm', {
        identifier: resetIdentifier.trim(),
        code: code.trim(),
        newPassword,
      });
      setMe(me);
      useStore.setState({ phase: 'main' });
      toast('Пароль успешно обновлён');
    } catch (err) {
      handleApiErr(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      {view === 'login-code' && <form className="auth-card" onSubmit={e => { e.preventDefault(); void verifyLogin(); }}>
        <button type="button" className="icon-btn" aria-label={t.common.back} onClick={() => { setView('login'); setCode(''); setError(''); }}><ArrowLeft /></button>
        <MailCheck size={48} className="ai-heading" /><h2>{t.enhance.twoFactor}</h2><p className="muted-text">{maskedEmail}</p>
        <OtpCodeInput value={code} onChange={setCode} disabled={busy} />
        <label className="check-row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />{t.enhance.trust}</label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy || !/^\d{6}$/.test(code)}>{t.auth.login}</button>
        <button type="button" className="btn text block" disabled={busy || cooldown > 0} onClick={() => void resendLogin()}>{t.enhance.sendCode}{cooldown > 0 ? ` (${cooldown})` : ''}</button>
      </form>}

      {view === 'login' && (
        <form className="auth-card" onSubmit={submitLogin}>
          <img src={themedLogoUrl(useStore.getState().status)} alt="" className="auth-logo" />
          <h1>{appName}</h1>
          <p className="muted-text center">Войдите по @имени пользователя или почте</p>
          <AuthAccounts />

          <label className="field">
            <span>Имя пользователя или Email</span>
            <div className="input-prefix">
              <b>{isEmailIdentifier(identifier) ? <Mail size={16} /> : '@'}</b>
              <input
                autoFocus
                autoComplete="username"
                autoCapitalize="off"
                spellCheck={false}
                value={identifier}
                onChange={(e) => {
                  const v = e.target.value.replace(/\s/g, '');
                  setIdentifier(v.startsWith('@') && !v.slice(1).includes('@') ? v.slice(1) : v);
                }}
                placeholder="username или mail@example.ru"
                required
              />
            </div>
          </label>

          <div className="field">
            <div className="field-label-row">
              <span>{t.auth.password}</span>
              <button
                type="button"
                className="field-inline-link"
                onClick={() => {
                  setResetIdentifier(identifier);
                  setError('');
                  setView('forgot-request');
                }}
              >
                Забыли пароль?
              </button>
            </div>
            <div className="input-suffix">
              <input
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} tabIndex={-1}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy}>
            {busy ? '…' : t.auth.login}
          </button>

          {registrationOpen ? (
            <button
              type="button"
              className="btn text block"
              onClick={() => {
                setView('register');
                setError('');
              }}
            >
              {t.auth.toRegister}
            </button>
          ) : (
            <p className="muted-text center small">{t.auth.registrationClosed}</p>
          )}
        </form>
      )}

      {view === 'register' && (
        <form className="auth-card" onSubmit={requestRegisterCode}>
          <img src={themedLogoUrl(useStore.getState().status)} alt="" className="auth-logo" />
          <h1>{appName}</h1>
          <p className="muted-text center">{t.auth.registerSubtitle}</p>

          <label className="field">
            <span>{t.auth.username}</span>
            <div className="input-prefix">
              <b>@</b>
              <input
                autoFocus
                autoComplete="username"
                autoCapitalize="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value.replace(/^@/, '').replace(/\s/g, ''))}
                placeholder="username"
                required
              />
            </div>
          </label>

          <label className="field">
            <span>Электронная почта</span>
            <div className="input-prefix">
              <b>
                <Mail size={16} />
              </b>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="off"
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value.replace(/\s/g, ''))}
                placeholder="you@example.ru"
                required
              />
            </div>
            <small className="muted-text">На эту почту придёт код подтверждения и коды восстановления доступа.</small>
          </label>

          <div className="field-row">
            <label className="field">
              <span>{t.auth.firstName}</span>
              <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder={t.common.optional} maxLength={64} />
            </label>
            <label className="field">
              <span>{t.auth.lastName}</span>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder={t.common.optional} maxLength={64} />
            </label>
          </div>

          <label className="field">
            <span>{t.auth.phone}</span>
            <input
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={`${t.common.optional} · +7 900 000-00-00`}
              maxLength={32}
            />
          </label>

          <label className="field">
            <span>{t.auth.password}</span>
            <div className="input-suffix">
              <input
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                required
              />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} tabIndex={-1}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          <label className="field">
            <span>{t.auth.repeatPassword}</span>
            <input
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password2}
              onChange={(e) => setPassword2(e.target.value)}
              minLength={6}
              required
            />
          </label>

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy}>
            {busy ? 'Отправляем код…' : 'Получить код подтверждения'}
          </button>

          <button
            type="button"
            className="btn text block"
            onClick={() => {
              setView('login');
              setError('');
            }}
          >
            {t.auth.toLogin}
          </button>
        </form>
      )}

      {view === 'register-code' && (
        <form
          className="auth-card otp-step-card"
          onSubmit={(e) => {
            e.preventDefault();
            void confirmRegister();
          }}
        >
          <div className="otp-hero-badge">
            <MailCheck size={28} />
          </div>
          <h1>Проверьте почту</h1>
          <p className="muted-text center otp-subtitle">
            Мы отправили 6-значный код подтверждения на
            <span className="otp-email-pill">{email.trim().toLowerCase()}</span>
          </p>

          <OtpCodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError('');
            }}
            onComplete={(v) => void confirmRegister(v)}
            disabled={busy}
            hasError={Boolean(error)}
          />

          {error && <div className="form-error center">{error}</div>}

          <button className="btn primary block" disabled={busy || !/^\d{6}$/.test(code)}>
            {busy ? 'Проверяем…' : t.auth.register}
          </button>

          <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void requestRegisterCode()} />

          <button
            type="button"
            className="btn text block otp-back-btn"
            disabled={busy}
            onClick={() => {
              setError('');
              setView('register');
            }}
          >
            <ArrowLeft size={16} />
            <span>Изменить почту или данные</span>
          </button>
        </form>
      )}

      {view === 'forgot-request' && (
        <form className="auth-card otp-step-card" onSubmit={requestResetCode}>
          <div className="otp-hero-badge">
            <KeyRound size={28} />
          </div>
          <h1>Восстановление пароля</h1>
          <p className="muted-text center otp-subtitle">
            Укажите ваш @username или привязанную почту — мы отправим 6-значный код для сброса пароля.
          </p>

          <label className="field">
            <span>Имя пользователя или Email</span>
            <div className="input-prefix">
              <b>{isEmailIdentifier(resetIdentifier) ? <Mail size={16} /> : '@'}</b>
              <input
                autoFocus
                autoComplete="username"
                autoCapitalize="off"
                spellCheck={false}
                value={resetIdentifier}
                onChange={(e) => {
                  const v = e.target.value.replace(/\s/g, '');
                  setResetIdentifier(v.startsWith('@') && !v.slice(1).includes('@') ? v.slice(1) : v);
                }}
                placeholder="username или mail@example.ru"
                required
              />
            </div>
          </label>

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy || !resetIdentifier.trim()}>
            {busy ? 'Отправляем код…' : 'Отправить код на почту'}
          </button>

          <button
            type="button"
            className="btn text block otp-back-btn"
            onClick={() => {
              setError('');
              setView('login');
            }}
          >
            <ArrowLeft size={16} />
            <span>Вернуться ко входу</span>
          </button>
        </form>
      )}

      {view === 'forgot-code' && (
        <form
          className="auth-card otp-step-card"
          onSubmit={(e) => {
            e.preventDefault();
            void verifyResetCode();
          }}
        >
          <div className="otp-hero-badge">
            <MailCheck size={28} />
          </div>
          <h1>Введите код из письма</h1>
          <p className="muted-text center otp-subtitle">
            Код восстановления отправлен на адрес
            <span className="otp-email-pill">{maskedEmail}</span>
          </p>

          <OtpCodeInput
            value={code}
            onChange={(v) => {
              setCode(v);
              if (error) setError('');
            }}
            onComplete={(v) => void verifyResetCode(v)}
            disabled={busy}
            hasError={Boolean(error)}
          />

          {error && <div className="form-error center">{error}</div>}

          <button className="btn primary block" disabled={busy || !/^\d{6}$/.test(code)}>
            {busy ? 'Проверяем…' : 'Продолжить'}
          </button>

          <ResendCodeBar secondsLeft={cooldown} busy={busy} onResend={() => void requestResetCode()} />

          <button
            type="button"
            className="btn text block otp-back-btn"
            disabled={busy}
            onClick={() => {
              setError('');
              setView('forgot-request');
            }}
          >
            <ArrowLeft size={16} />
            <span>Указать другой аккаунт</span>
          </button>
        </form>
      )}

      {view === 'forgot-newpass' && (
        <form className="auth-card otp-step-card" onSubmit={confirmResetPassword}>
          <div className="otp-hero-badge">
            <KeyRound size={28} />
          </div>
          <h1>Новый пароль</h1>
          <p className="muted-text center otp-subtitle">
            Придумайте надёжный пароль (минимум 6 символов). Старые сеансы на других устройствах будут завершены.
          </p>

          <label className="field">
            <span>Новый пароль</span>
            <div className="input-suffix">
              <input
                autoFocus
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={6}
                required
              />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} tabIndex={-1}>
                {show ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </label>

          <label className="field">
            <span>Повторите новый пароль</span>
            <input
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={newPassword2}
              onChange={(e) => setNewPassword2(e.target.value)}
              minLength={6}
              required
            />
          </label>

          {error && <div className="form-error">{error}</div>}

          <button className="btn primary block" disabled={busy || newPassword.length < 6}>
            {busy ? 'Сохраняем…' : 'Сохранить пароль и войти'}
          </button>
        </form>
      )}
    </div>
  );
}
