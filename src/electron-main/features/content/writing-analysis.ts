import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { CommandContext } from '../../ipc/public';
import type {
  PatternExcerpt,
  PatternFinding,
  PatternSelection,
  PatternSource,
  WritingAnalysis,
  WritingPatterns,
} from '../../../shared/schemas/content';
import type { ResolvedExample } from './writing-patterns';

const maxFindings = 5;
const maxExampleBytes = 24 * 1024;
const deadlineMs = 30_000;
const retentionMs = 10 * 60 * 1000;
const maxActive = 2;
const maxRecords = 32;
const categories = ['opening', 'structure', 'language', 'formatting', 'ending', 'words'] as const;

const instructionSchema = z
  .string()
  .min(1)
  .max(240)
  .refine((value) => value === value.trim() && !/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(value));

// The model may only name supplied labels and half-open UTF-16 spans inside the
// exact excerpt text. Any other shape is unverifiable and is discarded.
const responseSchema = z.strictObject({
  findings: z
    .array(
      z.strictObject({
        category: z.enum(categories),
        instruction: instructionSchema,
        references: z
          .array(
            z.strictObject({
              label: z.string().uuid(),
              start: z.number().int().nonnegative(),
              end: z.number().int().nonnegative(),
            }),
          )
          .min(2)
          .max(20),
      }),
    )
    .max(maxFindings),
});

type Key = { analysisId: string; projectId: string; expectedAccountEpoch: number };
type Send = (excerpts: PatternExcerpt[], signal: AbortSignal) => Promise<unknown>;
type Analysis = {
  id: string;
  key: Key;
  window: number | undefined;
  selection: PatternSelection;
  local: PatternFinding[];
  excerpts: PatternExcerpt[];
  labels: Map<string, { pieceId: string; side: PatternExcerpt['side']; text: string }>;
  authorized: () => boolean;
  block: 'limit' | 'unsafe' | null;
  started: boolean;
  status: WritingAnalysis;
  controller: AbortController;
  deadline: ReturnType<typeof setTimeout> | null;
  watch: ReturnType<typeof setInterval> | null;
  expiry: ReturnType<typeof setTimeout> | null;
  expiresAt: number | null;
};

const mapId = (ctx: CommandContext, analysisId: string) => `${ctx.windowId ?? 'internal'}:${analysisId}`;

function serialize(excerpts: PatternExcerpt[]): number {
  return Buffer.byteLength(JSON.stringify({ excerpts }), 'utf8');
}

function unsafe(text: string): boolean {
  // Only normal paragraph whitespace may leave the device.
  return /[\p{Cc}\p{Cs}]|:\/\/|www\.|@/iu.test(text.replace(/[\t\n\r]/gu, ''));
}

export function createWritingAnalysis() {
  const records = new Map<string, Analysis>();

  function settle(record: Analysis, status: WritingAnalysis): void {
    if (record.status.status !== 'pending') return;
    record.status = status;
    if (record.deadline) clearTimeout(record.deadline);
    record.deadline = null;
    record.labels.clear();
    record.excerpts = [];
    record.expiresAt = Date.now() + retentionMs;
    record.expiry = setTimeout(() => {
      if (records.get(record.id) === record) remove(record);
    }, retentionMs);
  }

  function fail(record: Analysis): void {
    if (record.status.status !== 'pending') return;
    settle(record, { status: 'failed' });
    record.controller.abort();
  }

  function stop(record: Analysis): void {
    if (record.deadline) clearTimeout(record.deadline);
    if (record.watch) clearInterval(record.watch);
    if (record.expiry) clearTimeout(record.expiry);
    record.deadline = null;
    record.watch = null;
    record.expiry = null;
    if (record.status.status === 'pending') record.status = { status: 'failed' };
    record.controller.abort();
  }

  function remove(record: Analysis): void {
    stop(record);
    records.delete(record.id);
  }

  function expired(record: Analysis): boolean {
    return record.expiresAt !== null && Date.now() >= record.expiresAt;
  }

  // A stale, foreign or expired analysis is reported as absent so a Renderer
  // cannot learn about another window's analysis from an error code.
  function requireRecord(key: Key, ctx: CommandContext): Analysis {
    const record = records.get(mapId(ctx, key.analysisId));
    if (!ctx.isAuthorized() || !record) throw new Error('NOT_FOUND');
    if (record.key.projectId !== key.projectId || record.key.expectedAccountEpoch !== key.expectedAccountEpoch) {
      throw new Error('NOT_FOUND');
    }
    if (!record.authorized() || expired(record)) {
      stop(record);
      records.delete(record.id);
      throw new Error('NOT_FOUND');
    }
    return record;
  }

  function active(): number {
    let count = 0;
    for (const record of records.values()) if (record.started && record.status.status === 'pending') count += 1;
    return count;
  }

  function derive(record: Analysis, item: z.infer<typeof responseSchema>['findings'][number]): PatternFinding | null {
    const support = new Map<string, PatternFinding['support'][number]>();
    for (const { label, start, end } of item.references) {
      const passage = record.labels.get(label);
      if (!passage || start >= end || end > passage.text.length) return null;
      const span = passage.text.slice(start, end);
      if (!span.trim() || /[\p{Cs}]/u.test(span)) return null;
      const { pieceId, side } = passage;
      const quote = support.get(pieceId) ?? { pieceId, before: null, after: '' };
      if (quote[side]) return null;
      quote[side] = span;
      support.set(pieceId, quote);
    }
    const evidence = [...support.values()];
    if (evidence.length < 2 || evidence.some(item => !item.after)) return null;
    return { category: item.category, instruction: item.instruction, support: evidence, contrary: null };
  }

  function interpret(record: Analysis, response: unknown): PatternFinding[] {
    const parsed = responseSchema.safeParse(response);
    if (!parsed.success) throw new Error('INVALID_INPUT');
    const findings: PatternFinding[] = [];
    const seen = new Set<string>();
    for (const item of parsed.data.findings) {
      const finding = derive(record, item);
      if (!finding) continue;
      const identity = `${finding.category}\u0000${finding.instruction}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      findings.push(finding);
    }
    return findings.slice(0, maxFindings);
  }

  async function run(record: Analysis, ctx: CommandContext, send: Send): Promise<void> {
    let response: unknown;
    try {
      response = await send(record.excerpts.map((item) => ({ ...item })), record.controller.signal);
    } catch {
      fail(record);
      return;
    }
    if (record.status.status !== 'pending') return;
    if (record.controller.signal.aborted || !ctx.isAuthorized() || !record.authorized()) {
      fail(record);
      return;
    }
    let findings: PatternFinding[];
    try {
      findings = interpret(record, response);
    } catch {
      fail(record);
      return;
    }
    settle(record, { status: 'ready', findings });
  }

  function prepare(
    input: PatternSelection,
    ctx: CommandContext,
    examples: ResolvedExample[],
    findings: PatternFinding[],
  ): WritingPatterns {
    if (!ctx.isAuthorized()) throw new Error('NOT_FOUND');
    if (records.has(mapId(ctx, input.analysisId))) throw new Error('CONFLICT');
    // A new authoritative selection replaces the previous analysis in this window.
    for (const [id, record] of records) {
      if (record.window === ctx.windowId) {
        stop(record);
        records.delete(id);
      }
    }
    const excerpts: PatternExcerpt[] = [];
    const labels: Analysis['labels'] = new Map();
    for (const {option, passages} of examples) {
      const group = randomUUID();
      for (const {side, text} of passages) {
        const label = randomUUID();
        excerpts.push({ label, group, side, text });
        labels.set(label, { pieceId: option.pieceId, side, text });
      }
    }
    const block = excerpts.some(item => unsafe(item.text)) ? 'unsafe'
      : serialize(excerpts) > maxExampleBytes ? 'limit' : null;
    if (block) {
      excerpts.length = 0;
      labels.clear();
    }
    const id = mapId(ctx, input.analysisId);
    const record: Analysis = {
      id,
      key: {
        analysisId: input.analysisId,
        projectId: input.projectId,
        expectedAccountEpoch: input.expectedAccountEpoch,
      },
      window: ctx.windowId,
      selection: structuredClone(input),
      local: structuredClone(findings),
      excerpts,
      labels,
      authorized: ctx.isAuthorized,
      block,
      started: false,
      status: { status: 'pending' },
      controller: new AbortController(),
      deadline: null,
      watch: null,
      expiry: null,
      expiresAt: null,
    };
    record.expiresAt = Date.now() + retentionMs;
    record.watch = setInterval(() => {
      if (!record.authorized() || expired(record)) remove(record);
    }, 250);
    records.set(id, record);
    if (records.size > maxRecords) {
      for (const [stale, value] of records) {
        if (records.size <= maxRecords) break;
        if (value === record) continue;
        stop(value);
        records.delete(stale);
      }
    }
    return {
      findings: record.local.map((item) => structuredClone(item)),
      excerpts: excerpts.map((item) => ({ ...item })),
      aiBlocked: block,
    };
  }

  function selection(key: Key, ctx: CommandContext): PatternSelection {
    return structuredClone(requireRecord(key, ctx).selection);
  }

  function start(key: Key, ctx: CommandContext, send: Send): WritingAnalysis {
    const record = requireRecord(key, ctx);
    if (record.started) throw new Error('CONFLICT');
    if (record.block === 'limit') throw new Error('LIMIT_EXCEEDED');
    if (record.block === 'unsafe') throw new Error('INVALID_INPUT');
    if (active() >= maxActive) throw new Error('BUSY');
    record.started = true;
    record.status = { status: 'pending' };
    record.deadline = setTimeout(() => fail(record), deadlineMs);
    record.expiresAt = null;
    void run(record, ctx, send);
    return { status: 'pending' };
  }

  function get(key: Key, ctx: CommandContext): WritingAnalysis {
    const record = requireRecord(key, ctx);
    if (!record.started) throw new Error('NOT_FOUND');
    return structuredClone(record.status);
  }

  function discard(key: Key, ctx: CommandContext): void {
    if (!ctx.isAuthorized()) throw new Error('NOT_FOUND');
    const id = mapId(ctx, key.analysisId);
    const record = records.get(id);
    if (!record) return;
    if (record.key.projectId !== key.projectId || record.key.expectedAccountEpoch !== key.expectedAccountEpoch) return;
    stop(record);
    records.delete(id);
  }

  function finding(key: Key, ctx: CommandContext, source: PatternSource): PatternFinding {
    const record = requireRecord(key, ctx);
    if (source.analysisId !== key.analysisId) throw new Error('INVALID_INPUT');
    if (source.kind === 'local') {
      const value = record.local[source.index];
      if (!value) throw new Error('NOT_FOUND');
      return structuredClone(value);
    }
    if (record.status.status !== 'ready') throw new Error('NOT_FOUND');
    const value = record.status.findings[source.index];
    if (!value) throw new Error('NOT_FOUND');
    return structuredClone(value);
  }

  function clear(): void {
    for (const record of records.values()) stop(record);
    records.clear();
  }

  return { prepare, selection, start, get, discard, finding, clear };
}
