import { afterEach, describe, expect, it, vi } from 'vitest';
const electron = vi.hoisted(() => ({
  app: { isReady: vi.fn(() => true) },
  safeStorage: {
    isEncryptionAvailable: vi.fn(() => true),
    getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
    encryptString: vi.fn((value: string) => Buffer.from(`protected:${value}`)),
    decryptString: vi.fn((value: Buffer) => value.toString().slice(10))
  }
}));
vi.mock('electron', () => electron);
import { credentialProtection } from '../../../src/electron-main/security/credentials';
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); electron.app.isReady.mockReturnValue(true); electron.safeStorage.isEncryptionAvailable.mockReturnValue(true); electron.safeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret'); });
describe('OS credential adapter', () => {
  it('refuses absent, basic and unknown Linux backends without encrypting', () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    for (const backend of ['basic_text', 'unknown']) {
      electron.safeStorage.getSelectedStorageBackend.mockReturnValue(backend);
      expect(credentialProtection.available()).toBe(false);
      expect(() => credentialProtection.encrypt('synthetic')).toThrow();
    }
    expect(electron.safeStorage.encryptString).not.toHaveBeenCalled();
  });
  it('requires readiness and an available OS key', () => {
    electron.app.isReady.mockReturnValue(false);
    expect(credentialProtection.available()).toBe(false);
    electron.app.isReady.mockReturnValue(true);
    electron.safeStorage.isEncryptionAvailable.mockReturnValue(false);
    expect(() => credentialProtection.decrypt('YQ==')).toThrow();
    expect(electron.safeStorage.decryptString).not.toHaveBeenCalled();
  });
  it('delegates bounded round trips and rejects malformed or oversized ciphertext', () => {
    expect(credentialProtection.decrypt(credentialProtection.encrypt('synthetic'))).toBe('synthetic');
    expect(() => credentialProtection.encrypt('x'.repeat(32769))).toThrow();
    expect(() => credentialProtection.decrypt('not-base64!')).toThrow();
    expect(() => credentialProtection.decrypt('A'.repeat(65540))).toThrow();
  });
});
