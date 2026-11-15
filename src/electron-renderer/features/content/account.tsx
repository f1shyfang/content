import { useState } from 'react';
import type { ContentApi, Session } from './session';

type AccountAction = ReturnType<ContentApi['signIn']>;
export function Account({ api, session }: { api: ContentApi; session: Session }) {
 const account = session.account; const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [token, setToken] = useState('');
 const [notice, setNotice] = useState(''); const [pending, setPending] = useState(false);
 const action = (operation: () => AccountAction) => {
  if (pending) return;
  setPending(true); setNotice('Working');
  void (async () => {
   try {
    const result = await operation();
    if (result.ok) { setNotice(result.value.status === 'checkEmail' ? 'Check your email for the next step.' : result.value.status === 'signedIn' ? 'Signed in.' : 'Signed out.'); setPassword(''); setToken(''); }
    else setNotice(result.error.message || 'Account action failed. Try again.');
   } catch { setNotice('Account action unavailable. Try again.'); }
   finally { await session.refresh(); setPending(false); }
  })();
 };
 return <section className="content-panel"><h2>Account</h2>{!account ? <><p>Account information is unavailable.</p><button onClick={() => void session.refresh()}>Try again</button></> : <>
  <p>{account.mode === 'device' ? 'Work stays on this device. Cloud access is not configured, so cross-device access is unavailable.' : account.mode === 'signedOut' ? 'Sign in to access your account workspace.' : `Signed in as ${account.email}.`}</p><p>{account.aiAvailable ? 'Assistance is available.' : 'Assistance is unavailable. Manual writing remains available when your workspace is open.'}</p>
  {account.configured && account.mode === 'signedOut' && <><label>Email<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label><div className="button-row"><button className="primary" disabled={pending || !email.trim() || password.length < 8} onClick={() => action(() => api.signIn({ email:email.trim(), password }))}>Sign in</button><button disabled={pending || !email.trim() || password.length < 8} onClick={() => action(() => api.signUp({ email:email.trim(), password }))}>Create account</button><button disabled={pending || !email.trim()} onClick={() => action(() => api.recoverAccount({ email:email.trim() }))}>Recover account</button></div><label>Recovery code<input inputMode="numeric" autoComplete="one-time-code" value={token} onChange={event => setToken(event.target.value)} /></label><button disabled={pending || !email.trim() || password.length < 8 || !/^[0-9]{6,10}$/.test(token)} onClick={() => action(() => api.resetPassword({ email:email.trim(), token, password }))}>Reset password</button><p>For recovery, enter the code from your email and a new password.</p></>}
  {account.configured && account.mode === 'account' && <button disabled={pending} onClick={() => action(() => api.signOut())}>Sign out</button>}
 </>}<p role="status">{notice}</p></section>;
}
