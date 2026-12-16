import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createServices as createServicesInternal } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import type {
  Body,
  RepurposeSet,
  Workspace,
  WritingPreference,
  WritingRef,
} from '../../../src/shared/schemas/content';

// E16-C1 provider payload separation. The real Content services adapter builds the
// request. Writing memory is an untrusted style section of generation and any
// correction, and never part of the independent grounding review or its evidence.
// The fixture intercepts the adapter's network calls, so every assertion is about
// the bytes Content would send. Nothing here contacts a provider.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-16T10:00:00.000Z';
const hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

const SOURCE_MARKER = 'SOURCE MARKER: the team tested a reminder with eight customers.';
const SOURCE_UNSELECTED = 'SOURCE TAIL: an unselected closing remark.';
const SOURCE_TEXT = `${SOURCE_MARKER}\n\n${SOURCE_UNSELECTED}`;

const LI_MARKER = 'LI MEMORY: open with the observation.';
const X_MARKER = 'X MEMORY: lead each segment with one point.';
const BOTH_MARKER = 'BOTH MEMORY: avoid the phrase game changer.';
const UPDATED_MARKER = 'X MEMORY UPDATED: name the result first.';
const OLD_MARKER = 'LI MEMORY OLD: start with a question.';
const EXAMPLE_MARKER = 'EXAMPLE MARKER: old private draft passage that must never travel.';

const ids = {
  project: id(1),
  brief: id(2),
  source: id(3),
  sourceRevision: id(4),
  set: id(5),
  setOperation: id(6),
  attempt: id(7),
  attemptOperation: id(8),
  preferenceLi: id(11),
  preferenceX: id(12),
  preferenceBoth: id(13),
  preferenceOld: id(14),
};

const emptyBrief = {
  audience: '',
  purpose: '',
  takeaway: '',
  angle: '',
  tone: '',
  supportingMaterial: '',
  desiredAction: '',
  excerpt: '',
  interpretation: '',
  payoff: '',
};

function preference(
  preferenceId: string,
  category: WritingPreference['category'],
  scope: WritingPreference['scope'],
  instruction: string,
  version = 1,
): WritingPreference {
  return {
    id: preferenceId,
    projectId: ids.project,
    version,
    category,
    scope,
    instruction,
    active: true,
    origin: 'manual',
    createdAt: at,
    updatedAt: at,
  };
}

type FixtureOptions = {
  refs?: WritingRef[];
  revoked?: boolean;
  preferences?: WritingPreference[];
  channel?: 'linkedin' | 'x';
};

function fixture(options: FixtureOptions = {}): { state: Workspace; set: RepurposeSet } {
  const preferences =
    options.preferences ?? [
      preference(ids.preferenceLi, 'opening', 'linkedin', LI_MARKER),
      preference(ids.preferenceX, 'opening', 'x', X_MARKER),
      preference(ids.preferenceBoth, 'words', 'both', BOTH_MARKER),
    ];
  const set: RepurposeSet = {
    id: ids.set,
    projectId: ids.project,
    operationId: ids.setOperation,
    creationDigest: hex('synthetic creation'),
    origin: { kind: 'source', sourceId: ids.source, revisionId: ids.sourceRevision, range: { segment: 0, start: 0, end: SOURCE_MARKER.length } },
    context: { briefRevisionId: ids.brief, sourceRevisionIds: [ids.sourceRevision] },
    version: 2,
    createdAt: at,
    updatedAt: at,
    value: {
      name: 'Synthetic payload row',
      body: { channel: options.channel ?? 'x', segments: [''] },
      treatment: 'explain',
      direction: 'Audience: creators who run small tests.',
    },
    dismissed: false,
    receipt: null,
    assistance: {
      evidence: [{ sourceId: ids.source, revisionId: ids.sourceRevision, range: { segment: 0, start: 0, end: SOURCE_MARKER.length } }],
      includeBrief: false,
      brand: null,
      candidateId: null,
      pendingId: null,
    },
    attempts: [
      {
        id: ids.attempt,
        operationId: ids.attemptOperation,
        predecessorId: null,
        version: 2,
        startedAt: at,
        finishedAt: null,
        status: 'running',
        failure: null,
        suggestion: null,
        explanation: '',
        ...(options.refs?.length ? { writingRefs: options.refs } : {}),
        ...(options.revoked ? { writingRevoked: true as const } : {}),
      },
    ],
  };
  const state: Workspace = {
    schemaVersion: 1,
    revision: 3,
    brand: { name: '', description: '', audience: '', tone: '', examples: EXAMPLE_MARKER, avoid: '' },
    projects: [
      {
        id: ids.project,
        name: 'Experiment',
        archived: false,
        sourceIds: [ids.source],
        briefRevisionId: ids.brief,
        createdAt: at,
        updatedAt: at,
      },
    ],
    sources: [{ id: ids.source, revisionId: ids.sourceRevision }],
    sourceRevisions: [
      {
        id: ids.sourceRevision,
        sourceId: ids.source,
        title: 'Report',
        kind: 'notes',
        text: SOURCE_TEXT,
        reference: '',
        tags: [],
        createdAt: at,
      },
    ],
    briefs: [
      {
        id: ids.brief,
        projectId: ids.project,
        value: emptyBrief,
        sourceRevisionIds: [ids.sourceRevision],
        createdAt: at,
      },
    ],
    pieces: [],
    pieceRevisions: [],
    reviews: [],
    approvals: [],
    publications: [],
    learnings: [],
    requests: [],
    proposals: [],
    messages: [],
    deliveries: [],
    writingSettings: [{ projectId: ids.project, enabled: true, version: 1 }],
    writingPreferences: preferences,
    repurposeSets: [set],
  };
  return { state, set };
}

function createServices(): ContentServices {
  const handle: ResourceHandle<'content.account'> = {
    [resourceHandleBrand]: { resource: 'content.account', invariant: (value) => value },
    read: async () => null,
    replace: async () => {},
  };
  return createServicesInternal(
    createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }),
  );
}

function run(set: RepurposeSet, state: Workspace, signal = new AbortController().signal, current?: () => Promise<boolean>) {
  const services = createServices();
  const generate = services.generateRepurpose;
  if (!generate) throw new Error('Content services must expose the repurpose generation port');
  return generate.call(services, set, state, signal, current);
}

type ProviderRequest = {
  model: string;
  text: { format: { type: string; name: string; schema: unknown } };
  input: { role: string; content: string }[];
};
type Proposal = { change: { kind: string; name?: string; body?: Body }; explanation: string };
type AuditField = { id: string; text: string; role?: string };
type AuditBody = {
  fields: AuditField[];
  sources?: { sourceRevisionId: string; excerpts: { index: number; text: string }[] }[];
};
type Verdict = { verdict: 'supported' | 'nonfactual' | 'unsupported'; reason?: string };

const response = (data: unknown) =>
  new Response(
    JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }],
    }),
    { headers: { 'content-type': 'application/json' } },
  );

const isCopy = (field: AuditField) => field.role === 'public_copy' || /body\.segments/.test(field.id);

// A review verdict cites the first supplied source excerpt, so the adapter's own
// reference validation accepts the fixture.
function audit(body: AuditBody, decide: (field: AuditField) => Verdict = () => ({ verdict: 'nonfactual' })) {
  const cited = (body.sources ?? []).find((source) =>
    source.excerpts.some((excerpt) => excerpt.text.trim().length > 0),
  );
  const evidence = cited
    ? [
        {
          sourceRevisionId: cited.sourceRevisionId,
          excerptIndex: cited.excerpts.find((excerpt) => excerpt.text.trim().length > 0)!.index,
        },
      ]
    : [];
  return {
    fields: Object.fromEntries(
      body.fields.map((field) => {
        const verdict = decide(field);
        if (verdict.verdict === 'supported')
          return [
            field.id,
            {
              verdict: 'supported',
              claimChecks: [{ assertion: 'A supplied source sentence.', classification: 'entailed', counterexample: '' }],
              evidence,
              appFactIds: [],
              reason: verdict.reason ?? 'Supported by the selected source.',
            },
          ];
        return [
          field.id,
          {
            claimChecks: [],
            verdict: verdict.verdict,
            evidence: [],
            appFactIds: [],
            reason: verdict.reason ?? 'Editorial wording.',
          },
        ];
      }),
    ),
  };
}

const defaultVerdicts = (field: AuditField): Verdict =>
  isCopy(field) ? { verdict: 'supported' } : { verdict: 'nonfactual' };

function transport(plan: { proposals: Proposal[]; verdicts?: (field: AuditField) => Verdict }) {
  const sent: ProviderRequest[] = [];
  const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
    const parsed: ProviderRequest = JSON.parse(String(init.body));
    sent.push(parsed);
    expect(parsed.text.format.type).toBe('json_schema');
    if (parsed.text.format.name === 'content_proposal') {
      const proposal = plan.proposals.shift();
      expect(proposal, 'the adapter must not ask for more proposals than were planned').toBeDefined();
      return response(proposal);
    }
    expect(parsed.text.format.name).toBe('content_grounding');
    const body = JSON.parse(parsed.input[1]!.content) as AuditBody;
    return response(audit(body, plan.verdicts ?? defaultVerdicts));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { sent, fetchMock };
}

const payloadOf = (request: ProviderRequest): string => {
  expect(request.input).toHaveLength(2);
  return request.input[1]!.content;
};
const dataOf = (request: ProviderRequest): Record<string, unknown> =>
  JSON.parse(payloadOf(request)) as Record<string, unknown>;
const proposalPayloads = (sent: ProviderRequest[]) =>
  sent.filter((request) => request.text.format.name === 'content_proposal');
const reviewPayloads = (sent: ProviderRequest[]) =>
  sent.filter((request) => request.text.format.name === 'content_grounding');
const MEMORY_MARKERS = [LI_MARKER, X_MARKER, BOTH_MARKER, UPDATED_MARKER, OLD_MARKER, EXAMPLE_MARKER];

const proposalFor = (body: Body, name = 'Synthetic output'): Proposal => ({
  change: { kind: 'createPiece', name, body },
  explanation: 'Uses only the selected material.',
});

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-repurpose-memory-key');
  vi.stubEnv('CONTENT_SUPABASE_URL', '');
  vi.stubEnv('CONTENT_SUPABASE_ANON_KEY', '');
  vi.stubEnv('CONTENT_OPENAI_MODEL', 'synthetic-test-model');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('E16-C1 repurpose write-memory payload separation', () => {
  it('sends the channel selection to generation and never to the independent review', async () => {
    const { state, set } = fixture({ refs: [{ id: ids.preferenceX, version: 1 }, { id: ids.preferenceBoth, version: 1 }] });
    const transportFixture = transport({
      proposals: [proposalFor({ channel: 'x', segments: ['A synthesised segment.'] })],
    });
    await run(set, state);
    expect(transportFixture.sent).toHaveLength(2);
    const [proposal, review] = transportFixture.sent;
    expect(proposal!.text.format.name).toBe('content_proposal');
    expect(review!.text.format.name).toBe('content_grounding');
    const generation = dataOf(proposal!);
    expect(generation.writingMemory).toEqual([X_MARKER, BOTH_MARKER]);
    expect(payloadOf(proposal!)).not.toContain(LI_MARKER);
    // The review keeps the selected evidence but receives no style instructions,
    // preference identities or unrelated examples.
    expect(payloadOf(review!)).toContain(SOURCE_MARKER);
    expect(payloadOf(review!)).not.toContain(SOURCE_UNSELECTED);
    expect(payloadOf(proposal!)).not.toContain(SOURCE_UNSELECTED);
    for (const marker of MEMORY_MARKERS) expect(payloadOf(review!), marker).not.toContain(marker);
    const reviewData = dataOf(review!);
    expect(reviewData.writingMemory).toBeUndefined();
    expect(payloadOf(review!)).not.toContain('writingMemory');
  });

  it('sends nothing when the attempt omitted a selection', async () => {
    const { state, set } = fixture();
    const transportFixture = transport({
      proposals: [proposalFor({ channel: 'x', segments: ['A synthesised segment.'] })],
    });
    await run(set, state);
    const [proposal, review] = transportFixture.sent;
    expect(dataOf(proposal!).writingMemory).toBeUndefined();
    expect(payloadOf(review!)).not.toContain('writingMemory');
    for (const marker of MEMORY_MARKERS) {
      expect(payloadOf(proposal!), marker).not.toContain(marker);
      expect(payloadOf(review!), marker).not.toContain(marker);
    }
  });

  it('keeps memory in the permitted correction and out of both reviews', async () => {
    const { state, set } = fixture({ refs: [{ id: ids.preferenceX, version: 1 }, { id: ids.preferenceBoth, version: 1 }] });
    const rejected = proposalFor({ channel: 'x', segments: ['UNSUPPORTED-1 the trial doubled revenue.'] });
    const corrected = proposalFor({ channel: 'x', segments: ['The team tested a reminder.'] });
    const transportFixture = transport({
      proposals: [rejected, corrected],
      verdicts: (field) =>
        isCopy(field) && field.text.includes('UNSUPPORTED-1')
          ? { verdict: 'unsupported', reason: 'The selected source does not state a revenue change.' }
          : defaultVerdicts(field),
    });
    await run(set, state);
    expect(transportFixture.sent).toHaveLength(4);
    const [first, firstReview, correction, secondReview] = transportFixture.sent;
    expect(proposalPayloads(transportFixture.sent)).toEqual([first, correction]);
    expect(reviewPayloads(transportFixture.sent)).toEqual([firstReview, secondReview]);

    // Generation and the correction use the same approved style section.
    expect(dataOf(first!).writingMemory).toEqual([X_MARKER, BOTH_MARKER]);
    expect(dataOf(correction!).writingMemory).toEqual([X_MARKER, BOTH_MARKER]);
    expect(dataOf(correction!).groundingIssues).toBeDefined();
    // The correction is told to preserve the requested channel and treatment while
    // it repairs the unsupported assertion.
    expect(dataOf(correction!).channel).toBe('x');
    expect(dataOf(correction!).treatment).toBe('explain');
    for (const review of [firstReview!, secondReview!]) {
      for (const marker of MEMORY_MARKERS) expect(payloadOf(review), marker).not.toContain(marker);
      expect(payloadOf(review)).not.toContain('writingMemory');
    }
  });

  it.each([0, 1, 2, 3])('checks revocation before provider call %i', async allowedCalls => {
    const { state, set } = fixture({ refs: [{ id: ids.preferenceX, version: 1 }] });
    const { sent } = transport({
      proposals: ['Unsupported result.', 'Corrected result.'].map(text => proposalFor({ channel: 'x', segments: [text] })),
      verdicts: field => isCopy(field) && field.text === 'Unsupported result.'
        ? { verdict: 'unsupported', reason: 'Missing evidence.' } : defaultVerdicts(field),
    });
    await expect(run(set, state, undefined, async () => sent.length < allowedCalls))
      .rejects.toThrow('AI_WRITING_CHANGED');
    expect(sent).toHaveLength(allowedCalls);
  });

  it('uses the explicitly updated selection on a retry attempt', async () => {
    const { state, set } = fixture({
      refs: [{ id: ids.preferenceX, version: 2 }],
      preferences: [
        preference(ids.preferenceX, 'opening', 'x', UPDATED_MARKER, 2),
        preference(ids.preferenceOld, 'opening', 'linkedin', OLD_MARKER),
        preference(ids.preferenceBoth, 'words', 'both', BOTH_MARKER),
      ],
    });
    const transportFixture = transport({
      proposals: [proposalFor({ channel: 'x', segments: ['A synthesised segment.'] })],
    });
    await run(set, state);
    const [proposal, review] = transportFixture.sent;
    expect(dataOf(proposal!).writingMemory).toEqual([UPDATED_MARKER]);
    expect(payloadOf(proposal!)).not.toContain(OLD_MARKER);
    expect(payloadOf(proposal!)).not.toContain(BOTH_MARKER);
    for (const marker of MEMORY_MARKERS) expect(payloadOf(review!), marker).not.toContain(marker);
  });

  it('refuses a revoked attempt before contacting the provider', async () => {
    const { state, set } = fixture({
      refs: [{ id: ids.preferenceX, version: 1 }],
      revoked: true,
    });
    const transportFixture = transport({ proposals: [proposalFor({ channel: 'x', segments: ['Never sent.'] })] });
    await expect(run(set, state)).rejects.toThrow();
    expect(transportFixture.fetchMock).not.toHaveBeenCalled();
  });
});
