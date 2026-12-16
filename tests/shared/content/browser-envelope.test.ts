import { describe, expect, it } from 'vitest';
import { parseBrowserCapture, saveWebCaptureInput } from '../../../src/shared/schemas/content';
import { isWire } from "../../../src/shared/contracts/wire";

// Browser capture uses a versioned plain-text envelope. It is untrusted input: anyone
// can construct it, so the parser accepts exactly the documented shape and nothing else.
const url = 'https://example.com/reports/trial';
const title = 'Trial report';
const text = '41 of 80 participants returned.';
const capturedAt = '2026-02-04T05:06:07.000Z';
const utf8 = (input: string) => new TextEncoder().encode(input).length;
const envelope = (fields: Record<string, unknown> = {}) => JSON.stringify({ format: 'content-selection/1', url, text, ...fields });
const limit = 96 * 1024;

function parsed(raw: string) {
  const result = parseBrowserCapture(raw);
  expect(result).not.toBeNull();
  return result!;
}

describe('browser capture envelope', () => {
  it('accepts the version marker with any property order', () => {
    const spellings = [
      `{"format":"content-selection/1","url":"${url}","title":"${title}","text":"${text}","capturedAt":"${capturedAt}"}`,
      `{"capturedAt":"${capturedAt}","text":"${text}","title":"${title}","url":"${url}","format":"content-selection/1"}`,
      `{"text":"${text}","format":"content-selection/1","capturedAt":"${capturedAt}","title":"${title}","url":"${url}"}`,
      `{"title":"${title}","capturedAt":"${capturedAt}","url":"${url}","format":"content-selection/1","text":"${text}"}`,
    ];
    for (const raw of spellings) {
      const result = parsed(raw);
      expect(result.url).toBe(url);
      expect(result.title).toBe(title);
      expect(result.text).toBe(text);
      expect(result.capturedAt).toBe(capturedAt);
    }
  });

  it('treats the page title and capture time as optional reported metadata', () => {
    const bare = parsed(envelope());
    expect(bare.url).toBe(url);
    expect(bare.text).toBe(text);
    expect(bare.title).toBeUndefined();
    expect(bare.capturedAt).toBeUndefined();
  });

  it('rejects unknown fields, unsupported versions and non-object input', () => {
    const rejected = [
      envelope({ extra: 1 }),
      envelope({ text: '\ud800' }),
      envelope({ title: 'a'.repeat(501) }),
      envelope({ url: 'https://example.org/p?%74oken=x' }),
      envelope({ url: 'https://127.0.0.1/' }),
      envelope({ url: 'https://example.org:8443/article' }),
      envelope({ url: 'https://example.org/\u0000' }),
      envelope({ title: 'page\nmisleading' }),
      '{"format":"content-selection/1","url":"https://example.org/","text":"a","text":"b"}',
      envelope({ format: 'content-selection/2' }),
      envelope({ format: 'content-clipboard/1' }),
      envelope({ format: 'Content-Selection/1' }),
      JSON.stringify({ url, text }),
      `{"format":"content-selection/1","url":"${url}","text":"${text}","__proto__":{"x":1}}`,
      `{"format":"content-selection/1","url":"${url}","text":"${text}","title":7}`,
      `{"format":"content-selection/1","url":7,"text":"${text}"}`,
      `{"format":"content-selection/1","url":"${url}","text":["${text}"]}`,
      `{"format":"content-selection/1","url":"${url}","text":"${text}","capturedAt":${1700000000000}}`,
      JSON.stringify([{ format: 'content-selection/1', url, text }]),
      JSON.stringify('content-selection/1'),
      JSON.stringify(null),
      '',
      '{',
      `{"format":"content-selection/1","url":"${url}","text":"${text}"`,
    ];
    for (const raw of rejected) expect(parseBrowserCapture(raw)).toBeNull();
  });

  it('rejects invalid addresses and empty selections before persistence', () => {
    for (const address of [
      'http://example.com/reports/trial',
      'https://user:secret@example.com/reports/trial',
      'https://localhost/reports/trial',
      'https://example.com/reports/trial#section',
      'javascript:alert(1)',
      'example.com/reports/trial',
      '',
    ]) {
      expect(parseBrowserCapture(envelope({ url: address }))).toBeNull();
    }
    for (const selection of ['', '   ', '\n\n\t  ']) {
      expect(parseBrowserCapture(envelope({ text: selection }))).toBeNull();
    }
  });

  it('rejects dates that are not real instants', () => {
    for (const date of ['not-a-date', '', '2026-02-29T00:00:00.000Z', '2026-13-01T00:00:00.000Z', '2026-02-04T25:06:07.000Z']) {
      expect(parseBrowserCapture(envelope({ capturedAt: date }))).toBeNull();
    }
  });

  it('requires UTC milliseconds when capture time is present', () => {
    for (const reported of ['2026-02-04T05:06:07Z', '2026-02-04T05:06:07+00:00', '2026-02-04T07:06:07+02:00']) {
      expect(parseBrowserCapture(envelope({ capturedAt: reported }))).toBeNull();
    }
    expect(parsed(envelope({ capturedAt })).capturedAt).toBe(capturedAt);
  });

  it('caps the encoded envelope at 96 KiB of UTF-8 rather than code units', () => {
    const open = `{"format":"content-selection/1","url":"${url}","text":"`;
    const close = '"}';
    const overhead = utf8(open) + utf8(close);
    const wide = 26000;
    const narrow = limit - overhead - 3 * wide;
    expect(narrow).toBeGreaterThan(0);
    const accepted = open + '漢'.repeat(wide) + 'a'.repeat(narrow) + close;
    expect(utf8(accepted)).toBe(limit);
    expect(accepted.length).toBeLessThan(48000);
    const result = parsed(accepted);
    expect(result.text.length).toBe(wide + narrow);
    expect(utf8(result.text)).toBe(3 * wide + narrow);

    const over = open + '漢'.repeat(wide) + 'a'.repeat(narrow + 1) + close;
    expect(utf8(over)).toBe(limit + 1);
    expect(parseBrowserCapture(over)).toBeNull();
    expect(parseBrowserCapture(open + '漢'.repeat(33000) + close)).toBeNull();
  });

  it('caps the selection at 48000 UTF-16 code units without truncating it', () => {
    const longest = 'a'.repeat(48000);
    expect(parsed(envelope({ text: longest })).text).toBe(longest);
    expect(parseBrowserCapture(envelope({ text: 'a'.repeat(48001) }))).toBeNull();

    const pairs = '🙂'.repeat(24000);
    expect(pairs.length).toBe(48000);
    expect(parsed(envelope({ text: pairs })).text).toBe(pairs);
  });

  it('returns null instead of throwing for hostile input', () => {
    for (const raw of ['['.repeat(100000), 'a'.repeat(200000), '\u0000', '{"format":"content-selection/1"}']) {
      expect(() => parseBrowserCapture(raw)).not.toThrow();
      expect(parseBrowserCapture(raw)).toBeNull();
    }
  });

  it('preserves the exact supplied selection text', () => {
    const spaced = '  41 of 80 participants returned.\n\n“Why did the others leave?” 漢字 🙂  ';
    expect(parsed(envelope({ text: spaced })).text).toBe(spaced);
  });
});

it('sends a quote-heavy capture once within the IPC limit and keeps the clipboard size bound', () => {
  const raw = envelope({ text: '"'.repeat(34000), title, capturedAt });
  const input = { expectedRevision: 0, expectedAccountEpoch: 0, projectId: null, tags: [], title,
    captureId: 'af161920-9b44-4ef8-86d7-0f31f98f9c7d', material: { browserCapture: parsed(raw) } };
  expect(isWire({ ...input, material: { browserCapture: raw } })).toBe(false);
  expect(isWire(input)).toBe(true);
  expect(saveWebCaptureInput.safeParse(input).success).toBe(true);
  for (const patch of [{ text: '漢'.repeat(33000) }, { extra: true }, { format: 'unknown' }]) {
    const browserCapture = { ...input.material.browserCapture, ...patch };
    expect(saveWebCaptureInput.safeParse({ ...input, material: { browserCapture } }).success).toBe(false);
  }
});
