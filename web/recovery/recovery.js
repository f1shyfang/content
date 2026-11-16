import { supabaseUrl, publishableKey } from './config.js';

const recovery = (() => {
  const params = new URLSearchParams(window.location.hash.slice(1));
  history.replaceState(null, '', window.location.pathname);
  const keys = [...params.keys()];
  const token = params.get('access_token');
  return { token, valid: new Set(keys).size === keys.length && params.get('type') === 'recovery' &&
    Boolean(token) && token.length <= 8192 && !/\s/.test(token) };
})();

const status = document.querySelector('#status');
const account = document.querySelector('#account');
const form = document.querySelector('#reset-form');
const password = document.querySelector('#password');
const confirmation = document.querySelector('#confirm-password');
const error = document.querySelector('#form-error');
const submit = document.querySelector('#submit');
const freshLinkMessage = 'This recovery link is missing, expired, or has already been used. Request a new recovery email in Content.';
let token = recovery.valid ? recovery.token : null;
let submitting = false;
recovery.token = null;

function showError(message) {
  error.textContent = message;
  error.hidden = false;
}

function clearSecrets() {
  token = null;
  password.value = '';
  confirmation.value = '';
}

function setPending(pending) {
  password.disabled = pending;
  confirmation.disabled = pending;
  submit.disabled = pending;
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(`${supabaseUrl}/auth/v1/${path}`, {
      ...options,
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {})
      },
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer'
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function initialize() {
  if (!recovery.valid) {
    status.textContent = freshLinkMessage;
    return;
  }
  try {
    const response = await request('user');
    if (!response.ok) {
      clearSecrets();
      status.textContent = response.status === 401 || response.status === 403 ? freshLinkMessage : 'Could not check your recovery link. Request a new recovery email in Content and try again.';
      return;
    }
    const user = await response.json();
    if (typeof user.email !== 'string' || !user.email || user.email.length > 320) throw new Error('Invalid account');
    account.textContent = `Account: ${user.email}`;
    account.hidden = false;
    status.hidden = true;
    form.hidden = false;
  } catch {
    clearSecrets();
    status.textContent = 'Could not check your recovery link. Request a new recovery email in Content and try again.';
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submitting || !token || form.hidden) return;
  error.hidden = true;
  if (password.value.length < 8 || password.value.length > 128) {
    showError('Password must be 8 to 128 characters.');
    return;
  }
  if (password.value !== confirmation.value) {
    showError('Passwords do not match.');
    return;
  }
  submitting = true;
  setPending(true);
  let response;
  try {
    response = await request('user', { method: 'PUT', body: JSON.stringify({ password: password.value }) });
  } catch {
    clearSecrets();
    form.hidden = true;
    status.hidden = false;
    status.textContent = 'We could not confirm whether your password changed. Try signing in to Content with your new password. If that does not work, request a new recovery email.';
    return;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      clearSecrets();
      form.hidden = true;
      status.hidden = false;
      status.textContent = freshLinkMessage;
    } else if (response.status === 400 || response.status === 422) {
      showError('That password was not accepted. Choose a different password and try again.');
      submitting = false;
      setPending(false);
    } else {
      clearSecrets();
      form.hidden = true;
      status.hidden = false;
      status.textContent = 'We could not confirm whether your password changed. Try signing in to Content with your new password. If that does not work, request a new recovery email.';
    }
    return;
  }
  password.value = '';
  confirmation.value = '';
  form.hidden = true;
  status.hidden = false;
  status.textContent = 'Password updated. Closing the recovery session…';
  let signedOut = false;
  try {
    signedOut = (await request('logout?scope=local', { method: 'POST' })).ok;
  } catch {
    signedOut = false;
  }
  clearSecrets();
  status.textContent = signedOut
    ? 'Password updated. You can now sign in to Content with your new password.'
    : 'Password updated. You can now sign in to Content with your new password. We could not confirm that the recovery session was closed.';
});

initialize();
