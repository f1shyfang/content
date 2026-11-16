
export type Cursor = { projectId: string; section: 'Brief' | 'Sources' | 'Write' | 'Review' | 'Delivery' };
export type Session = { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string };
export type Protection = { available(): boolean; encrypt(value: string): string; decrypt(value: string): string };
export type AccountProvider = {
  refresh(token: string): Promise<{ kind: 'ok'; session: Session } | { kind: 'invalid' } | { kind: 'offline' }>;
};
export interface Account {
  initialize(origin: string | null, provider: AccountProvider): Promise<void>;
  onChange(listener: () => void): void;
  snapshot(configured: boolean, aiAvailable: boolean): { epoch: number; configured: boolean; mode: 'device' | 'account' | 'signedOut'; email: string; aiAvailable: boolean; secureStorage: boolean; remembered: boolean; sessionState: 'active' | 'signedOut' | 'restoring' | 'offline' | 'reauthRequired' | 'forgetFailed' | 'device' };
  beginAuth(): Promise<number | null>;
  accept(session: Session, remember: boolean, ticket: number): Promise<boolean>;
  token(): Promise<string | null>;
  retry(): Promise<void>;
  invalidate(): Promise<void>;
  signOut(): Promise<{ ok: boolean; token: string | null }>;
  getCursor(): Cursor | null;
  setCursor(value: Cursor | null): Promise<boolean>;
  dispose(): Promise<void>;
}
