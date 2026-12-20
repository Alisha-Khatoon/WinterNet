// Signed out: the public front door (or the sign-in form).
// Signed in: the app for your role.
import { useEffect, useState } from 'react';
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { Landing } from './shell/Landing';
import { RoleApp } from './shell/RoleApp';

const SIGNUP_ROLES = [
  { value: 'VOLUNTEER', title: 'Volunteer', line: 'Pickups, deliveries, and night rescue' },
  { value: 'COLLECTOR', title: 'Collection point', line: 'Log donations and share pickup codes' },
  { value: 'SHELTER', title: 'Shelter coordinator', line: 'Post needs, free beds, and drop codes' },
] as const;

function RolePicker() {
  const [role, setRole] = useState<string>('VOLUNTEER');
  return (
    <div className="role-pick-wrap">
      <div className="small muted">I'm joining as</div>
      <input type="hidden" name="custom:role" value={role} />
      <div className="role-pick">
        {SIGNUP_ROLES.map((r) => (
          <button
            key={r.value}
            type="button"
            className={`role-card ${role === r.value ? 'active' : ''}`}
            onClick={() => setRole(r.value)}
          >
            <strong>{r.title}</strong>
            <span className="small">{r.line}</span>
          </button>
        ))}
      </div>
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
  signUp: {
    preferred_username: {
      label: 'Your name',
      placeholder: 'Your name',
    },
  },
};

export default function App() {
  const { authStatus } = useAuthenticator((c) => [c.authStatus]);
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const [wantReport, setWantReport] = useState(false);

  useEffect(() => {
    if (authStatus === 'unauthenticated') return;
    setSigningIn(null);
  }, [authStatus]);

  if (authStatus === 'configuring') return <div className="app muted">Loading…</div>;
  if (authStatus === 'authenticated') {
    return <RoleApp initialReporting={wantReport} onConsumeReportIntent={() => setWantReport(false)} />;
  }
  if (signingIn !== null) {
    return (
      <div className="auth-shell">
        <div className="auth-top">
          <button className="ghost small" onClick={() => { setSigningIn(null); setWantReport(false); }}>← Back</button>
          {signingIn && <div className="small muted">{signingIn}</div>}
        </div>
        <Authenticator components={signUpComponents} formFields={authFormFields} signUpAttributes={['preferred_username']} />
      </div>
    );
  }
  return (
    <Landing
      onSignIn={(why, report) => {
        setWantReport(!!report);
        setSigningIn(why ?? '');
      }}
    />
  );
}
