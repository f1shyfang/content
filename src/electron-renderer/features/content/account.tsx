import { useState } from 'react';
import type { ContentApi, Session } from './session';

type AccountAction = ReturnType<ContentApi['signIn']>;
export function Account({ api, session }: { api: ContentApi; session: Session }) {
 const account = session.account; const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
 const [remember, setRemember] = useState(false);
 const [notice, setNotice] = useState(''); const [pending, setPending] = useState(false);
 const action = (operation: () => AccountAction, emailNotice = 'Check your email for the next step.') => {
  if (pending) return;
  setPending(true); setNotice('Working');
  void (async () => {
   try {
    const result = await operation();
    if (result.ok) { setNotice(result.value.status === 'checkEmail' ? emailNotice : result.value.status === 'signedIn' ? 'Signed in.' : 'Signed out.'); setPassword(''); }
    else setNotice(result.error.message || 'Account action failed. Try again.');
   } catch { setNotice('Account action unavailable. Try again.'); }
   finally { await session.refresh(); setPending(false); }
  })();
 };
 return <section className="content-panel"><h2>Account</h2>{!account ? <><p>Account information is unavailable.</p><button onClick={() => void session.refresh()}>Try again</button></> : <>
  {account.sessionState === 'restoring' && <p role="status">Restoring your saved session...</p>}
  {account.sessionState === 'offline' && <p role="status">Your saved session could not be refreshed while offline. Try again when connected.</p>}
  {account.sessionState === 'reauthRequired' && <p role="status">Your session expired. Sign in again to open your workspace.</p>}
  {account.sessionState === 'forgetFailed' && <p role="alert">The saved session could not be forgotten. Try signing out again.</p>}
  {(account.sessionState === 'offline' || account.sessionState === 'restoring') && <button onClick={() => void session.refresh()}>Retry account status</button>}
  <p>{account.mode === 'device' ? 'Work stays on this device. Cloud access is not configured, so cross-device access is unavailable.' : account.mode === 'signedOut' ? 'Sign in to access your account workspace.' : `Signed in as ${account.email}.`}</p><p>{account.aiAvailable ? 'Assistance is available.' : 'Assistance is unavailable. Manual writing remains available when your workspace is open.'}</p>
  {account.configured && account.mode === 'signedOut' && <><label>Email<input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label><label className="check"><input type="checkbox" checked={remember && !!account.secureStorage} disabled={!account.secureStorage} onChange={event => setRemember(event.target.checked)} /> Remember this device</label>{!account.secureStorage && <p>Protected storage is unavailable on this device.</p>}<div className="button-row"><button className="primary" disabled={pending || !email.trim() || password.length < 8} onClick={() => action(() => api.signIn({ email:email.trim(), password, rememberDevice: remember && !!account.secureStorage }))}>Sign in</button><button disabled={pending || !email.trim() || password.length < 8} onClick={() => action(() => api.signUp({ email:email.trim(), password, rememberDevice: remember && !!account.secureStorage }))}>Create account</button><button disabled={pending || !email.trim()} onClick={() => action(() => api.recoverAccount({ email:email.trim() }), 'Check your email for a recovery link.')}>Send recovery email</button></div></>}
  {account.configured && (account.mode === 'account' || account.sessionState === 'forgetFailed') && <button disabled={pending} onClick={() => { if (session.adaptationDirty.current && !window.confirm('Sign out and discard unsaved adaptation edits?')) return; session.clearPrivateView(); action(() => api.signOut()); }}>{account.sessionState === 'forgetFailed' ? 'Retry sign out' : 'Sign out'}</button>}
 </>}<p role="status">{notice}</p></section>;
}
