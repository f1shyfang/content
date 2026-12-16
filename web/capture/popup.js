'use strict';

const MAX_TEXT_UNITS = 48000;
const MAX_ENVELOPE_BYTES = 96 * 1024;
const MAX_ADDRESS_LENGTH = 2000;
const MAX_TITLE_LENGTH = 500;
const FORMAT = 'content-selection/1';
const HOST_PATTERN = /^https:\/\/(?<host>[^:/?@]+)(?::443)?(?:[/?]|$)/i;
const HOST_LABEL = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
const RESERVED_HOST = /(?:^|\.)(localhost|local|internal|home|lan|corp|test|invalid|onion|arpa|private|intranet|example|localdomain)$/;
const SENSITIVE_PARAMETER = /(token|secret|passw|signature|credential|authorization|session|api[_-]?key|^key$|^pwd$|^sas$|^expires$|^key-pair-id$|_key$|_sig$|^sig$|^auth$|^code$|^jwt$|^x-amz-|^x-goog-|^policy$)/i;

const statusLine = document.getElementById('status');
const captureSection = document.getElementById('capture');
const addressLine = document.getElementById('address');
const titleLine = document.getElementById('page-title');
const sizeLine = document.getElementById('size');
const previewRegion = document.getElementById('preview');
const copyButton = document.getElementById('copy');
const readAgainButton = document.getElementById('read-again');
const instructionLine = document.getElementById('instruction');
const fallbackSection = document.getElementById('fallback');
const envelopeBox = document.getElementById('envelope');
const problemSection = document.getElementById('problem');
const problemText = document.getElementById('problem-text');

let envelope = '';

// Injected into the page's isolated world. It must not reference module scope.
function readSelection(expectedURL) {
  const refuse = reason => ({ ok: false, reason });
  try {
    if (window.top !== window.self) return refuse('subframe');
    if (location.href !== expectedURL) return refuse('changed');
    if (document.activeElement?.matches('iframe,frame')) return refuse('subframe');
    if (document.activeElement?.matches('input,textarea,select,[contenteditable]')) return refuse('editable');
    const selection = window.getSelection();
    if (!selection || selection.rangeCount !== 1) return refuse('empty');
    const range = selection.getRangeAt(0);
    if (range.collapsed) return refuse('empty');
    const anchor = range.startContainer;
    const focus = range.endContainer;
    if (anchor.getRootNode() !== document || focus.getRootNode() !== document) return refuse('subframe');
    if (selection.anchorNode?.getRootNode() !== document || selection.focusNode?.getRootNode() !== document) return refuse('unavailable');
    if (document.designMode === 'on') return refuse('editable');
    const element = node => (node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null);
    for (const node of [anchor, focus]) {
      const host = element(node);
      if (!host) continue;
      if (host.isContentEditable) return refuse('editable');
      if (host.closest('input,textarea,select,[contenteditable]')) return refuse('editable');
      if (host.closest('form')) return refuse('form');
    }

    for (const field of document.querySelectorAll('form,input,textarea,select,[contenteditable],iframe,frame')) {
      if (range.intersectsNode(field)) return refuse('form');
    }
    const text = selection.toString();
    if (!text.trim()) return refuse('empty');
    if (text.length > 48000) return refuse('limit');
    return { ok: true, text, title: document.title };
  } catch {
    return refuse('unavailable');
  }
}

function utf8Length(value) {
  return new TextEncoder().encode(value).length;
}

function withoutFragment(value) {
  const index = value.indexOf('#');
  return index === -1 ? value : value.slice(0, index);
}

// Mirrors publicAddress in the shared Content schema.
function publicAddress(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_ADDRESS_LENGTH) return false;
  if (/[\s\\#]|%(?![a-f\d]{2})/i.test(value)) return false;
  const match = HOST_PATTERN.exec(value);
  const host = match && match.groups ? match.groups.host.toLowerCase() : '';
  if (!host || host.length > 253 || !host.includes('.') || !/[a-z]$/i.test(host) || RESERVED_HOST.test(host)) return false;
  if (!host.split('.').every(label => HOST_LABEL.test(label))) return false;
  try {
    decodeURIComponent(value);
  } catch {
    return false;
  }
  const query = value.indexOf('?');
  if (query !== -1) {
    for (const pair of value.slice(query + 1).split(/[&;]/)) {
      const [name = ''] = pair.split('=');
      let key;
      try {
        key = decodeURIComponent(name);
      } catch {
        return false;
      }
      if (SENSITIVE_PARAMETER.test(key)) return false;
    }
  }
  return true;
}

function setStatus(message, tone) {
  statusLine.hidden = message === '';
  statusLine.textContent = message;
  statusLine.dataset.tone = tone || '';
}

function reset() {
  envelope = '';
  captureSection.hidden = true;
  problemSection.hidden = true;
  fallbackSection.hidden = true;
  instructionLine.hidden = true;
  previewRegion.textContent = '';
  envelopeBox.value = '';
}

function refuse(detail) {
  captureSection.hidden = true;
  problemSection.hidden = false;
  problemText.textContent = detail;
  setStatus('', '');
}

function showSelection(address, text, title) {
  problemSection.hidden = true;
  fallbackSection.hidden = true;
  instructionLine.hidden = true;
  addressLine.textContent = address;
  titleLine.textContent = title || 'No page title reported';
  sizeLine.textContent = `${text.length} characters, ${utf8Length(text)} bytes`;
  previewRegion.textContent = text;
  captureSection.hidden = false;
  copyButton.disabled = false;
  setStatus('Selection ready. Check the text, then copy the capture.', '');
  copyButton.focus();
}

function fail(message) {
  reset();
  refuse(message);
}

async function start() {
  reset();
  setStatus('Reading the page selection…', '');
  let tabs;
  try {
    tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch {
    fail('The browser did not report the active tab. Close this menu and try again.');
    return;
  }
  const tab = Array.isArray(tabs) && tabs.length === 1 ? tabs[0] : null;
  if (!tab || typeof tab.id !== 'number' || tab.id < 0) {
    fail('No page is active. Open a public page, select text there, then open this menu again.');
    return;
  }
  if (tab.incognito !== false) {
    fail('Private windows are excluded. Browser capture works only on an ordinary window viewing a public page.');
    return;
  }
  const tabAddress = typeof tab.url === 'string' ? withoutFragment(tab.url) : '';
  if (!tabAddress) {
    fail('The page address is unavailable. Content needs the address of the page you copy from.');
    return;
  }
  if (!tabAddress.startsWith('https://')) {
    fail('This page cannot be captured. Browser capture works only on public https:// pages; browser pages, files and plain http are excluded.');
    return;
  }
  if (!publicAddress(tabAddress)) {
    fail('Content will not accept this address. It must be a public article address without credentials, fragments or signed query parameters.');
    return;
  }
  let outcome = null;
  try {
    const results = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] }, world: 'ISOLATED', func: readSelection, args: [tab.url] });
    const [injection] = Array.isArray(results) ? results : [];
    if (injection?.frameId === 0 && injection.result && typeof injection.result === 'object') outcome = injection.result;
  } catch {
    outcome = null;
  }
  if (!outcome) {
    fail('This page does not allow capture. The browser blocked reading it, so paste the passage into Content manually.');
    return;
  }
  if (outcome.ok !== true) {
    if (outcome.reason === 'changed') fail('The page changed during capture. Select the passage again.');
    else if (outcome.reason === 'limit') fail('Select a shorter passage of up to 48,000 characters.');
    else if (outcome.reason === 'subframe') fail('That selection is inside a nested frame. Select text in the page itself and try again.');
    else if (outcome.reason === 'editable') fail('That selection is in an editable field. Select ordinary page text instead.');
    else if (outcome.reason === 'form') fail('That selection overlaps a form or input. Select ordinary page text instead.');
    else if (outcome.reason === 'empty') fail('No text is selected on the page. Select the passage you may use, then open this menu again.');
    else fail('This page could not be read. Paste the passage into Content manually.');
    return;
  }
  const text = typeof outcome.text === 'string' ? outcome.text : '';
  if (!text) {
    fail('No text is selected on the page. Select the passage you may use, then open this menu again.');
    return;
  }
  if (text.length > MAX_TEXT_UNITS) {
    fail(`This selection is ${text.length} characters. Content accepts at most ${MAX_TEXT_UNITS}, so select less text and try again.`);
    return;
  }
  const title = outcome.title.trim();
  if (title.length > MAX_TITLE_LENGTH || /[\p{Cs}\p{Cc}]/u.test(title) || /[\p{Cs}\u0000]/u.test(text)) {
    fail('The title or selection is unsupported. Paste the permitted text manually in Content.');
    return;
  }
  const capture = { format: FORMAT, url: tabAddress, text };
  if (title) capture.title = title;
  capture.capturedAt = new Date().toISOString();
  const raw = JSON.stringify(capture);
  if (utf8Length(raw) > MAX_ENVELOPE_BYTES) {
    fail(`This selection encodes to more than ${MAX_ENVELOPE_BYTES / 1024} KiB. Select less text and try again.`);
    return;
  }
  showSelection(tabAddress, text, title);
  envelope = raw;
}

async function copy() {
  if (!envelope) return;
  copyButton.disabled = true;
  readAgainButton.disabled = true;
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('unavailable');
    await navigator.clipboard.writeText(envelope);
    fallbackSection.hidden = true;
    instructionLine.hidden = false;
    setStatus('Copied', 'done');
  } catch {
    envelopeBox.value = envelope;
    fallbackSection.hidden = false;
    setStatus('Copying was blocked.', 'error');
    envelopeBox.focus();
    envelopeBox.select();
  } finally {
    readAgainButton.disabled = false;
    copyButton.disabled = false;
  }
}

copyButton.addEventListener('click', () => { void copy(); });
readAgainButton.addEventListener('click', () => { void start(); });
void start();
