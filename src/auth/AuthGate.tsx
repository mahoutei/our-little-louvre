import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { safeConfirmationUrl, safeReturnTo } from '../../shared/validation';
import { Icon } from '../Icons';
import { useAuth } from './AuthProvider';
import { RETURN_TO_KEY, supabaseConfigured, supabaseUrl } from './supabase';
import './auth.css';

function GateScene({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) {
  return <main className={`gate-scene${quiet ? ' gate-scene--quiet' : ''}`}>
    <picture>
      <source media="(max-width: 720px)" srcSet="/media/invitation-desk-phone.webp" />
      <img className="gate-background" src="/media/invitation-desk.webp" alt="" width="1536" height="1024" fetchPriority="high" />
    </picture>
    <div className="gate-stage">
      <a className="gate-brand" href="/" aria-label="Our Little Louvre">
        <img src="/temple.svg" alt="" width="34" height="34" />
        <span>Our Little Louvre</span>
      </a>
      <section className="gate-card" aria-labelledby="gate-heading">{children}</section>
    </div>
    <p className="gate-footer">A private collection for two.</p>
  </main>;
}

function useDocumentTitle(title: string) {
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => { document.title = previous; };
  }, [title]);
}

function LoadingGate() {
  useDocumentTitle('One moment');
  return <main className="gate-scene pause-scene gate-scene--quiet">
    <div className="gate-stage pause-stage">
      <section className="gate-card pause-card" aria-labelledby="gate-heading">
        <p className="eyebrow">One moment</p>
        <h1 id="gate-heading" className="gate-title">Just a moment</h1>
        <p className="gate-copy">We’re checking your key.</p>
        <span className="loading-ring gate-ring" role="status" aria-label="Opening" />
      </section>
    </div>
  </main>;
}

function PauseGate({ message }: { message: string }) {
  useDocumentTitle(message);
  return <main className="gate-scene pause-scene">
    <div className="gate-stage pause-stage">
      <section className="gate-card pause-card" aria-labelledby="pause-heading">
        <p className="eyebrow">From the kitchen</p>
        <h1 id="pause-heading" className="gate-title">{message}</h1>
        <p className="gate-copy">Something good is on the stove. Dinner isn’t ready yet.</p>
        <p className="gate-note">No peeking. — D.</p>
      </section>
    </div>
  </main>;
}

function SetupGate({ live }: { live: boolean }) {
  return <GateScene quiet>
    <p className="eyebrow">Almost open</p>
    <h1 id="gate-heading" className="gate-title">The private entrance is not connected yet</h1>
    <p className="gate-copy">Add the museum’s Supabase values and the two guest addresses to <code>.env.local</code>, then restart the studio.</p>
    <div className="gate-checklist">
      <p><span>1</span><code>VITE_SUPABASE_URL</code></p>
      <p><span>2</span><code>VITE_SUPABASE_PUBLISHABLE_KEY</code></p>
      <p><span>3</span><code>OWNER_EMAIL</code> and <code>PARTNER_EMAIL</code></p>
    </div>
    {!live && <p className="gate-copy gate-copy--small">The browser copy of Supabase is missing. Run <code>npm run dev</code> after saving the file.</p>}
  </GateScene>;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const linkCallback = window.location.pathname === '/auth/callback';
  const confirmation = linkCallback ? safeConfirmationUrl(
    new URLSearchParams(window.location.hash.slice(1)).get('confirmation_url'),
    supabaseUrl,
    `${window.location.origin}/auth/callback`,
  ) : null;

  useEffect(() => {
    if (!linkCallback || auth.loading) return;
    if (auth.member && !auth.pauseMessage) {
      const returnTo = safeReturnTo(localStorage.getItem(RETURN_TO_KEY));
      localStorage.removeItem(RETURN_TO_KEY);
      window.location.replace(returnTo);
    } else if (!confirmation && !auth.session && (window.location.search || window.location.hash)) {
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [auth.loading, auth.member, auth.pauseMessage, auth.session, confirmation, linkCallback]);

  if (auth.demo) return <>{children}</>;
  if (auth.pauseMessage) return <PauseGate message={auth.pauseMessage} />;
  if (auth.member) return linkCallback ? <LoadingGate /> : <>{children}</>;
  if (auth.loading || (auth.session && !auth.accessError)) return <LoadingGate />;
  if (!supabaseConfigured) return <SetupGate live={false} />;
  if (!auth.configured) return <SetupGate live />;

  if (auth.session && auth.accessError) {
    return <GateScene>
      <h1 id="gate-heading" className="gate-title">We couldn’t open the museum</h1>
      <p className="gate-copy" role="alert">{auth.accessError}</p>
      <div className="gate-actions">
        <button className="button button--gold" onClick={() => void auth.refreshMember()}>Try again</button>
        <button className="button button--outline" onClick={() => void auth.signOut()}>Sign out</button>
      </div>
    </GateScene>;
  }

  if (confirmation) return <GateScene>
    <p className="eyebrow">Private admission</p>
    <h1 id="gate-heading" className="gate-title">Confirm your visit</h1>
    <p className="gate-copy">Continue in the browser where you requested this email.</p>
    <div className="gate-actions">
      <button className="button button--gold" onClick={() => window.location.replace(confirmation)}>Continue with email link</button>
      <a className="button button--outline" href="/">Enter a code instead</a>
    </div>
  </GateScene>;

  return <InvitationGate linkCallback={linkCallback} />;
}

function InvitationGate({ linkCallback }: { linkCallback: boolean }) {
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [pending, setPending] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const resendAt = useRef(0);
  const coolingDown = cooldown > 0;

  useEffect(() => {
    if (!coolingDown) return;
    const timer = window.setInterval(() => setCooldown(Math.max(0, Math.ceil((resendAt.current - Date.now()) / 1000))), 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown]);

  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [sentTo]);

  async function send(target: string) {
    setPending('send');
    setError(null);
    try {
      const address = target.trim().toLowerCase();
      await auth.signIn(address);
      setSentTo(address);
      setCode('');
      resendAt.current = Date.now() + 60_000;
      setCooldown(60);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We couldn’t send the sign-in email.');
    } finally {
      setPending(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!sentTo) {
      await send(email);
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Enter all six digits from your email.');
      return;
    }
    setPending('verify');
    setError(null);
    try {
      await auth.verifyCode(sentTo, code);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'We couldn’t check your code.');
    } finally {
      setPending(null);
    }
  }

  const formError = error ?? auth.accessError;
  const formAlert = formError && <p id="gate-error" className="gate-error" role="alert">{formError}</p>;
  return <GateScene>
    <p className="eyebrow">Private admission</p>
    <h1 id="gate-heading" ref={heading} tabIndex={-1} className="gate-title">{sentTo ? 'Check your inbox' : 'Your invitation'}</h1>
    {sentTo ? <>
      <p className="gate-copy">If <strong>{sentTo}</strong> is on the guest list, look for an email from us. Open the sign-in link in this browser to enter the museum.</p>
      <p className="gate-copy gate-copy--small">If nothing arrives, check the address and your spam folder, then try again in a minute.</p>
      {formAlert}
      <div className="gate-actions">
        <button className="button button--outline" disabled={pending !== null || coolingDown} onClick={() => void send(sentTo)}>
          {pending === 'send' ? 'Sending…' : coolingDown ? `Resend in ${cooldown}s` : 'Resend email'}
        </button>
        <button className="button button--outline" disabled={pending !== null} onClick={() => { setSentTo(''); setCode(''); setError(null); }}>
          Change email
        </button>
      </div>
      <details className="gate-code-option">
        <summary>Use a code instead</summary>
        <form className="gate-form" key="code" onSubmit={submit}>
          <label htmlFor="gate-code">Six-digit code</label>
          <input id="gate-code" className="gate-code" name="code" inputMode="numeric" autoComplete="one-time-code"
            value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(null); }}
            placeholder="000000" required readOnly={pending !== null} aria-describedby={formError ? 'gate-error' : undefined} />
          <button className="button button--gold" type="submit" disabled={pending !== null}>
            {pending === 'verify' ? 'Checking your code…' : 'Open the museum'}
          </button>
        </form>
      </details>
    </> : <>
      <p className="gate-copy">{linkCallback
        ? 'This link may have expired or been opened in a different browser. Request a fresh sign-in email to continue.'
        : 'A private visit, just for us. Enter the email address on your invitation.'}</p>
      <form className="gate-form" key="email" onSubmit={submit}>
        <label htmlFor="gate-email">Email address</label>
        <input id="gate-email" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
          value={email} onChange={(event) => { setEmail(event.target.value); setError(null); }}
          placeholder="you@example.com" required readOnly={pending !== null} aria-describedby={formError ? 'gate-error' : undefined} />
        {formAlert}
        <button className="button button--gold" type="submit" disabled={pending !== null}>
          <Icon name="key" /> {pending === 'send' ? 'Sending your email…' : 'Send my sign-in link'}
        </button>
      </form>
    </>}
  </GateScene>;
}
