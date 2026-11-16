import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Zip, ZipDeflate, unzipSync, zipSync, strToU8 } from 'fflate';
import { processImportedFile, prepareImportAudio } from '../../../src/electron-main/features/content/import-processing';
import type { ImportFormat, Passage } from '../../../src/shared/schemas/content';

const signal = () => new AbortController().signal;
const passage: Passage = { id: '11111111-1111-4111-8111-111111111111', text: 'The interview contains a useful qualification.', startSeconds: 0, endSeconds: 0.8, speaker: 'Speaker 1', uncertain: false, page: null };
const transcribe = vi.fn(async () => ({ passages: [passage], coverage: 'complete' as const, limitations: '' }));
const process = (bytes: Uint8Array, format: ImportFormat) => processImportedFile(bytes, format, signal(), transcribe);

function document(text: string, extras: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml': strToU8(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${text}</w:body></w:document>`),
    ...extras,
  });
}

function pdf(texts: string[], image = false): Uint8Array {
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>', ''];
  const kids: number[] = [];
  for (const text of texts) {
    const page = objects.length + 1;
    kids.push(page);
    const commands = `BT /F1 12 Tf 30 100 Td (${text}) Tj ET${image ? ' q 100 0 0 100 0 0 cm /Im1 Do Q' : ''}`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>${image ? ` /XObject << /Im1 ${page + 2} 0 R >>` : ''} >> /Contents ${page + 1} 0 R >>`);
    objects.push(`<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`);
    if (image) objects.push('<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\nAAAA\nendstream');
  }
  objects[1] = `<< /Type /Pages /Count ${texts.length} /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] >>`;
  let output = '%PDF-1.7\n';
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(output.length); output += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const start = output.length;
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return strToU8(output);
}

describe('import file processing', () => {
  it('extracts PDF data received from the Main owner as a Buffer', async () => {
    const result = await process(Buffer.from(pdf(['The team asked for clearer next actions at the end of planning meetings.'])), 'pdf');
    expect(result.passages[0]?.text).toContain('clearer next actions');
    expect(result.coverage).toBe('partial');
  });
  let directory = '';
  const recordings = new Map<string, Uint8Array>();
  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'content-import-'));
    for (const format of ['mp3', 'm4a', 'wav', 'mp4', 'mov']) {
      const destination = path.join(directory, `sample.${format}`);
      const input = ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=16000:duration=1'];
      const video = format === 'mp4' || format === 'mov' ? ['-f', 'lavfi', '-i', 'color=black:s=16x16:r=10:d=1', '-c:v', 'mpeg4', '-shortest'] : [];
      const codec = format === 'mp3' ? 'libmp3lame' : format === 'wav' ? 'pcm_s16le' : 'aac';
      execFileSync('ffmpeg', ['-v', 'error', ...input, ...video, '-c:a', codec, '-y', destination]);
      recordings.set(format, new Uint8Array(await readFile(destination)));
    }
    const noAudio = path.join(directory, 'silent-video.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:s=16x16:r=10:d=1', '-c:v', 'mpeg4', '-an', '-y', noAudio]);
    recordings.set('noAudio', new Uint8Array(await readFile(noAudio)));
    const long = path.join(directory, 'long.mp3');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=sample_rate=8000:duration=61', '-c:a', 'libmp3lame', '-b:a', '8k', '-y', long]);
    recordings.set('long', new Uint8Array(await readFile(long)));
    const encrypted = path.join(directory, 'encrypted.m4a');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=sample_rate=16000:duration=1', '-c:a', 'aac', '-encryption_scheme', 'cenc-aes-ctr', '-encryption_key', '00112233445566778899aabbccddeeff', '-encryption_kid', '00000000000000000000000000000001', '-y', encrypted]);
    recordings.set('encrypted', new Uint8Array(await readFile(encrypted)));
    const longVideo = path.join(directory, 'short-audio.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=sample_rate=16000:duration=1', '-f', 'lavfi', '-i', 'color=black:s=16x16:r=10:d=2', '-c:a', 'aac', '-c:v', 'mpeg4', '-y', longVideo]);
    recordings.set('short-audio', new Uint8Array(await readFile(longVideo)));
    for (const [name, codec, extension] of [['alaw', 'pcm_alaw', 'wav'], ['adpcm', 'adpcm_ima_wav', 'wav'], ['alac', 'alac', 'm4a']] as const) {
      const destination = path.join(directory, `${name}.${extension}`);
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=sample_rate=16000:duration=1', '-c:a', codec, '-y', destination]);
      recordings.set(name, new Uint8Array(await readFile(destination)));
    }
    const multiple = path.join(directory, 'multiple.m4a');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=sample_rate=16000:duration=1', '-map', '0:a', '-map', '0:a', '-c:a', 'aac', '-y', multiple]);
    recordings.set('multiple', new Uint8Array(await readFile(multiple)));
  }, 30000);
  afterAll(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

  it('extracts TXT paragraphs and keeps line order', async () => {
    const result = await process(strToU8('A heading\r\n\r\nThe first point.\r\nThe qualification.'), 'txt');
    expect(result.passages.map(item => item.text)).toEqual(['A heading', 'The first point.\nThe qualification.']);
    expect(result.durationSeconds).toBeNull();
    expect(result.coverage).toBe('complete');
  });
  it('rejects malformed UTF-8 and binary text', async () => {
    await expect(process(new Uint8Array([0xc0, 0xaf]), 'txt')).rejects.toThrow('unreadable');
    await expect(process(strToU8('text\0binary'), 'txt')).rejects.toThrow('unreadable');
  });
  it('rejects empty documents and excessive text without truncating', async () => {
    await expect(process(strToU8('  \n  '), 'txt')).rejects.toThrow('noText');
    await expect(process(strToU8('x'.repeat(48001)), 'txt')).rejects.toThrow('limit');
    await expect(process(new Uint8Array(1048577), 'txt')).rejects.toThrow('limit');
  });
  it('rejects non-English documents without translating their text', async () => {
    await expect(process(strToU8('Bonjour, voici un document en français. Nous expliquons les idées principales et les résultats de notre travail.'), 'txt')).rejects.toThrow('language');
    await expect(process(document('<w:p><w:r><w:t>Hola, este documento está escrito en español y contiene información sobre nuestro trabajo.</w:t></w:r></w:p>'), 'docx')).rejects.toThrow('language');
  });
  it('keeps uncertain short language visibly incomplete', async () => {
    const result = await process(strToU8('1234'), 'txt');
    expect(result.coverage).toBe('partial');
    expect(result.limitations).toContain('language could not be reliably identified');
  });
  it('extracts actual DOCX paragraphs, runs, and tabs', async () => {
    const result = await process(document('<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Interview</w:t></w:r></w:p><w:p><w:r><w:t>The first</w:t><w:tab/><w:t>point.</w:t></w:r></w:p>'), 'docx');
    expect(result.passages.map(item => item.text)).toEqual(['Interview', 'The first\tpoint.']);
  });
  it('extracts pretty-printed DOCX without treating XML whitespace as source text', async () => {
    const result = await process(document('<w:p>\n  <w:r>\n    <w:t>The readable document body.</w:t>\n  </w:r>\n</w:p>'), 'docx');
    expect(result.passages.map(item => item.text)).toEqual(['The readable document body.']);
    expect(result.coverage).toBe('complete');
  });
  it('reads stored and streaming DOCX entries and rejects a corrupt data descriptor', async () => {
    const entries = unzipSync(document('<w:p><w:r><w:t>The readable document body.</w:t></w:r></w:p>'));
    const stored = await process(zipSync(entries, { level: 0 }), 'docx');
    expect(stored.passages.map(item => item.text)).toEqual(['The readable document body.']);
    const chunks: Uint8Array[] = [];
    const archive = new Zip((error, chunk) => { if (error) throw error; chunks.push(chunk); });
    for (const [name, contents] of Object.entries(entries)) {
      const entry = new ZipDeflate(name);
      archive.add(entry);
      entry.push(contents, true);
    }
    archive.end();
    const streaming = new Uint8Array(Buffer.concat(chunks));
    const extracted = await process(streaming, 'docx');
    expect(extracted.passages.map(item => item.text)).toEqual(['The readable document body.']);
    const descriptor = Buffer.from(streaming).indexOf(Buffer.from([0x50, 0x4b, 0x07, 0x08]));
    expect(descriptor).toBeGreaterThan(0);
    new DataView(streaming.buffer).setUint32(descriptor + 4, 0, true);
    await expect(process(streaming, 'docx')).rejects.toThrow('unreadable');
  });
  it('rejects external DOCX relationships and XML entities', async () => {
    const rels = strToU8('<Relationships><Relationship TargetMode="External" Target="https://example.com"/></Relationships>');
    await expect(process(document('<w:p><w:r><w:t>Text</w:t></w:r></w:p>', { 'word/_rels/document.xml.rels': rels }), 'docx')).rejects.toThrow('protected');
    await expect(process(document('<!DOCTYPE a [<!ENTITY e "test">]><w:p><w:r><w:t>&e;</w:t></w:r></w:p>'), 'docx')).rejects.toThrow('protected');
  });
  it('bounds decompressed DOCX size', async () => {
    await expect(process(document('<w:p><w:r><w:t>Text</w:t></w:r></w:p>', { 'word/media/bomb': new Uint8Array(5 * 1048576) }), 'docx')).rejects.toThrow('limit');
  });
  it('rejects mismatched ZIP counts before inflating a hidden oversized document', async () => {
    const bytes = document(`${' '.repeat(5 * 1048576)}<w:p><w:r><w:t>The complete body text.</w:t></w:r></w:p>`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint16(bytes.length - 22 + 10, 1, true);
    expect(bytes.length).toBeLessThan(1048576);
    await expect(process(bytes, 'docx')).rejects.toThrow('unreadable');
  });
  it.each(['count', 'central size', 'local name', 'local method', 'local flags', 'local size', 'checksum', 'expanded size'] as const)('rejects inconsistent ZIP %s without returning source text', async fault => {
    const bytes = document(`<w:p><w:r><w:t>${'The complete body text. '.repeat(100)}</w:t></w:r></w:p>`);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const end = bytes.length - 22;
    const first = view.getUint32(end + 16, true);
    const central = first + 46 + view.getUint16(first + 28, true) + view.getUint16(first + 30, true) + view.getUint16(first + 32, true);
    const local = view.getUint32(central + 42, true);
    if (fault === 'count') { view.setUint16(end + 8, 1, true); view.setUint16(end + 10, 1, true); }
    if (fault === 'central size') view.setUint32(end + 12, view.getUint32(end + 12, true) - 1, true);
    if (fault === 'local name') bytes[local + 30] = 120;
    if (fault === 'local method') view.setUint16(local + 8, 0, true);
    if (fault === 'local flags') view.setUint16(local + 6, view.getUint16(local + 6, true) ^ 8, true);
    if (fault === 'local size') view.setUint32(local + 22, 10, true);
    if (fault === 'checksum') { view.setUint32(local + 14, 0, true); view.setUint32(central + 16, 0, true); }
    if (fault === 'expanded size') { view.setUint32(local + 22, 10, true); view.setUint32(central + 24, 10, true); }
    await expect(process(bytes, 'docx')).rejects.toThrow('unreadable');
  });
  it('rejects encrypted and truncated document containers', async () => {
    await expect(process(new Uint8Array([0xd0, 0xcf, ...new Array<number>(30).fill(0)]), 'docx')).rejects.toThrow('protected');
    await expect(process(document('<w:p/>').slice(0, 100), 'docx')).rejects.toThrow('unreadable');
    const encrypted = Buffer.from('JVBERi0xLjMKJeLjz9MKMSAwIG9iago8PAovUHJvZHVjZXIgPGQ2MjVmOWVjNGU+Cj4+CmVuZG9iagoyIDAgb2JqCjw8Ci9UeXBlIC9QYWdlcwovQ291bnQgMQovS2lkcyBbIDQgMCBSIF0KPj4KZW5kb2JqCjMgMCBvYmoKPDwKL1R5cGUgL0NhdGFsb2cKL1BhZ2VzIDIgMCBSCj4+CmVuZG9iago0IDAgb2JqCjw8Ci9UeXBlIC9QYWdlCi9SZXNvdXJjZXMgPDwKPj4KL01lZGlhQm94IFsgMC4wIDAuMCAxMDAgMTAwIF0KL1BhcmVudCAyIDAgUgo+PgplbmRvYmoKNSAwIG9iago8PAovViAyCi9SIDMKL0xlbmd0aCAxMjgKL1AgNDI5NDk2NzI5MgovRmlsdGVyIC9TdGFuZGFyZAovTyA8YTgxN2MwMzIxY2ViOTJjMDQ3MDkyMDc2MTA0NjJkZjViZWIwMzJjYzBhYTQ4YTY3MGY5YWVmNTM3NTk2MzdkNj4KL1UgPDM3ZjJmOWI2YjZkNjkyOTMyNTE0NmJmOGM1M2Q2NTI0MjhiZjRlNWU0ZTc1OGE0MTY0MDA0ZTU2ZmZmYTAxMDg+Cj4+CmVuZG9iagp4cmVmCjAgNgowMDAwMDAwMDAwIDY1NTM1IGYgCjAwMDAwMDAwMTUgMDAwMDAgbiAKMDAwMDAwMDA1OSAwMDAwMCBuIAowMDAwMDAwMTE4IDAwMDAwIG4gCjAwMDAwMDAxNjcgMDAwMDAgbiAKMDAwMDAwMDI2MSAwMDAwMCBuIAp0cmFpbGVyCjw8Ci9TaXplIDYKL1Jvb3QgMyAwIFIKL0luZm8gMSAwIFIKL0lEIFsgPDMwMzkzNTMzMzE2NjYzMzg2MTM3MzAzMTYzMzczMDYyMzc2MzM3MzIzMzMwMzAzNjM4MzUzNjMyMzYzODY0NjM+IDwzMDM5MzUzMzMxNjY2MzM4NjEzNzMwMzE2MzM3MzA2MjM3NjMzNzMyMzMzMDMwMzYzODM1MzYzMjM2Mzg2NDYzPiBdCi9FbmNyeXB0IDUgMCBSCj4+CnN0YXJ0eHJlZgo0NzYKJSVFT0YK', 'base64');
    await expect(process(new Uint8Array(encrypted), 'pdf')).rejects.toThrow('protected');
  });
  it('marks DOCX content outside body text as partial', async () => {
    const result = await process(document('<w:p><w:r><w:t>Body.</w:t></w:r></w:p>', { 'word/media/image.png': new Uint8Array([1]) }), 'docx');
    expect(result.coverage).toBe('partial');
  });
  it.each(['<w:altChunk/>', '<w:p><w:r><w:fldChar w:fldCharType="begin"/><w:instrText>INCLUDETEXT</w:instrText></w:r></w:p>', '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A table cell.</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'])('marks unsupported DOCX body content %s as partial', async extra => {
    const result = await process(document(`<w:p><w:r><w:t>The readable document body.</w:t></w:r></w:p>${extra}`), 'docx');
    expect(result.passages[0]?.text).toBe('The readable document body.');
    expect(result.coverage).toBe('partial');
    expect(result.limitations).toContain('Check the original for omitted material');
  });
  it('extracts PDF text with page references', async () => {
    const result = await process(pdf(['The first page.', 'The second page.']), 'pdf');
    expect(result.passages.map(item => [item.page, item.text])).toEqual([[1, 'The first page.'], [2, 'The second page.']]);
    expect(result.coverage).toBe('partial');
    expect(result.limitations).toContain('Inspect every original page');
  });
  it('extracts synthetic Chromium PDF pages with compressed fonts and Unicode mappings', async () => {
    const bytes = await readFile(new URL('./fixtures/browser-selectable.pdf', import.meta.url));
    const result = await process(bytes, 'pdf');
    expect(result.passages.map(item => [item.page, item.text])).toEqual([
      [1, 'The interview said: “Check every source.”\nClaims remain provisional until review.'],
      [2, 'The second page preserves its own source context.'],
    ]);
    expect(result.coverage).toBe('partial');
    expect(result.limitations).toContain('Inspect every original page');
  });
  it('marks mixed PDF coverage and rejects no selectable text', async () => {
    const result = await process(pdf(['A small selectable label.'], true), 'pdf');
    expect(result.coverage).toBe('partial');
    expect(result.limitations).toContain('Scanned and image content cannot be verified');
    await expect(process(pdf([''], true), 'pdf')).rejects.toThrow('noText');
  });
  it('rejects PDF page excess without returning a partial success', async () => {
    await expect(process(pdf(Array.from({ length: 101 }, () => 'text')), 'pdf')).rejects.toThrow('limit');
  });
  it('rejects excessive combined PDF text without returning a truncated source', async () => {
    await expect(process(pdf(Array.from({ length: 80 }, () => 'The complete statement. '.repeat(30))), 'pdf')).rejects.toThrow('limit');
  });
  it.each(['mp3', 'm4a', 'wav', 'mp4', 'mov'] as const)('reads real %s recording and returns validated transcript passages', async format => {
    const original = recordings.get(format)!;
    const copy = original.slice();
    const result = await process(original, format);
    expect(result.passages).toEqual([passage]);
    expect(result.durationSeconds).toBeGreaterThan(0.9);
    expect(result.durationSeconds).toBeLessThan(1.3);
    expect(original).toEqual(copy);
  });
  it('remuxes video audio into inspectable audio/mp4', async () => {
    const prepared = await prepareImportAudio(recordings.get('mov')!, 'mov', signal());
    expect(prepared.mime).toBe('audio/mp4');
    expect(prepared.audio.byteLength).toBeLessThan(1048576);
    const reopened = await prepareImportAudio(prepared.audio, 'm4a', signal());
    expect(reopened.durationSeconds).toBeCloseTo(prepared.durationSeconds, 1);
  });
  it('rejects a video without audio and an excessive duration', async () => {
    await expect(process(recordings.get('noAudio')!, 'mp4')).rejects.toThrow('noAudio');
    await expect(process(recordings.get('long')!, 'mp3')).rejects.toThrow('limit');
  });
  it('rejects encrypted media without sending it to transcription', async () => {
    await expect(process(recordings.get('encrypted')!, 'm4a')).rejects.toThrow('protected');
  });
  it.each([['alaw', 'wav'], ['adpcm', 'wav'], ['alac', 'm4a'], ['multiple', 'm4a']] as const)('rejects unsupported %s audio before transcription', async (name, format) => {
    const provider = vi.fn(transcribe);
    await expect(processImportedFile(recordings.get(name)!, format, signal(), provider)).rejects.toThrow('unsupported');
    expect(provider).not.toHaveBeenCalled();
  });
  it('compares provider coverage to the audio track rather than silent video tail', async () => {
    const result = await processImportedFile(recordings.get('short-audio')!, 'mp4', signal(), async () => ({ passages: [passage], coverage: 'complete', limitations: '', processedDurationSeconds: 1 }));
    expect(result.durationSeconds).toBeCloseTo(2, 1);
  });
  it('rejects mismatched extensions and broken media', async () => {
    await expect(process(recordings.get('wav')!, 'mp3')).rejects.toThrow('unsupported');
    await expect(process(strToU8('not a recording'), 'mov')).rejects.toThrow('unreadable');
  });
  it('does not turn an empty transcript into a successful source', async () => {
    await expect(processImportedFile(recordings.get('wav')!, 'wav', signal(), async () => ({ passages: [], coverage: 'complete', limitations: '' }))).rejects.toThrow('noSpeech');
  });
  it('preserves partial transcript coverage and rejects invented timing', async () => {
    const bytes = recordings.get('wav')!;
    const result = await processImportedFile(bytes, 'wav', signal(), async () => ({ passages: [passage], coverage: 'partial', limitations: 'Speech at the end is unclear.' }));
    expect(result.coverage).toBe('partial');
    await expect(processImportedFile(bytes, 'wav', signal(), async () => ({ passages: [{ ...passage, endSeconds: 59 }], coverage: 'complete', limitations: '' }))).rejects.toThrow('provider');
    await expect(processImportedFile(bytes, 'wav', signal(), async () => ({ passages: [passage], coverage: 'complete', limitations: '', processedDurationSeconds: 20 }))).rejects.toThrow('provider');
  });
  it('honors cancellation before and after provider work', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(processImportedFile(strToU8('Text'), 'txt', controller.signal, transcribe)).rejects.toThrow('provider');
    const later = new AbortController();
    await expect(processImportedFile(recordings.get('wav')!, 'wav', later.signal, async () => { later.abort(); return { passages: [passage], coverage: 'complete', limitations: '' }; })).rejects.toThrow('provider');
  });
});
