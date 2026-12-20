// Signed out: the public front door (or the sign-in form).
// Signed in: the app for your role.
import { useEffect, useState } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { I18n } from 'aws-amplify/utils';
import { Landing } from './shell/Landing';
import { Clothesline, Icon, Logo } from './shell/look';
import { RoleApp } from './shell/RoleApp';

// Shorter words for Amplify's own form.
I18n.putVocabulariesForLanguage('en', { 'Sign In': 'Sign in', 'Create Account': 'Join', 'Creating Account': 'Joining', 'Forgot your password?': 'Forgot password?' });

const SIGNUP_ROLES = [
  { value: 'VOLUNTEER', title: 'Volunteer', icon: 'route' },
  { value: 'COLLECTOR', title: 'Collection point', icon: 'box' },
  { value: 'SHELTER', title: 'Shelter', icon: 'house' },
] as const;

function RolePicker() {
  const [role, setRole] = useState<string>('VOLUNTEER');
  return (
    <div className="role-pick" role="group" aria-label="I'm joining as">
      <strong>I'm joining as</strong>
      <input type="hidden" name="custom:role" value={role} />
      {SIGNUP_ROLES.map((r) => (
        <button key={r.value} type="button" aria-pressed={role === r.value} onClick={() => setRole(r.value)}>
          <Icon name={r.icon} size={22} />
          {r.title}
        </button>
      ))}
    </div>
  );
}

const signUpComponents = {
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
    password: { placeholder: '8 or more: A, a, 1 and #', order: 3 },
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
      <div className="auth-shell">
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
