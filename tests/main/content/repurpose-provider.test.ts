import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createServices as createServicesInternal } from '../../../src/electron-main/features/content/services';
import { createAccount } from '../../../src/electron-main/features/content/account';
import { resourceHandleBrand } from '../../../src/electron-main/persistence/types';
import type { ResourceHandle } from '../../../src/electron-main/persistence/public';
import type { ContentServices } from '../../../src/electron-main/features/content/services';
import * as s from '../../../src/shared/schemas/content';
import type { Body, RepurposeSet, Workspace } from '../../../src/shared/schemas/content';

// E15-B provider boundary: one requested new piece, one strict createPiece
// proposal, the existing independent source review, and one possible correction.
// The fixture intercepts the real network calls made by the Content services
// adapter, so every assertion here is about the bytes Content would send and the
// replies it would accept. Nothing in this file contacts a provider.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-11-21T09:00:00.000Z';
const hex = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

// Distinctive markers prove which material entered the request.
const webSelected = 'WEB SELECTED: the team tested a reminder.';
const webUnselected = 'WEB UNSELECTED: revenue increased 40 percent.';
const webText = `${webSelected} ${webUnselected}`;
const importSelected = 'Speaker 1: the team tested a reminder; no measured result was reported.';
const importUnselected = 'IMPORT TAIL: an unselected closing remark.';
const importText = `${importSelected}\n\n${importUnselected}`;
const ideaSelected = 'IDEA SELECTED sentence about the experiment.';
const ideaUnselected = 'IDEA UNSELECTED sentence that must not be sent.';
const ideaText = `${ideaSelected}\n\n${ideaUnselected}`;
const excludedText = 'EXCLUDED SOURCE TEXT: revenue increased 40 percent.';
const briefTakeaway = 'BRIEF TAKEAWAY MARKER: separate the setup from the open question.';
const brandName = 'BRAND MARKER studio';
const publishedBody = 'PUBLISHED BODY MARKER that is not this origin.';
const retainedOriginal = 'UkVUQUlORUQtT1JJR0lOQUwtQllURVM=';

const ids = {
  project: id(1),
  brief: id(2),
  piece: id(3),
  pieceRevision: id(4),
  review: id(5),
  publication: id(6),
  webSource: id(11),
  webRevision: id(12),
  webPassage: id(13),
  webCapture: id(14),
  importSource: id(21),
  importRevision: id(22),
  importRun: id(23),
  importPassage: id(24),
  importTail: id(25),
  ideaSource: id(31),
  ideaRevision: id(32),
  ideaPassage: id(33),
  ideaOriginRevision: id(34),
  ideaRun: id(35),
  excludedSource: id(41),
  excludedRevision: id(42),
  request: id(51),
  proposal: id(52),
  message: id(53),
  set: id(61),
  setOperation: id(62),
  attempt: id(63),
  attemptOperation: id(64),
  predecessor: id(65),
};

const brand = {
  name: brandName,
  description: 'Evidence-first studio.',
  audience: 'small teams',
  tone: 'plain',
  examples: 'One claim per line.',
  avoid: 'Hype.',
};
const briefValue = {
  audience: 'operators',
  purpose: 'share the method',
  takeaway: briefTakeaway,
  angle: 'setup and open question',
  tone: 'plain',
  supportingMaterial: '',
  desiredAction: '',
  excerpt: '',
  interpretation: '',
  payoff: '',
};
// The captured context records every project source head, which is what staleness
// compares; only the assistance evidence entered the request.
const context = {
  briefRevisionId: ids.brief,
  sourceRevisionIds: [ids.webRevision, ids.importRevision, ids.ideaRevision, ids.excludedRevision],
};
const webRange = { segment: 0, start: 0, end: webSelected.length };
const importRange = { segment: 0, start: 0, end: importSelected.length };
const ideaRange = { segment: 0, start: 0, end: ideaSelected.length };

function webMetadata() {
  return {
    captureId: ids.webCapture,
    savedAt: at,
    digest: hex(webText),
    passages: [{ id: ids.webPassage, ordinal: 0, start: 0, end: webText.length }],
    receipt: { submission: hex('web submission'), projectId: ids.project },
    title: 'Report',
    byline: 'Studio',
    date: '2026-11-01',
    method: 'retrieved' as const,
    finalUrl: 'https://reports.example.org/experiment',
    requestedUrl: 'https://reports.example.org/experiment',
    retrievedAt: at,
    extractorVersion: 'fixture-1',
    coverage: 'partial' as const,
    limitations: 'Extraction covered the main article only.',
    metadataOrigin: 'publisher' as const,
    selection: null,
  };
}

// A workspace where the selected evidence, the excluded project material and the
// private editorial records are all present at once.
function fixture(): { state: Workspace; set: RepurposeSet } {
  const imported = (
    runId: string,
    passages: {
      id: string;
      text: string;
      startSeconds: number | null;
      endSeconds: number | null;
      speaker: string;
      uncertain: boolean;
      page: number | null;
    }[],
    limitations: string,
  ) => ({
    runId,
    origin: 'automatic' as const,
    coverage: 'partial' as const,
    limitations,
    passages,
  });
  const state: Workspace = {
    schemaVersion: 1,
    revision: 7,
    brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
    projects: [
      {
        id: ids.project,
        name: 'Experiment',
        archived: false,
        brand,
        sourceIds: [ids.webSource, ids.importSource, ids.ideaSource, ids.excludedSource],
        briefRevisionId: ids.brief,
        createdAt: at,
        updatedAt: at,
      },
    ],
    sources: [
      { id: ids.webSource, revisionId: ids.webRevision },
      {
        id: ids.importSource,
        revisionId: ids.importRevision,
        import: {
          filename: 'recording.m4a',
          format: 'm4a',
          byteLength: 18,
          base64: retainedOriginal,
          sha256: hex('retained-original'),
          retained: true,
          destinationProjectId: ids.project,
          title: 'Recording',
          status: 'completed',
          stage: 'transcription',
          error: '',
          runId: ids.importRun,
          candidateRevisionId: null,
          durationSeconds: 6,
          attempts: [
            {
              id: ids.importRun,
              status: 'completed',
              error: '',
              createdAt: at,
              baseRevisionId: null,
              resultRevisionId: ids.importRevision,
            },
          ],
        },
      },
      { id: ids.ideaSource, revisionId: ids.ideaRevision },
      { id: ids.excludedSource, revisionId: ids.excludedRevision },
    ],
    sourceRevisions: [
      {
        id: ids.webRevision,
        sourceId: ids.webSource,
        title: 'Report',
        kind: 'research',
        text: webText,
        reference: 'https://reports.example.org/experiment',
        tags: [],
        createdAt: at,
        web: webMetadata(),
      },
      {
        id: ids.importRevision,
        sourceId: ids.importSource,
        title: 'Recording',
        kind: 'transcript',
        text: importText,
        reference: '',
        tags: [],
        createdAt: at,
        imported: imported(
          ids.importRun,
          [
            {
              id: ids.importPassage,
              text: importSelected,
              startSeconds: 0,
              endSeconds: 4.5,
              speaker: 'Speaker 1',
              uncertain: true,
              page: null,
            },
            {
              id: ids.importTail,
              text: importUnselected,
              startSeconds: 4.5,
              endSeconds: 9,
              speaker: 'Speaker 1',
              uncertain: true,
              page: null,
            },
          ],
          'Automatically generated; verify wording and speaker attribution.',
        ),
      },
      {
        id: ids.ideaRevision,
        sourceId: ids.ideaSource,
        title: 'Captured from an idea',
        kind: 'transcript',
        text: ideaText,
        reference: '',
        tags: [],
        createdAt: at,
        imported: imported(
          ids.ideaRun,
          [
            {
              id: ids.ideaPassage,
              text: ideaSelected,
              startSeconds: null,
              endSeconds: null,
              speaker: '',
              uncertain: true,
              page: 2,
            },
            {
              id: id(36),
              text: ideaUnselected,
              startSeconds: null,
              endSeconds: null,
              speaker: '',
              uncertain: false,
              page: 3,
            },
          ],
          'Captured automatically; page locators identify the enclosing page.',
        ),
        provenance: {
          ideaId: id(37),
          referenceId: id(38),
          sourceId: ids.ideaSource,
          sourceRevisionId: ids.ideaOriginRevision,
          excerpt: ideaSelected,
          selection: { start: 0, end: ideaSelected.length },
        },
      },
      {
        id: ids.excludedRevision,
        sourceId: ids.excludedSource,
        title: 'Excluded',
        kind: 'notes',
        text: excludedText,
        reference: '',
        tags: [],
        createdAt: at,
      },
    ],
    briefs: [
      {
        id: ids.brief,
        projectId: ids.project,
        value: briefValue,
        sourceRevisionIds: [...context.sourceRevisionIds],
        createdAt: at,
      },
    ],
    pieces: [{ id: ids.piece, projectId: ids.project, name: 'Other draft', revisionId: ids.pieceRevision }],
    pieceRevisions: [
      {
        id: ids.pieceRevision,
        pieceId: ids.piece,
        body: { channel: 'linkedin', segments: ['UNSELECTED DRAFT body that must not be sent.'] },
        context: { briefRevisionId: ids.brief, sourceRevisionIds: [ids.webRevision] },
        createdAt: at,
      },
    ],
    reviews: [
      {
        id: ids.review,
        pieceId: ids.piece,
        revisionId: ids.pieceRevision,
        context: { briefRevisionId: ids.brief, sourceRevisionIds: [ids.webRevision] },
        checks: {
          accuracy: true,
          support: false,
          clarity: true,
          voice: true,
          takeaway: true,
          action: true,
          format: true,
        },
        questions: [],
        notes: 'PRIVATE REVIEW NOTE must not be sent.',
      },
    ],
    approvals: [],
    publications: [
      {
        id: ids.publication,
        pieceId: ids.piece,
        revisionId: ids.pieceRevision,
        body: { channel: 'linkedin', segments: [publishedBody] },
        publishedAt: '2026-11-18',
        reference: '',
        notes: 'PRIVATE PUBLICATION NOTE must not be sent.',
        recordedAt: at,
      },
    ],
    learnings: [
      {
        publicationId: ids.publication,
        audienceQuestions: 'PRIVATE LEARNING questions',
        observations: 'PRIVATE LEARNING observations',
        results: 'PRIVATE LEARNING results',
        interpretation: 'PRIVATE LEARNING interpretation',
        lesson: 'PRIVATE LEARNING lesson',
        nextExperiment: 'PRIVATE LEARNING next',
      },
    ],
    requests: [
      {
        id: ids.request,
        retryOf: null,
        target: { projectId: ids.project, pieceId: ids.piece, revisionId: ids.pieceRevision },
        context: { briefRevisionId: ids.brief, sourceRevisionIds: [ids.webRevision] },
        sourceRevisionIds: [ids.webRevision],
        includeBrief: false,
        includeBrand: false,
        includeHistory: false,
        includeReview: false,
        purpose: 'chat',
        prompt: 'PRIVATE CHAT TRANSCRIPT prompt',
        channel: 'linkedin',
        selection: null,
        status: 'completed',
        error: '',
        createdAt: at,
      },
    ],
    proposals: [
      {
        id: ids.proposal,
        requestId: ids.request,
        target: { projectId: ids.project, pieceId: ids.piece, revisionId: ids.pieceRevision },
        context: { briefRevisionId: ids.brief, sourceRevisionIds: [ids.webRevision] },
        change: { kind: 'discussion', text: 'PRIVATE CHAT TRANSCRIPT answer' },
        explanation: 'PRIVATE CHAT TRANSCRIPT explanation',
        appliedId: null,
        status: 'open',
        createdAt: at,
      },
    ],
    messages: [
      {
        id: ids.message,
        projectId: ids.project,
        requestId: ids.request,
        role: 'user',
        text: 'PRIVATE CHAT TRANSCRIPT message',
        createdAt: at,
      },
    ],
    deliveries: [],
    repurposeSets: [],
  };
  const set: RepurposeSet = {
    id: ids.set,
    projectId: ids.project,
    operationId: ids.setOperation,
    creationDigest: hex('synthetic creation'),
    origin: { kind: 'source', sourceId: ids.webSource, revisionId: ids.webRevision, range: webRange },
    context: { briefRevisionId: ids.brief, sourceRevisionIds: [...context.sourceRevisionIds] },
    version: 4,
    createdAt: at,
    updatedAt: at,
    value: {
      name: 'Method thread',
      body: { channel: 'x', segments: [''] },
      treatment: 'explain',
      direction: 'Audience: creators who run small tests.',
    },
    dismissed: false,
    receipt: null,
    assistance: {
      evidence: [
        { sourceId: ids.webSource, revisionId: ids.webRevision, range: webRange },
        { sourceId: ids.importSource, revisionId: ids.importRevision, range: importRange },
        { sourceId: ids.ideaSource, revisionId: ids.ideaRevision, range: ideaRange },
      ],
      includeBrief: true,
      brand,
      candidateId: null,
      pendingId: null,
    },
    attempts: [
      {
        id: ids.attempt,
        operationId: ids.attemptOperation,
        predecessorId: null,
        version: 3,
        startedAt: at,
        finishedAt: null,
        status: 'running',
        failure: null,
        suggestion: null,
        explanation: '',
      },
    ],
  };
  return { state, set };
}

function createServices(): ContentServices {
  const handle: ResourceHandle<'content.account'> = {
    [resourceHandleBrand]: { resource: 'content.account', invariant: (v) => v },
    read: async () => null,
    replace: async () => {},
  };
  return createServicesInternal(
    createAccount(handle, { available: () => false, encrypt: () => '', decrypt: () => '' }),
  );
}

// The frozen services port is optional so a build without AI can omit it. The test
// fails with a clear message instead of a silent no-op when it is missing.
function run(set: RepurposeSet, state: Workspace, signal = new AbortController().signal) {
  const services = createServices();
  const generate = services.generateRepurpose;
  if (!generate) throw new Error('Content services must expose the repurpose generation port');
  return generate.call(services, set, state, signal);
}

type ProviderRequest = {
  model: string;
  store?: boolean;
  max_output_tokens: number;
  text: { format: { type: string; name: string; schema: unknown; strict?: boolean } };
  input: { role: string; content: string }[];
};
type Proposal = { change: { kind: string; name?: string; body?: Body }; explanation: string };
type AuditField = { id: string; text: string; role?: string };
type AuditBody = {
  fields: AuditField[];
  sources?: { sourceRevisionId: string; excerpts: { index: number; text: string }[] }[];
};
type Verdict = {
  verdict: 'supported' | 'nonfactual' | 'app_status' | 'unsupported';
  claimChecks?: unknown[];
  evidence?: unknown[];
  appFactIds?: unknown[];
  reason?: string;
};

const response = (data: unknown) =>
  new Response(
    JSON.stringify({
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(data) }] }],
    }),
    { headers: { 'content-type': 'application/json' } },
  );

const isCopy = (field: AuditField) => field.role === 'public_copy' || /body\.segments/.test(field.id);

// A supported verdict must cite a real supplied chunk, so the fixture cites the
// first non-empty excerpt of the first supplied source. Reviews are built from the
// fields the adapter actually asked about, never from a hard-coded shape.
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
              claimChecks: verdict.claimChecks ?? [
                { assertion: 'A supplied source sentence.', classification: 'entailed', counterexample: '' },
              ],
              evidence: verdict.evidence ?? evidence,
              appFactIds: [],
              reason: verdict.reason ?? 'Supported by the selected source.',
            },
          ];
        return [
          field.id,
          {
            claimChecks: verdict.claimChecks ?? [],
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

// The adapter may look at the proposal schema before the review; the fixture only
// depends on the two response formats Content already uses.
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
const normalized = (value: unknown) => JSON.stringify(value).replace(/\s+/g, '');

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 1000; attempt++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const proposalFor = (body: Body, name = 'Method thread'): Proposal => ({
  change: { kind: 'createPiece', name, body },
  explanation: 'Separates the setup, the observation and the open question.',
});

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-repurpose-key');
  vi.stubEnv('CONTENT_SUPABASE_URL', '');
  vi.stubEnv('CONTENT_SUPABASE_ANON_KEY', '');
  vi.stubEnv('CONTENT_OPENAI_MODEL', 'synthetic-test-model');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('E15-B repurpose generation boundary', () => {
  it('uses a single-output workspace fixture that is valid on its own', () => {
    const { state, set } = fixture();
    const parsed = s.workspace.safeParse(state);
    expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues.slice(0, 3))).toBe(true);
    expect(s.repurposeSet.safeParse(set).success).toBe(true);
    expect(s.repurposeOriginal(state, set.origin)!.segments).toEqual([webSelected]);
    expect(s.repurposeStale(state, set)).toBe('');
  });

  it('asks for exactly one new piece on the requested channel and returns the reviewed body', async () => {
    const { state, set } = fixture();
    const body: Body = {
      channel: 'x',
      segments: ['Setup: the team tested a reminder.', 'Open question: why participants returned.'],
    };
    const transportFixture = transport({ proposals: [proposalFor(body)] });
    const result = await run(set, state);
    expect(result).toEqual({
      body,
      support: [{ revisionId: ids.webRevision, start: 0, end: webSelected.length }],
      explanation: 'Separates the setup, the observation and the open question.',
    });
    expect(transportFixture.fetchMock).toHaveBeenCalledTimes(2);
    const request = transportFixture.sent[0]!;
    expect(request.text.format.name).toBe('content_proposal');
    // One output only: the response schema admits a createPiece change and nothing
    // that could rewrite, replace, schedule or publish.
    const schema = normalized(request.text.format.schema);
    expect(schema).toContain('createPiece');
    for (const forbidden of ['replaceText', 'discussion', 'angles', 'appliedId', 'approval', 'publication']) {
      expect(schema, forbidden).not.toContain(forbidden);
    }
    // The requested channel, treatment and direction are part of the request.
    expect(schema).toContain('"enum":["x"]');
    expect(schema).not.toContain('"enum":["linkedin"]');
    const payload = payloadOf(request);
    expect(payload).not.toContain('Method thread');
    expect(payload).toContain('explain');
    expect(payload).toContain('Audience: creators who run small tests.');
    expect(transportFixture.sent[1]!.text.format.name).toBe('content_grounding');
  });

  it('clips the selected web, imported and idea ranges and excludes unrelated material', async () => {
    const { state, set } = fixture();
    const transportFixture = transport({
      proposals: [proposalFor({ channel: 'x', segments: ['Adapted segment.'] })],
    });
    await run(set, state);

    // Generation, the independent review and any correction all receive the same
    // clipped material.
    for (const request of transportFixture.sent) {
      const payload = payloadOf(request);
      expect(payload).toContain(webSelected);
      expect(payload).toContain(importSelected);
      expect(payload).toContain(ideaSelected);
      for (const absent of [
        webUnselected,
        importUnselected,
        ideaUnselected,
        excludedText,
        publishedBody,
        'PRIVATE PUBLICATION NOTE',
        'PRIVATE LEARNING',
        'PRIVATE REVIEW NOTE',
        'PRIVATE CHAT TRANSCRIPT',
        'UNSELECTED DRAFT',
        retainedOriginal,
        'base64',
      ]) {
        expect(payload, absent).not.toContain(absent);
      }
      // Locators, coverage and uncertainty travel with the clipped material so the
      // reviewer can weigh it; they are not a second copy of the source.
      expect(payload).toContain(ids.importPassage);
      expect(payload).toContain(ids.ideaPassage);
      expect(payload).toContain('Extraction covered the main article only.');
      expect(payload).toContain('Automatically generated; verify wording and speaker attribution.');
      expect(payload).toMatch(/"coverage":\s*"partial"/);
      expect(payload).toMatch(/"uncertain":\s*true/);
      expect(payload).toMatch(/"startSeconds":\s*0/);
      expect(payload).toMatch(/"page":\s*2/);
    }
  });

  it('includes the brief and brand only when the set captured them', async () => {
    const { state, set } = fixture();
    const withContext = transport({ proposals: [proposalFor({ channel: 'x', segments: ['Adapted.'] })] });
    await run(set, state);
    const included = payloadOf(withContext.sent[0]!);
    expect(included).toContain(briefTakeaway);
    expect(included).toContain(brandName);

    const bare = transport({ proposals: [proposalFor({ channel: 'x', segments: ['Adapted.'] })] });
    await run({ ...set, assistance: { ...set.assistance!, includeBrief: false, brand: null } }, state);
    const omitted = payloadOf(bare.sent[0]!);
    expect(omitted).not.toContain(briefTakeaway);
    expect(omitted).not.toContain(brandName);
  });

  it('corrects one unsupported claim and keeps the requested channel', async () => {
    const { state, set } = fixture();
    const rejected: Proposal = proposalFor({
      channel: 'x',
      segments: ['The reminder increased attendance, so the method worked.'],
    });
    const corrected: Proposal = proposalFor({ channel: 'x', segments: ['The team tested a reminder.'] });
    const counterexample = 'The reminder was tested and attendance may have changed for other reasons.';
    let reviews = 0;
    const transportFixture = transport({
      proposals: [rejected, corrected],
      verdicts: (field) => {
        if (!isCopy(field)) return { verdict: 'nonfactual' };
        reviews++;
        return reviews === 1
          ? {
              verdict: 'supported',
              claimChecks: [
                {
                  assertion: 'The reminder increased attendance.',
                  classification: 'not_entailed',
                  counterexample,
                },
              ],
            }
          : { verdict: 'supported' };
      },
    });
    const result = await run(set, state);
    expect(result.body).toEqual(corrected.change.body);
    expect(transportFixture.fetchMock).toHaveBeenCalledTimes(4);

    const repair = payloadOf(transportFixture.sent[2]!);
    expect(repair).toContain(counterexample);
    expect(repair).toContain('The reminder increased attendance, so the method worked.');
    const repairSchema = normalized(transportFixture.sent[2]!.text.format.schema);
    // The correction keeps the change kind and the requested channel.
    expect(repairSchema).toContain('createPiece');
    expect(repairSchema).toContain('"enum":["x"]');
    expect(repairSchema).not.toContain('"enum":["linkedin"]');
    // The final review also receives the rejected proposal as comparison context.
    expect(payloadOf(transportFixture.sent[3]!)).toContain(
      'The reminder increased attendance, so the method worked.',
    );
  });

  it('fails closed when the corrected candidate is still unsupported', async () => {
    const { state, set } = fixture();
    const rejected: Proposal = proposalFor({ channel: 'x', segments: ['The reminder increased attendance.'] });
    const transportFixture = transport({
      proposals: [rejected, proposalFor({ channel: 'x', segments: ['The reminder caused attendance to rise.'] })],
      verdicts: (field) =>
        isCopy(field)
          ? {
              verdict: 'supported',
              claimChecks: [
                {
                  assertion: 'The reminder increased attendance.',
                  classification: 'not_entailed',
                  counterexample: 'Attendance could be unchanged.',
                },
              ],
            }
          : { verdict: 'nonfactual' },
    });
    await expect(run(set, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    // One proposal, one review, one correction, one recheck: never a third attempt.
    expect(transportFixture.fetchMock).toHaveBeenCalledTimes(4);
  });

  it('rejects unsupported explanations through the correction limit without broadening the evidence', async () => {
    const { state, set } = fixture();
    const proposal = {
      ...proposalFor({ channel: 'x', segments: ['What might we test?'] }),
      explanation: 'This improved attendance.',
    };
    const { sent } = transport({
      proposals: [proposal, proposal],
      verdicts: (field) => ({ verdict: field.id === 'explanation' ? 'unsupported' : 'nonfactual' }),
    });
    await expect(run(set, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(sent).toHaveLength(4);
    for (const request of sent) {
      for (const excluded of [
        webUnselected,
        importUnselected,
        ideaUnselected,
        excludedText,
        retainedOriginal,
        'PRIVATE',
      ]) {
        expect(payloadOf(request)).not.toContain(excluded);
      }
    }
  });

  it('clips the second matching passage by saved UTF-16 offsets in both calls', async () => {
    const { state, set } = fixture();
    const revision = state.sourceRevisions.find((r) => r.id === ids.importRevision)!;
    const repeated = '🧪 Report';
    const passages = revision.imported!.passages;
    passages[0]!.text = repeated;
    passages[1]!.text = 'omitted prefix ' + repeated + ' omitted suffix';
    revision.text = passages.map((p) => p.text).join('\n\n');
    const start = revision.text.lastIndexOf(repeated);
    const item = set.assistance!.evidence.find((e) => e.revisionId === revision.id)!;
    item.range = { segment: 0, start, end: start + repeated.length };
    set.origin = { kind: 'source', ...item };
    const { sent } = transport({ proposals: [proposalFor({ channel: 'x', segments: ['What next?'] })] });
    await run(set, state);
    expect(sent).toHaveLength(2);
    for (const request of sent) {
      const payload = payloadOf(request);
      expect(payload.split(repeated)).toHaveLength(2);
      expect(payload).toContain(ids.importTail);
      expect(payload).not.toContain(ids.importPassage);
      expect(payload).not.toContain('omitted prefix');
      expect(payload).not.toContain('omitted suffix');
      expect(payload).toContain('"startSeconds":4.5');
    }
  });

  it('keeps only the second repeated web and converted Idea passage, including the right page', async () => {
    const { state, set } = fixture();
    const web = state.sourceRevisions.find((r) => r.id === ids.webRevision)!;
    const idea = state.sourceRevisions.find((r) => r.id === ids.ideaRevision)!;
    const phrase = '🧪 identical phrase';
    const start = phrase.length + 2;
    const end = start + phrase.length;
    web.text = idea.text = [phrase, phrase].join('\n\n');
    web.web!.passages = [
      { id: ids.webPassage, ordinal: 0, start: 0, end: phrase.length },
      { id: id(91), ordinal: 1, start, end },
    ];
    web.web!.digest = hex(web.text);
    for (const passage of idea.imported!.passages) passage.text = phrase;
    for (const revision of [web, idea]) {
      const range = { segment: 0, start, end };
      set.assistance!.evidence = [{ sourceId: revision.sourceId, revisionId: revision.id, range }];
      set.origin = { kind: 'source', sourceId: revision.sourceId, revisionId: revision.id, range };
      const { sent } = transport({ proposals: [proposalFor({ channel: 'x', segments: ['What next?'] })] });
      const result = await run(set, state);
      expect(result).toMatchObject({ support: [{ revisionId: revision.id, start, end }] });
      expect(sent).toHaveLength(2);
      for (const request of sent) {
        const payload = payloadOf(request);
        expect(payload.split(phrase)).toHaveLength(2);
        expect(payload).not.toContain(ideaSelected);
        expect(payload).toContain(revision.web ? '"ordinal":1' : '"page":3');
        expect(payload).not.toContain(revision.web ? '"ordinal":0' : '"page":2');
      }
    }
  });

  it('rejects support that cites an excluded revision', async () => {
    const { state, set } = fixture();
    const { sent } = transport({
      proposals: [proposalFor({ channel: 'x', segments: ['Attendance rose.'] })],
      verdicts: (field) =>
        isCopy(field)
          ? { verdict: 'supported', evidence: [{ sourceRevisionId: ids.excludedRevision, excerptIndex: 0 }] }
          : { verdict: 'nonfactual' },
    });
    await expect(run(set, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(sent).toHaveLength(2);
  });

  it('rebases a Research selection without sending parent IDs, digests or omitted text', async () => {
    const { state, set } = fixture();
    const web = state.sourceRevisions.find(item => item.id === ids.webRevision)!;
    const parentDigest = hex('private parent');
    web.web!.parent = { sourceId: id(92), sourceRevisionId: id(93), start: 138, end: 138 + web.text.length, parentDigest };
    const range = { segment: 0, start: 4, end: webSelected.length };
    set.origin = { kind: 'source', sourceId: web.sourceId, revisionId: web.id, range };
    set.assistance!.evidence = [{ sourceId: web.sourceId, revisionId: web.id, range }];
    const { sent } = transport({ proposals: [proposalFor({ channel: 'x', segments: ['What next?'] })] });
    await run(set, state);
    expect(sent).toHaveLength(2);
    for (const request of sent) {
      const json = payloadOf(request);
      expect(json).toContain(JSON.stringify({ start: 142, end: 138 + webSelected.length }));
      for (const excluded of [id(92), id(93), parentDigest, webUnselected, webSelected]) expect(json).not.toContain(excluded);
    }
  });

  it('preflights encoded provider bytes before the first send', async () => {
    const { state, set } = fixture();
    const web = state.sourceRevisions.find(item => item.id === ids.webRevision)!;
    web.text = '界'.repeat(48000);
    web.web!.passages[0]!.end = web.text.length;
    web.web!.digest = hex(web.text);
    set.origin = { kind: 'source', sourceId: web.sourceId, revisionId: web.id, range: null };
    set.assistance!.evidence = [{ sourceId: web.sourceId, revisionId: web.id, range: null }];
    const { fetchMock } = transport({ proposals: [] });
    await expect(run(set, state)).rejects.toThrow('AI_LIMIT_EXCEEDED');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses multiple provider outputs even when each is individually valid', async () => {
    const { state, set } = fixture();
    const proposal = proposalFor({ channel: 'x', segments: ['What next?'] });
    const message = { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(proposal) }] };
    const fetchMock = vi.fn(async () => Response.json({ status: 'completed', output: [message, message] }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(run(set, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('limits a browser capture to its chosen words and reports unverified coverage', async () => {
    const { state, set } = fixture();
    const source = state.sourceRevisions.find(item => item.id === ids.webRevision)!;
    const { captureId, savedAt, digest, passages, receipt, finalUrl } = webMetadata();
    source.web = { method: 'browser', metadataOrigin: 'browser', coverage: 'selection', title: 'Reported page title',
      capturedAt: savedAt, byline: null, date: null, captureId, savedAt, digest, passages, receipt, finalUrl };
    const { sent } = transport({ proposals: [proposalFor({ channel: 'x', segments: ['What next?'] })] });
    await run(set, state);
    expect(sent).toHaveLength(2);
    for (const request of sent) {
      const json = payloadOf(request);
      expect(json).toContain(webSelected);
      expect(json).toContain('Browser selection only');
      for (const excluded of [webUnselected, finalUrl, savedAt, digest, receipt.submission, 'Reported page title'])
        expect(json).not.toContain(excluded);
    }
  });

  it('refuses a proposal for another channel before it can become a candidate', async () => {
    const { state, set } = fixture();
    const transportFixture = transport({
      proposals: [proposalFor({ channel: 'linkedin', segments: ['A LinkedIn post instead of the thread.'] })],
    });
    await expect(run(set, state)).rejects.toThrow(/^AI_(GROUNDING_UNCERTAIN|UNAVAILABLE)$/);
    expect(transportFixture.fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it.each([
    [429, 'AI_LIMIT_EXCEEDED'],
    [500, 'AI_UNAVAILABLE'],
    [400, 'AI_UNAVAILABLE'],
  ] as const)('maps provider status %s to %s', async (status, error) => {
    const { state, set } = fixture();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: 'synthetic' }), { status }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(run(set, state)).rejects.toThrow(error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed on a malformed review without returning the candidate', async () => {
    const { state, set } = fixture();
    const fetchMock = vi.fn(async (_url: unknown, init: RequestInit) => {
      const parsed: ProviderRequest = JSON.parse(String(init.body));
      if (parsed.text.format.name === 'content_proposal')
        return response(proposalFor({ channel: 'x', segments: ['Adapted segment.'] }));
      // A review that omits a requested field is inconclusive, never a pass.
      return response({ fields: {} });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(run(set, state)).rejects.toThrow('AI_GROUNDING_UNCERTAIN');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops on cancellation without another provider call', async () => {
    const { state, set } = fixture();
    const fetchMock = vi.fn(
      (_url: unknown, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const pending = run(set, state, controller.signal);
    await until(() => fetchMock.mock.calls.length === 1, 'the first provider call');
    controller.abort();
    await expect(pending).rejects.toThrow('AI_STOPPED');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
