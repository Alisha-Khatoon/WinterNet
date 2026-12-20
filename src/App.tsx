// Signed out: the public front door (or the sign-in form).
// Signed in: the app for your role.
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { I18n } from 'aws-amplify/utils';
import { Landing } from './shell/Landing';
import { Clothesline, Icon, Logo } from './shell/look';
import { RoleApp } from './shell/RoleApp';

// Shorter words for Amplify's own form.
I18n.putVocabulariesForLanguage('en', { 'Sign In': 'Sign in', 'Create Account': 'Create account', 'Creating Account': 'Creating account', 'Forgot your password?': 'Forgot password?' });

const SIGNUP_ROLES = [
  { value: 'VOLUNTEER', title: 'Volunteer', what: 'Deliver items and help with rescues', icon: 'route' },
  { value: 'COLLECTOR', title: 'Collection point', what: 'Take in donated warm things', icon: 'box' },
  { value: 'SHELTER', title: 'Shelter', what: 'Ask for items and share free beds', icon: 'house' },
] as const;

function RolePicker() {
  const [role, setRole] = useState<string>('VOLUNTEER');
  const box = useRef<HTMLDivElement>(null);
  // A radio group: arrow keys move the choice, Tab leaves the group.
  const arrows = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const i = SIGNUP_ROLES.findIndex((r) => r.value === role);
    const next = (i + by + SIGNUP_ROLES.length) % SIGNUP_ROLES.length;
    setRole(SIGNUP_ROLES[next].value);
    box.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <div className="role-pick" role="radiogroup" aria-labelledby="role-pick-label" ref={box} onKeyDown={arrows}>
      <strong id="role-pick-label">I'm joining as</strong>
      <input type="hidden" name="custom:role" value={role} />
      {SIGNUP_ROLES.map((r) => (
        <button key={r.value} type="button" role="radio" aria-checked={role === r.value} tabIndex={role === r.value ? 0 : -1} onClick={() => setRole(r.value)}>
          <Icon name={r.icon} size={22} />
          <span className="fill">
            {r.title}
            <span className="small">{r.what}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

/** "Forgot password?" beside the Password label, in place of Amplify's link under the form. */
function ForgotBesideLabel() {
  const { toForgotPassword } = useAuthenticator((c) => [c.toForgotPassword]);
  const [slot] = useState(() => Object.assign(document.createElement('div'), { className: 'forgot-slot' }));
  useEffect(() => {
    document.querySelector('[data-amplify-authenticator-signin] input[name="password"]')?.closest('.amplify-field')?.append(slot);
    return () => slot.remove();
  }, [slot]);
  return createPortal(<button type="button" className="text" onClick={toForgotPassword}>Forgot password?</button>, slot);
}

/**
 * Amplify's form, made clearer for screen readers: each eye button says which
 * field it is for and what pressing it does, and the password rules are read
 * with the password field.
 */
function useAuthLabels(root: RefObject<HTMLDivElement | null>, open: unknown) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const fix = () => {
      el.querySelectorAll<HTMLButtonElement>('.amplify-field__show-password').forEach((b) => {
        const again = b.closest('.amplify-field')?.querySelector('input')?.name === 'confirm_password';
        const label = `${b.getAttribute('aria-checked') === 'true' ? 'Hide' : 'Show'} password${again ? ' again' : ''}`;
        if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      });
      el.querySelectorAll<HTMLElement>('.amplify-field__description[id]').forEach((d) => {
        const input = d.closest('.amplify-field')?.querySelector('input');
        if (input && !input.getAttribute('aria-describedby')) input.setAttribute('aria-describedby', d.id);
      });
    };
    fix();
    const watch = new MutationObserver(fix);
    watch.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked', 'aria-describedby'] });
    return () => watch.disconnect();
  }, [root, open]);
}

const signUpComponents = {
  SignIn: { Header: ForgotBesideLabel, Footer: () => null },
  SignUp: {
    FormFields() {
      return (
        <>
          <Authenticator.SignUp.FormFields />
          {/* If left untouched, the post-confirmation trigger uses VOLUNTEER. */}
          <RolePicker />
        </>
      );
    },
  },
};

const authFormFields = {
  signIn: { username: { placeholder: 'you@example.com' }, password: { placeholder: 'Your password' } },
  signUp: {
    preferred_username: { label: 'Your name', placeholder: 'Full name', order: 1 },
    email: { placeholder: 'you@example.com', order: 2 },
    password: { placeholder: 'Make a password', descriptiveText: 'At least 8 characters, with a capital letter, a small letter, a number and a symbol such as #.', order: 3 },
    confirm_password: { label: 'Password again', placeholder: 'Type it again', order: 4 },
  },
};

type Why = 'sign-in' | 'report' | 'join';
const WHY_HASH: Record<Why, string> = { 'sign-in': '#/sign-in', report: '#/request-rescue', join: '#/join' };
/** The sign-in form the address asks for, if any. */
const whyFromHash = (): Why | null => (Object.keys(WHY_HASH) as Why[]).find((w) => WHY_HASH[w] === window.location.hash) ?? null;

export default function App() {
  const { authStatus, route, toSignIn, toSignUp } = useAuthenticator((c) => [c.authStatus, c.route]);
  /** Why they are signing in, or null while they are on the front page. */
  const [signingIn, setSigningIn] = useState<Why | null>(() => whyFromHash());
  const [wantReport, setWantReport] = useState(() => whyFromHash() === 'report');
  const authBox = useRef<HTMLDivElement>(null);

  // Back from the sign-in form goes to the front page; Forward opens it again.
  useEffect(() => {
    const back = () => {
      const why = whyFromHash();
      setSigningIn(why);
      setWantReport(why === 'report');
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  useAuthLabels(authBox, signingIn);

  useEffect(() => {
    if (authStatus === 'unauthenticated') return;
    setSigningIn(null);
  }, [authStatus]);

  if (authStatus === 'configuring') return <div className="page-width muted" style={{ paddingTop: 24 }}>Loading…</div>;
  if (authStatus === 'authenticated') {
    return <RoleApp initialReporting={wantReport} onConsumeReportIntent={() => setWantReport(false)} />;
  }
  if (signingIn !== null) {
    const back = () => {
      if (whyFromHash()) window.history.back();
      else {
        setSigningIn(null);
        setWantReport(false);
      }
    };
    return (
      <div className="auth-shell" ref={authBox}>
        <header>
          <div className="top">
            <button className="brand" onClick={back} aria-label="WinterNet, first page"><Logo />WinterNet</button>
            <button className="white push" style={{ marginLeft: 'auto' }} onClick={back}>Back</button>
          </div>
          <Clothesline tall />
        </header>
        {signingIn === 'report' && <p className="auth-why">Sign in to request a rescue. It keeps out fake requests.</p>}
        <Authenticator initialState={signingIn === 'join' ? 'signUp' : 'signIn'} components={signUpComponents} formFields={authFormFields} signUpAttributes={['preferred_username']} />
      </div>
    );
  }
  return (
    <Landing
      onSignIn={(want) => {
        setWantReport(want === 'report');
        setSigningIn(want ?? 'sign-in');
        window.history.pushState(null, '', WHY_HASH[want ?? 'sign-in']);
        // The form remembers where it was left; open it on the right side.
        if (want === 'join' ? route === 'signIn' : route === 'signUp') (want === 'join' ? toSignUp : toSignIn)();
      }}
    />
  );
}
