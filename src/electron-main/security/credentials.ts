import { app, safeStorage } from 'electron';

const LIMIT = 32768;
const protectedLinuxBackends = new Set(['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6']);

function available(): boolean {
  if (!app.isReady()) return false;
  try {
    if (!safeStorage.isEncryptionAvailable()) return false;
    if (process.platform === 'linux') return protectedLinuxBackends.has(safeStorage.getSelectedStorageBackend());
    return process.platform === 'win32' || process.platform === 'darwin';
  } catch { return false; }
}

export const credentialProtection = {
  available,
  encrypt(value: string): string {
    if (!available() || Buffer.byteLength(value, 'utf8') > LIMIT) throw new Error('Protected credential storage is unavailable.');
    return safeStorage.encryptString(value).toString('base64');
  },
  decrypt(value: string): string {
    if (!available() || value.length > LIMIT * 2 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Protected credential storage is unavailable.');
    const result = safeStorage.decryptString(Buffer.from(value, 'base64'));
    if (Buffer.byteLength(result, 'utf8') > LIMIT) throw new Error('Protected credential is invalid.');
    return result;
  }
};
