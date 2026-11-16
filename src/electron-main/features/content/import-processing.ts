import { randomUUID } from 'node:crypto';
import { DOMParser } from '@xmldom/xmldom';
import { Inflate } from 'fflate/browser';
import { detectAll } from 'tinyld';
import { PDFiumLibrary } from '@hyzyla/pdfium/inline';
import { MP3, MP4, QTFF, WAVE, BufferSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, Input, Mp4OutputFormat, Output } from 'mediabunny';
import { passage } from '../../../shared/schemas/content';
import type { ImportFormat, Passage } from '../../../shared/schemas/content';

const maxBytes = 1048576;
const maxText = 48000;
type Extracted = { passages: Passage[]; coverage: 'complete' | 'partial'; limitations: string };
type Transcribed = Extracted & { processedDurationSeconds?: number };
type PreparedAudio = { audio: Uint8Array; mime: string; durationSeconds: number; audioDurationSeconds: number };
const errors = new Set(['unsupported', 'unreadable', 'protected', 'limit', 'language', 'noText', 'noSpeech', 'noAudio', 'provider']);

function stop(signal: AbortSignal): void {
  if (signal.aborted) throw new Error('provider');
}

function bounded(bytes: Uint8Array): void {
  if (!bytes.byteLength) throw new Error('unreadable');
  if (bytes.byteLength > maxBytes) throw new Error('limit');
}

function decoded(bytes: Uint8Array): string {
  try {
    const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000e-\u001f]/u.test(value)) throw new Error();
    return value.replace(/\r\n?/g, '\n');
  } catch { throw new Error('unreadable'); }
}

function makePassage(text: string, page: number | null = null): Passage {
  return { id: randomUUID(), text, startSeconds: null, endSeconds: null, speaker: '', uncertain: false, page };
}

function checkedResult(result: Extracted): Extracted {
  if (!result.passages.length || !result.passages.some(item => item.text.trim())) throw new Error('noText');
  if (result.passages.length > 300 || result.passages.map(item => item.text).join('\n\n').length > maxText) throw new Error('limit');
  if (result.passages.some(item => !passage.safeParse(item).success)) throw new Error('unreadable');
  return result;
}

function checkDocumentLanguage(result: Extracted): Extracted {
  const text = result.passages.map(item => item.text).join('\n\n');
  const best = detectAll(text)[0];
  if (best && best.lang !== 'en' && best.accuracy >= 0.45 && text.length >= 20) throw new Error('language');
  if (/\p{Script=Cyrillic}|\p{Script=Han}|\p{Script=Arabic}|\p{Script=Devanagari}|\p{Script=Hangul}|\p{Script=Hiragana}|\p{Script=Katakana}/u.test(text)) throw new Error('language');
  for (const item of result.passages) {
    if (item.text.length < 80) continue;
    const language = detectAll(item.text)[0];
    if (language && language.lang !== 'en' && language.accuracy >= 0.65) throw new Error('language');
  }
  if (!best || best.lang !== 'en' || best.accuracy < 0.15) {
    return { ...result, coverage: 'partial', limitations: `${result.limitations} The language could not be reliably identified. Only English is supported; inspect the original before using this text.`.trim() };
  }
  return result;
}

function plainText(bytes: Uint8Array): Extracted {
  const text = decoded(bytes).trim();
  if (!text) throw new Error('noText');
  return checkedResult({ passages: text.split(/\n[\t ]*\n+/).filter(Boolean).map(item => makePassage(item)), coverage: 'complete', limitations: '' });
}

function xml(bytes: Uint8Array): Document {
  const text = decoded(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('protected');
  let invalid = false;
  const document = new DOMParser({ errorHandler: { warning: () => { invalid = true; }, error: () => { invalid = true; }, fatalError: () => { invalid = true; } } }).parseFromString(text, 'application/xml');
  if (invalid || !document.documentElement) throw new Error('unreadable');
  return document;
}

function docxEntries(bytes: Uint8Array, signal: AbortSignal): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22 || view.getUint32(0, true) !== 0x04034b50) {
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('protected');
    throw new Error('unreadable');
  }
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || end < bytes.length - 65557) throw new Error('unreadable');
  if (end + 22 + view.getUint16(end + 20, true) !== bytes.length) throw new Error('unreadable');
  if (view.getUint16(end + 4, true) || view.getUint16(end + 6, true)) throw new Error('unsupported');
  const count = view.getUint16(end + 10, true);
  if (count !== view.getUint16(end + 8, true)) throw new Error('unreadable');
  if (!count || count > 256) throw new Error('limit');
  const centralStart = view.getUint32(end + 16, true);
  if (centralStart + view.getUint32(end + 12, true) !== end) throw new Error('unreadable');
  let offset = centralStart, expanded = 0;
  const names = new Set<string>();
  const records: Array<{ name: string; compression: number; crc: number; expanded: number; local: number; start: number; end: number; localEnd: number }> = [];
  for (let index = 0; index < count; index++) {
    stop(signal);
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw new Error('unreadable');
    const flags = view.getUint16(offset + 8, true);
    if (flags & 1) throw new Error('protected');
    if (flags & ~0x080e || view.getUint16(offset + 34, true)) throw new Error('unsupported');
    const compression = view.getUint16(offset + 10, true);
    if (compression !== 0 && compression !== 8) throw new Error('unsupported');
    const expandedSize = view.getUint32(offset + 24, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const crc = view.getUint32(offset + 16, true);
    expanded += expandedSize;
    if (expanded > 4 * maxBytes) throw new Error('limit');
    const nameLength = view.getUint16(offset + 28, true);
    const next = offset + 46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    if (next > end) throw new Error('unreadable');
    const name = decoded(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (names.has(name) || name.startsWith('/') || name.split(/[\\/]/).includes('..')) throw new Error('unreadable');
    names.add(name);
    const local = view.getUint32(offset + 42, true);
    if (local + 30 > centralStart || view.getUint32(local, true) !== 0x04034b50) throw new Error('unreadable');
    const localFlags = view.getUint16(local + 6, true);
    if (localFlags & 1) throw new Error('protected');
    if (localFlags !== flags || view.getUint16(local + 8, true) !== compression || view.getUint16(local + 26, true) !== nameLength) throw new Error('unreadable');
    const start = local + 30 + nameLength + view.getUint16(local + 28, true);
    const dataEnd = start + compressedSize;
    if (dataEnd > centralStart || start > centralStart) throw new Error('unreadable');
    for (let index = 0; index < nameLength; index++) if (bytes[local + 30 + index] !== bytes[offset + 46 + index]) throw new Error('unreadable');
    for (const [field, expected] of [[14, crc], [18, compressedSize], [22, expandedSize]] as const) {
      const actual = view.getUint32(local + field, true);
      if (actual !== expected && (!(flags & 8) || actual !== 0)) throw new Error('unreadable');
    }
    let localEnd = dataEnd;
    if (flags & 8) {
      if (localEnd + 12 > centralStart) throw new Error('unreadable');
      if (view.getUint32(localEnd, true) === 0x08074b50) localEnd += 4;
      if (localEnd + 12 > centralStart || view.getUint32(localEnd, true) !== crc || view.getUint32(localEnd + 4, true) !== compressedSize || view.getUint32(localEnd + 8, true) !== expandedSize) throw new Error('unreadable');
      localEnd += 12;
    }
    records.push({ name, compression, crc, expanded: expandedSize, local, start, end: dataEnd, localEnd });
    offset = next;
  }
  if (offset !== end) throw new Error('unreadable');
  let localEnd = 0;
  for (const record of [...records].sort((a, b) => a.local - b.local)) {
    if (record.local !== localEnd) throw new Error('unreadable');
    localEnd = record.localEnd;
  }
  if (localEnd !== centralStart) throw new Error('unreadable');
  const entries = new Map<string, Uint8Array>();
  for (const record of records) {
    if (record.name !== '[Content_Types].xml' && record.name !== 'word/document.xml' && !record.name.endsWith('.rels')) { entries.set(record.name, new Uint8Array()); continue; }
    const chunks: Uint8Array[] = [];
    let actual = 0, checksum = 0xffffffff;
    const accept = (chunk: Uint8Array): void => {
      stop(signal);
      actual += chunk.length;
      if (actual > 4 * maxBytes) throw new Error('limit');
      if (actual > record.expanded) throw new Error('unreadable');
      for (const byte of chunk) {
        checksum ^= byte;
        for (let bit = 0; bit < 8; bit++) checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
      }
      chunks.push(chunk);
    };
    if (record.compression === 0) accept(bytes.subarray(record.start, record.end));
    else {
      const decoder = new Inflate(accept);
      for (let start = record.start; start < record.end; start += 1024) {
        stop(signal);
        decoder.push(bytes.subarray(start, Math.min(start + 1024, record.end)), start + 1024 >= record.end);
      }
    }
    if (actual !== record.expanded || ((checksum ^ 0xffffffff) >>> 0) !== record.crc) throw new Error('unreadable');
    const content = new Uint8Array(actual);
    let written = 0;
    for (const chunk of chunks) { content.set(chunk, written); written += chunk.length; }
    entries.set(record.name, content);
  }
  return entries;
}

function docx(bytes: Uint8Array, signal: AbortSignal): Extracted {
  const entries = docxEntries(bytes, signal);
  const documentBytes = entries.get('word/document.xml');
  const typesBytes = entries.get('[Content_Types].xml');
  if (!documentBytes || !typesBytes) throw new Error('unsupported');
  const types = xml(typesBytes);
  if (!Array.from(types.getElementsByTagName('Override')).some(item => item.getAttribute('PartName') === '/word/document.xml' && item.getAttribute('ContentType') === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml')) throw new Error('unsupported');
  for (const [name, content] of entries) {
    if (!name.endsWith('.rels')) continue;
    const relationships = xml(content);
    if (Array.from(relationships.getElementsByTagName('Relationship')).some(item => item.getAttribute('TargetMode') === 'External')) throw new Error('protected');
  }
  const document = xml(documentBytes);
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  if (document.documentElement.namespaceURI !== word || document.documentElement.localName !== 'document') throw new Error('unreadable');
  const supported = new Set(['document', 'body', 'p', 'r', 't', 'tab', 'br', 'cr', 'bookmarkStart', 'bookmarkEnd', 'proofErr', 'lastRenderedPageBreak', 'hyperlink']);
  let unsupportedContent = false;
  const inspect = (element: Element, depth: number): void => {
    if (depth > 100) throw new Error('limit');
    if (element.namespaceURI === word && ['pPr', 'rPr', 'sectPr'].includes(element.localName)) return;
    if (element.namespaceURI !== word || !supported.has(element.localName)) unsupportedContent = true;
    for (const child of Array.from(element.childNodes)) if (child.nodeType === 1) inspect(child as Element, depth + 1);
  };
  inspect(document.documentElement, 0);
  const paragraphs = Array.from(document.getElementsByTagNameNS(word, 'p'));
  if (paragraphs.length > 300) throw new Error('limit');
  const passages: Passage[] = [];
  for (const paragraph of paragraphs) {
    stop(signal);
    const parts: string[] = [];
    const walk = (node: Node, depth: number): void => {
      if (depth > 100) throw new Error('limit');
      if (node.nodeType !== 1) return;
      const element = node as Element;
      if (element.namespaceURI === word) {
        if (element.localName === 't') { parts.push(element.textContent ?? ''); return; }
        if (element.localName === 'tab') { parts.push('\t'); return; }
        if (element.localName === 'br' || element.localName === 'cr') { parts.push('\n'); return; }
      }
      for (const child of Array.from(node.childNodes)) walk(child, depth + 1);
    };
    walk(paragraph, 0);
    const text = parts.join('').trim();
    if (text) passages.push(makePassage(text));
  }
  const partial = unsupportedContent || [...entries.keys()].some(name => /^word\/(media|header|footer|footnotes|endnotes|comments|embeddings|afchunk)/i.test(name));
  return checkedResult({ passages, coverage: partial ? 'partial' : 'complete', limitations: partial ? 'Body paragraphs only. Embedded or alternate content, tables, fields, images, headers, footers, or notes may be missing or lose structure. Check the original for omitted material.' : 'Paragraph order is preserved. Visual layout is not reproduced.' });
}

async function pdf(bytes: Uint8Array, signal: AbortSignal): Promise<Extracted> {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('unreadable');
  const library = await PDFiumLibrary.init({ disableBase64Warning: true });
  try {
    stop(signal);
    const document = await library.loadDocument(bytes);
    try {
      const pageCount = document.getPageCount();
      if (pageCount > 100) throw new Error('limit');
      const passages: Passage[] = [];
      for (let index = 0; index < pageCount; index++) {
        stop(signal);
        const page = document.getPage(index);
        try {
          const text = page.getText().replace(/\r\n?/g, '\n').trim();
          if (text) passages.push(makePassage(text, index + 1));
          if (passages.map(item => item.text).join('\n\n').length > maxText) throw new Error('limit');
        } finally { page.close(); }
      }
      stop(signal);
      return checkedResult({ passages, coverage: 'partial', limitations: 'Selectable text only. Scanned and image content cannot be verified or extracted. Inspect every original page for missing material. Reading order and visual layout may differ.' });
    } finally {
      document.destroy();
    }
  } catch (error) {
    if (error instanceof Error && ['Password required or incorrect password', 'Unsupported security scheme'].includes(error.message)) throw new Error('protected');
    throw error;
  } finally {
    library.destroy();
  }
}

export async function prepareImportAudio(bytes: Uint8Array, format: ImportFormat, signal: AbortSignal): Promise<PreparedAudio> {
  bounded(bytes);
  stop(signal);
  if (format === 'txt' || format === 'docx' || format === 'pdf') throw new Error('unsupported');
  const input = new Input({ source: new BufferSource(bytes), formats: [MP3, MP4, QTFF, WAVE] });
  const abort = () => input.dispose();
  signal.addEventListener('abort', abort, { once: true });
  try {
    const detected = await input.getFormat();
    const expected = format === 'mp3' ? ['MP3'] : format === 'wav' ? ['WAVE'] : format === 'mov' ? ['QuickTime File Format', 'MP4'] : ['MP4'];
    if (!expected.includes(detected.name)) throw new Error('unsupported');
    const durationSeconds = await input.computeDuration();
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error('unreadable');
    if (durationSeconds > 60) throw new Error('limit');
    const tracks = await input.getAudioTracks();
    if (!tracks.length) throw new Error('noAudio');
    if (tracks.length > 1) throw new Error('unsupported');
    const track = tracks[0];
    if (!track) throw new Error('noAudio');
    const audioDurationSeconds = await input.computeDuration([track]);
    if (!Number.isFinite(audioDurationSeconds) || audioDurationSeconds <= 0) throw new Error('noAudio');
    const codec = await track.getCodec();
    if (!codec) throw new Error('unsupported');
    if (format === 'wav' && !codec.startsWith('pcm-')) throw new Error('unsupported');
    const sink = new EncodedPacketSink(track);
    let packetCount = 0, payloadBytes = 0;
    if (format === 'mp3' || format === 'wav') {
      for await (const packet of sink.packets()) {
        stop(signal);
        payloadBytes += packet.data.length;
        if (++packetCount > 20000 || payloadBytes > maxBytes) throw new Error('limit');
      }
      if (!packetCount) throw new Error('noAudio');
      return { audio: bytes, mime: format === 'mp3' ? 'audio/mpeg' : 'audio/wav', durationSeconds, audioDurationSeconds };
    }
    if (codec !== 'aac') throw new Error('unsupported');
    const config = await track.getDecoderConfig();
    if (!config) throw new Error('unreadable');
    const target = new BufferTarget();
    const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: 'in-memory' }) });
    const source = new EncodedAudioPacketSource(codec);
    output.addAudioTrack(source);
    await output.start();
    try {
      for await (const packet of sink.packets()) {
        stop(signal);
        payloadBytes += packet.data.length;
        if (++packetCount > 20000 || payloadBytes > maxBytes) throw new Error('limit');
        await source.add(packet, packetCount === 1 ? { decoderConfig: config } : undefined);
      }
      if (!packetCount) throw new Error('noAudio');
      await output.finalize();
      if (!target.buffer || target.buffer.byteLength > maxBytes) throw new Error('limit');
      return { audio: new Uint8Array(target.buffer), mime: 'audio/mp4', durationSeconds, audioDurationSeconds };
    } catch (error) { await output.cancel(); throw error; }
  } catch (error) {
    if (error instanceof Error && errors.has(error.message)) throw error;
    if (error instanceof Error && /encrypted|encryption|decrypt/i.test(error.message)) throw new Error('protected');
    if (error instanceof Error && error.message.startsWith('Unsupported WAVE ')) throw new Error('unsupported');
    throw new Error('unreadable');
  } finally {
    signal.removeEventListener('abort', abort);
    input.dispose();
  }
}

export async function processImportedFile(bytes: Uint8Array, format: ImportFormat, signal: AbortSignal, transcribe: (audio: Uint8Array, mime: string, signal: AbortSignal) => Promise<Transcribed>): Promise<Extracted & { durationSeconds: number | null }> {
  bounded(bytes);
  stop(signal);
  try {
    if (format === 'txt' || format === 'docx' || format === 'pdf') {
      const result = format === 'txt' ? plainText(bytes) : format === 'docx' ? docx(bytes, signal) : await pdf(bytes, signal);
      stop(signal);
      return { ...checkDocumentLanguage(result), durationSeconds: null };
    }
    const audio = await prepareImportAudio(bytes, format, signal);
    let result: Transcribed;
    try { result = await transcribe(audio.audio, audio.mime, signal); }
    catch (error) { if (error instanceof Error && errors.has(error.message)) throw error; throw new Error('provider'); }
    stop(signal);
    if (!result.passages.length || result.passages.every(item => !item.text.trim())) throw new Error('noSpeech');
    checkedResult(result);
    if (result.processedDurationSeconds !== undefined && (!Number.isFinite(result.processedDurationSeconds) || Math.abs(result.processedDurationSeconds - audio.audioDurationSeconds) > 0.5)) throw new Error('provider');
    if (result.passages.some(item => item.startSeconds === null || item.endSeconds === null || item.startSeconds > item.endSeconds || item.endSeconds > audio.durationSeconds + 0.15)) throw new Error('provider');
    return { passages: result.passages, coverage: result.coverage, limitations: result.limitations, durationSeconds: audio.durationSeconds };
  } catch (error) {
    if (error instanceof Error && errors.has(error.message)) throw error;
    throw new Error('unreadable');
  }
}
