import { expect, it } from 'vitest';
import { repurposeOriginal, workspace } from '../../../src/shared/schemas/content';
import { isWire } from '../../../src/shared/contracts/wire';

const uuid = () => crypto.randomUUID();
const createdAt = '2026-12-01T00:00:00.000Z';
const projectId = uuid(),
  pieceId = uuid(),
  revisionId = uuid(),
  publicationId = uuid();
const context = { briefRevisionId: uuid(), sourceRevisionIds: [] };
const body = { channel: 'linkedin', segments: ['  Published 😀 sample sample  '] };
const newer = { id: uuid(), pieceId, context, createdAt, body: { ...body, segments: ['New private wording'] } };
const origin = { kind: 'publication', pieceId, revisionId, publicationId, range: null } as const;
const data = {
  schemaVersion: 1,
  revision: 7,
  brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [],
  briefs: [],
  sources: [],
  sourceRevisions: [],
  messages: [],
  requests: [],
  proposals: [],
  deliveries: [],
  approvals: [],
  reviews: [],
  learnings: [],
  pieces: [{ id: pieceId, projectId, revisionId: newer.id, name: 'Parent' }],
  pieceRevisions: [{ id: revisionId, pieceId, body, context, createdAt }, newer],
  publications: [
    {
      id: publicationId,
      pieceId,
      revisionId,
      body,
      publishedAt: '2026-12-01',
      reference: '',
      notes: 'Private',
      recordedAt: createdAt,
    },
  ],
};

it('RP01 resolves the recorded publication after the author changed the draft', () => {
  const w = workspace.parse(data);
  expect(repurposeOriginal(w, origin)).toEqual(body);
  expect(repurposeOriginal(w, { ...origin, revisionId: newer.id })).toBeNull();
  w.publications[0]!.body.segments = ['Forged'];
  expect(repurposeOriginal(w, origin)).toBeNull();
});

it('RP03 keeps exact UTF-16 offsets and rejects split surrogate pairs and empty selections', () => {
  const w = workspace.parse(data);
  const select = (start: number, end: number, segment = 0) =>
    repurposeOriginal(w, { ...origin, range: { start, end, segment } });
  expect(select(22, 30)?.segments).toEqual(['sample  ']);
  for (const pair of [
    [0, 1],
    [12, 13],
    [13, 14],
    [10, 31],
    [2, 2],
    [4, 3],
    [-1, 5],
  ] as const)
    expect(select(pair[0], pair[1])).toBeNull();
  expect(select(2, 5, 1)).toBeNull();
});

it('keeps the saved manual output within wire depth and bounds encoded edits independently', () => {
  const value = {
    name: 'Adaptation',
    body: { channel: 'x', segments: ['hello'] },
    treatment: 'adapt',
    direction: '',
  };
  const set = {
    id: uuid(),
    projectId,
    operationId: uuid(),
    creationDigest: 'a'.repeat(64),
    origin,
    context,
    version: 1,
    createdAt,
    updatedAt: createdAt,
    value,
    dismissed: false,
    receipt: null,
  };
  expect(isWire({ ok: true, value: workspace.parse({ ...data, repurposeSets: [set] }) }, 4194304)).toBe(true);
  value.body.segments = Array(3).fill('漢'.repeat(16000));
  expect(isWire({ action: { kind: 'edit', value } })).toBe(false);
});
