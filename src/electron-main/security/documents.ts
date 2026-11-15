export const APP_DOCUMENT = 'app://desktop/index.html';
const route = /^#\/[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export function isDocument(value: string, document = APP_DOCUMENT): boolean {
  try {
    const url = new URL(value);
    const expected = new URL(document);
    return url.protocol === expected.protocol && url.hostname === expected.hostname &&
      url.port === expected.port && !url.username && !url.password && !url.search &&
      url.pathname === expected.pathname && (!url.hash || route.test(url.hash));
  } catch { return false; }
}
export function developmentDocument(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    !url.port || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Invalid compiled development endpoint');
  }
  return url.href;
}
