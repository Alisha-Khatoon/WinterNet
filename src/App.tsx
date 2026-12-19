// Signed out: the public front door (or the sign-in form).
// Signed in: the app for your role.
import { useEffect, useState } from 'react';
import { Authenticator, SelectField, useAuthenticator } from '@aws-amplify/ui-react';
import { Landing } from './shell/Landing';
import { RoleApp } from './shell/RoleApp';

const signUpComponents = {
  SignUp: {
    FormFields() {
      return (
        <>
          <Authenticator.SignUp.FormFields />
          {/* If left untouched, the post-confirmation trigger uses VOLUNTEER. */}
          <SelectField label="I'm joining as" name="custom:role" defaultValue="VOLUNTEER">
            <option value="VOLUNTEER">Volunteer (pickups, deliveries, night rescue)</option>
            <option value="COLLECTOR">Collection point (I collect donations)</option>
            <option value="SHELTER">Shelter coordinator (needs and beds)</option>
          </SelectField>
        </>
      );
    },
  },
};

export default function App() {
  const { authStatus } = useAuthenticator((c) => [c.authStatus]);
  const [signingIn, setSigningIn] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus === 'unauthenticated') return;
    setSigningIn(null);
  }, [authStatus]);

  if (authStatus === 'configuring') return <div className="app muted">Loading…</div>;
  if (authStatus === 'authenticated') return <RoleApp />;
  if (signingIn !== null) {
    return (
      <div className="auth-shell">
        <div className="auth-top">
          <button className="ghost small" onClick={() => setSigningIn(null)}>← Back</button>
          {signingIn && <div className="small muted">{signingIn}</div>}
        </div>
        <Authenticator components={signUpComponents} signUpAttributes={['preferred_username']} />
      </div>
    );
  }
  return <Landing onSignIn={(why) => setSigningIn(why ?? '')} />;
}
