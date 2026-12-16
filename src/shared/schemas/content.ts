import { z } from 'zod';

export const id = z.string().uuid();
export const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const shortText = z.string().max(500);
export const text = z.string().max(48000);
export const timestamp = z.string().datetime();
export const calendarDate = z.string().date();
export const calendarTimeZone = z.string().min(1).max(100);
export const planDetails = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('date'), date: calendarDate, preparationDate: z.nullable(calendarDate) }),
  z.strictObject({ kind: z.literal('timed'), date: calendarDate, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), timeZone: calendarTimeZone, instant: timestamp, preparationDate: z.nullable(calendarDate) })
]);
export const planOutcome = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('active') }),
  z.strictObject({ kind: z.literal('removed') }),
  z.strictObject({ kind: z.literal('fulfilled'), publicationId: id })
]);
export const planVersion = z.strictObject({ id, details: planDetails, outcome: planOutcome, createdAt: timestamp });
export const calendarPlan = z.strictObject({ id, pieceId: id, versions: z.array(planVersion).min(1).max(200) });
export const calendarScope = z.strictObject({ projectIds: z.array(id).min(1).max(100), from: calendarDate, to: calendarDate, timeZone: calendarTimeZone });
export const calendarChange = z.strictObject({ pieceId: id, expectedPlanVersionId: z.nullable(id), previous: z.nullable(planDetails), next: planDetails });
export const calendarEdit = z.strictObject({ pieceId: id, next: planDetails });
export const calendarConversation = z.strictObject({ id, scope: calendarScope, prompt: z.string().min(1).max(4000), answer: z.string().max(48000), changes: z.array(calendarChange).max(100), status: z.enum(['answer', 'open', 'applied', 'dismissed']), appliedChanges: z.array(calendarEdit).max(100).optional(), createdAt: timestamp });
export const calendar = z.strictObject({ displayTimeZone: calendarTimeZone, plans: z.array(calendarPlan).max(4000), conversations: z.array(calendarConversation).max(500) });
export type PlanDetails = z.infer<typeof planDetails>;
export type CalendarPlan = z.infer<typeof calendarPlan>;
export type PlanVersion = z.infer<typeof planVersion>;
export type CalendarScope = z.infer<typeof calendarScope>;
export type CalendarChange = z.infer<typeof calendarChange>;
export type CalendarConversation = z.infer<typeof calendarConversation>;
export type Calendar = z.infer<typeof calendar>;
export const reference = z.string().max(2000).refine(value => value === '' || /^https?:\/\/[^\s]+$/.test(value));
export const channel = z.enum(['linkedin', 'x']);
export const sourceKind = z.enum(['notes', 'transcript', 'question', 'research', 'draft']);
export const brand = z.strictObject({ name: shortText, description: text, audience: shortText, tone: shortText, examples: text, avoid: text });
export const briefValue = z.strictObject({ audience: shortText, purpose: shortText, takeaway: shortText, angle: text, tone: shortText, supportingMaterial: text, desiredAction: shortText, excerpt: text, interpretation: text, payoff: shortText });
export const body = z.strictObject({ channel, segments: z.array(z.string().max(16000)).min(1).max(100) }).refine(value => value.channel === 'x' || value.segments.length === 1);
export const context = z.strictObject({ briefRevisionId: id, sourceRevisionIds: z.array(id).max(100) });
export const project = z.strictObject({ id, name: shortText, archived: z.boolean(), brand: z.optional(brand), sourceIds: z.array(id).max(100), briefRevisionId: id, createdAt: timestamp, updatedAt: timestamp, preferredFormat: z.optional(channel) });
export const importFormat = z.enum(['txt', 'docx', 'pdf', 'mp3', 'm4a', 'wav', 'mp4', 'mov']);
export const importStatus = z.enum(['uploading', 'queued', 'processing', 'completed', 'partial', 'failed', 'cancelled', 'interrupted', 'candidate']);
export const importStage = z.enum(['upload', 'extraction', 'transcription']);
export const importError = z.enum(['', 'unsupported', 'unreadable', 'protected', 'limit', 'language', 'noText', 'noSpeech', 'noAudio', 'provider', 'interrupted']);
export const passage = z.strictObject({ id, text: z.string().min(1).max(48000), startSeconds: z.number().finite().nonnegative().max(60).nullable(), endSeconds: z.number().finite().nonnegative().max(60).nullable(), speaker: z.string().max(100), uncertain: z.boolean(), page: z.number().int().positive().max(100).nullable() });
export const importedRevision = z.strictObject({ runId: id, origin: z.enum(['automatic', 'correction']), coverage: z.enum(['complete', 'partial']), limitations: z.string().max(2000), passages: z.array(passage).min(1).max(300) });
export const importAttempt = z.strictObject({ id, status: importStatus, error: importError, createdAt: timestamp, baseRevisionId: z.nullable(id), resultRevisionId: z.nullable(id) });
export const sourceImport = z.strictObject({ filename: z.string().min(1).max(255), format: importFormat, byteLength: z.number().int().positive().max(1048576), base64: z.string().max(1398104), sha256: z.string().max(64), retained: z.boolean(), destinationProjectId: z.nullable(id), title: z.string().min(1).max(500), status: importStatus, stage: importStage, error: importError, runId: id, candidateRevisionId: z.nullable(id), durationSeconds: z.number().finite().positive().max(60).nullable(), attempts: z.array(importAttempt).min(1).max(20) });
export const source = z.strictObject({ id, revisionId: z.nullable(id), import: z.optional(sourceImport) });
export const ideaSelection = z.strictObject({ start: revision, end: revision }).refine(value => value.end > value.start);
// Web capture. No browser URL API in the ES-only schema program.
export function publicAddress(value: string): boolean {
  if (value.length > 2000 || /[\s\\#]|%(?![a-f\d]{2})/i.test(value)) return false;
  const host = /^https:\/\/([^:/?@]+)(?::443)?(?:[/?]|$)/i.exec(value)?.[1]?.toLowerCase();
  if (!host || host.length > 253 || !host.includes('.') || !/[a-z]$/i.test(host) ||
      /(?:^|\.)(localhost|local|internal|home|lan|corp|test|invalid|onion|arpa|private|intranet|example|localdomain)$/.test(host) ||
      !host.split('.').every(label => /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/.test(label))) return false;
  try {
    decodeURIComponent(value);
    return (value.split('?').slice(1).join('?')).split(/[&;]/).every(pair =>
      !/(token|secret|passw|signature|credential|authorization|session|api[_-]?key|^key$|^pwd$|^sas$|^expires$|^key-pair-id$|_key$|_sig$|^sig$|^auth$|^code$|^jwt$|^x-amz-|^x-goog-|^policy$)/i.test(decodeURIComponent(pair.split('=')[0] ?? '')));
  } catch { return false; }
}
const webAddress = z.string().refine(publicAddress);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const webPassage = z.strictObject({ id, ordinal: revision, start: revision, end: revision });
const capturedText = z.string().max(48000).refine(value => !!value.trim());
const savedParent = z.strictObject({ sourceId: id, sourceRevisionId: id, start: revision, end: revision, parentDigest: digest });
// The clipboard format is compact JSON. Round-tripping the original input
// rejects duplicate keys and ambiguous escape spellings. No page is contacted.
const browserInstant = z.string().datetime({ precision: 3 });
const browserTitle = z.string().max(500).refine(value => !!value.trim() && !/[\p{Cs}\p{Cc}]/u.test(value));
const browserEnvelope = z.strictObject({
  format: z.literal('content-selection/1'),
  url: z.string().refine(value => publicAddress(value) && !/[\p{Cs}\p{Cc}]/u.test(value)),
  title: z.optional(browserTitle),
  text: z.string().max(48000).refine(value => !!value.trim() && !value.includes('\0') && !/\p{Cs}/u.test(value)),
  capturedAt: z.optional(browserInstant)
});
export function parseBrowserCapture(raw: string): Readonly<z.infer<typeof browserEnvelope>> | null {
  if (raw.length > 96 * 1024) return null;
  let bytes = 0;
  for (const character of raw) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4;
    if (bytes > 96 * 1024) return null;
  }
  try {
    const input: unknown = JSON.parse(raw);
    const result = browserEnvelope.safeParse(input);
    return result.success && JSON.stringify(input) === raw ? result.data : null;
  } catch { return null; }
}
export const webMetadata = z.discriminatedUnion('method', [
  z.strictObject({
    parent: z.optional(savedParent), captureId: id, savedAt: timestamp, digest, passages: z.array(webPassage).length(1),
    receipt: z.strictObject({ submission: digest, projectId: z.nullable(id) }).optional(),
    method: z.literal('browser'), metadataOrigin: z.literal('browser'), coverage: z.literal('selection'),
    finalUrl: webAddress, title: z.nullable(browserTitle), capturedAt: z.nullable(browserInstant),
    byline: z.null(), date: z.null()
  }),
  z.strictObject({ parent: z.optional(savedParent), captureId: id, savedAt: timestamp, digest, passages: z.array(webPassage).min(1).max(300),
  receipt: z.strictObject({ submission: digest, projectId: z.nullable(id) }).optional(), title: z.nullable(shortText), byline: z.nullable(shortText), date: z.nullable(shortText), method: z.literal('pasted'), metadataOrigin: z.literal('creator'), finalUrl: webAddress, coverage: z.literal('selection') }),
  z.strictObject({ parent: z.optional(savedParent), captureId: id, savedAt: timestamp, digest, passages: z.array(webPassage).min(1).max(300),
  receipt: z.strictObject({ submission: digest, projectId: z.nullable(id) }).optional(), title: z.nullable(shortText), byline: z.nullable(shortText), date: z.nullable(shortText), finalUrl: webAddress, retrievedAt: timestamp, extractorVersion: z.string().min(1).max(100),
  coverage: z.enum(['extracted','partial']), limitations: z.string().max(2000), method: z.literal('retrieved'), metadataOrigin: z.literal('publisher'), requestedUrl: webAddress,
    selection: z.strictObject({ start: revision, end: revision, parentDigest: digest }).nullable() })
]);
export const webFailure = z.enum(['restricted','denied','unsupported','unreadable','limit','timeout','busy','offline','disabled']);
export const extractorResponse = z.union([
  z.strictObject({ version: z.literal(1), title: z.nullable(shortText), byline: z.nullable(shortText), date: z.nullable(shortText), finalUrl: webAddress, retrievedAt: timestamp, extractorVersion: z.string().min(1).max(100),
  coverage: z.enum(['extracted','partial']), limitations: z.string().max(2000), blocks: z.array(z.string().max(48000).refine(value => !!value.trim() && value.trim() === value && !value.includes('\r'))).min(1).max(300) }),
  z.strictObject({ error: webFailure })
]);
const previewKey = { expectedAccountEpoch: revision, previewId: id };
const observedHead = { sourceId: id, expectedHead: id };
export const webPreviewInput = z.strictObject(previewKey);
export const startWebPreviewInput = z.strictObject({ expectedAccountEpoch: revision, previewId: id, selector: z.union([z.strictObject({ url: webAddress }), z.strictObject(observedHead)]) });
export const webPreview = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('failed'), error: webFailure }),
  z.strictObject({ status: z.literal('ready'), requestedUrl: webAddress, title: z.nullable(shortText), byline: z.nullable(shortText), date: z.nullable(shortText), finalUrl: webAddress, retrievedAt: timestamp, extractorVersion: z.string().min(1).max(100),
  coverage: z.enum(['extracted','partial']), limitations: z.string().max(2000), text: capturedText, digest, passages: z.array(webPassage).min(1).max(300), expiresAt: timestamp })
]);
const choice = { previewId: id, digest, selection: z.nullable(ideaSelection), acceptPartial: z.boolean() };
export const saveWebCaptureInput = z.strictObject({ expectedAccountEpoch: revision, expectedRevision: revision, captureId: id, projectId: z.nullable(id), title: z.string().max(500).refine(value => !!value.trim()), tags: z.array(shortText).max(20),
  material: z.union([z.strictObject(choice), z.strictObject({ browserCapture: z.string().refine(raw => parseBrowserCapture(raw) !== null) }), z.strictObject({ url: webAddress, text: capturedText, byline: z.nullable(shortText), date: z.nullable(shortText) })]) });
export const adoptWebUpdateInput = z.strictObject({ expectedAccountEpoch: revision, expectedRevision: revision, captureId: id, sourceId: id, expectedHead: id, previewId: id, digest, selection: z.nullable(ideaSelection), acceptPartial: z.boolean() });
export const webSaved = z.strictObject({ revision, id, revisionId: id, unchanged: z.boolean() });
export type WebPreview = z.infer<typeof webPreview>;
export type WebMetadata = z.infer<typeof webMetadata>;
export type WebStart = z.infer<typeof startWebPreviewInput>;
export type WebSubmission = z.infer<typeof saveWebCaptureInput> | z.infer<typeof adoptWebUpdateInput>;
export const sourceRevision = z.strictObject({ excerptOf: z.strictObject({ sourceId: id, sourceRevisionId: id, start: revision, end: revision }).optional(), id, sourceId: id, title: shortText, kind: sourceKind, text, reference, tags: z.array(shortText).max(20), createdAt: timestamp, imported: z.optional(importedRevision), web: z.optional(webMetadata), provenance: z.strictObject({ ideaId: id, referenceId: id, sourceId: id, sourceRevisionId: id, excerpt: text, selection: z.optional(ideaSelection) }).optional() });
export const briefRevision = z.strictObject({ id, projectId: id, value: briefValue, sourceRevisionIds: z.array(id).max(100), createdAt: timestamp });
export const piece = z.strictObject({ id, projectId: id, name: shortText, revisionId: id });
export const pieceRevision = z.strictObject({ id, pieceId: id, body, context, createdAt: timestamp });
export const reviewChecks = z.strictObject({ accuracy: z.boolean(), support: z.boolean(), clarity: z.boolean(), voice: z.boolean(), takeaway: z.boolean(), action: z.boolean(), format: z.boolean() });
export const question = z.strictObject({ id, text: shortText, blocking: z.boolean(), resolved: z.boolean() });
export const passageReview = z.strictObject({ sourceRevisionId: id, passageId: id, fidelity: z.boolean(), suitability: z.boolean() });
export const review = z.strictObject({ id, pieceId: id, revisionId: id, context, checks: reviewChecks, questions: z.array(question).max(100), notes: text, supportingPassages: z.array(passageReview).max(300).optional() });
export const approval = z.strictObject({ id, pieceId: id, revisionId: id, context, reviewId: id, approvedBy: shortText, createdAt: timestamp });
export const publication = z.strictObject({ id, pieceId: id, revisionId: id, body, publishedAt: z.string().date(), reference, notes: text, recordedAt: timestamp });
export const learning = z.strictObject({ publicationId: id, audienceQuestions: text, observations: text, results: text, interpretation: text, lesson: text, nextExperiment: text });
export const researchCitation = z.strictObject({ sourceRevisionId: id, passageId: z.nullable(id), start: revision, end: revision });
export type ResearchCitation = z.infer<typeof researchCitation>;
export const message = z.strictObject({ citations: z.array(researchCitation).max(300).optional(), id, projectId: id, requestId: id, role: z.enum(['user', 'assistant']), text, createdAt: timestamp });
export const target = z.strictObject({ projectId: id, pieceId: z.nullable(id), revisionId: z.nullable(id) });
const writingVersion = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const writingRef = z.strictObject({ id, version: writingVersion });
const writingRefs = z.array(writingRef).max(6);
const writingCategory = z.enum(['opening', 'structure', 'language', 'formatting', 'ending', 'words']);
const writingScope = z.enum(['linkedin', 'x', 'both']);
const writingInstruction = z.string().min(1).max(240).refine(value =>
  value === value.trim() && !/[\p{Cc}\p{Zl}\p{Zp}\p{Cs}]/u.test(value));
const writingExample = z.strictObject({
  pieceId: id, revisionId: id, proposalId: z.optional(id), beforeRevisionId: z.optional(id),
  range: z.strictObject({ segment: revision, start: revision, end: revision }).optional(),
});
const patternIdentity = z.strictObject({ pieceId: id, revisionId: id, proposalId: z.nullable(id), approvalId: z.nullable(id) });
const writingPreference = z.strictObject({
  category: writingCategory, scope: writingScope, instruction: writingInstruction, id, projectId: id, version: writingVersion, active: z.boolean(),
  origin: z.enum(['manual', 'edit', 'passage', 'pattern']), patternExamples: z.array(patternIdentity).min(2).max(10).optional(), example: z.optional(writingExample), createdAt: timestamp, updatedAt: timestamp,
});
const writingSetting = z.strictObject({ projectId: id, enabled: z.boolean(), version: writingVersion });
const patternOption = z.strictObject({ pieceId: id, revisionId: id, proposalId: z.nullable(id), approvalId: z.nullable(id), name: shortText, createdAt: timestamp, before: z.array(text).max(100).nullable(), after: z.array(text).max(100) });
const patternRange = z.strictObject({ side: z.enum(['before','after']), segment: revision, start: revision, end: revision });
export const listWritingExamplesInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, channel });
export const writingExamples = z.array(patternOption).max(2000);
export const findWritingPatternsInput = z.strictObject({
  expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, channel, confirmed: z.literal(true), analysisId: id,
  examples: z.array(z.strictObject({ pieceId: id, revisionId: id, proposalId: z.nullable(id), approvalId: z.nullable(id), exclusions: z.array(patternRange).max(64) })).min(2).max(10),
});
const patternEvidence = z.strictObject({ pieceId: id, before: z.nullable(text), after: text });
const patternFinding = z.strictObject({
  category: writingCategory, instruction: writingInstruction, support: z.array(patternEvidence).min(2).max(10),
  contrary: z.array(patternEvidence).max(10).nullable(),
});
const patternExcerpt = z.strictObject({ label: id, group: id, side: z.enum(['before','after']), text });
export const writingPatterns = z.strictObject({
  findings: z.array(patternFinding).max(5), excerpts: z.array(patternExcerpt).max(2000),
  aiBlocked: z.enum(['limit','unsafe']).nullable(),
});
export const writingAnalysisInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, analysisId: id });
export const startWritingAnalysisInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, analysisId: id, consent: z.literal(true) });
export const writingAnalysis = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('failed') }),
  z.strictObject({ status: z.literal('ready'), findings: z.array(patternFinding).max(5) }),
]);
const patternSource = z.strictObject({ analysisId: id, kind: z.enum(['local','ai']), index: z.number().int().min(0).max(4) });
export type PatternSource = z.infer<typeof patternSource>;
export type PatternOption = z.infer<typeof patternOption>;
export type PatternSelection = z.infer<typeof findWritingPatternsInput>;
export type PatternFinding = z.infer<typeof patternFinding>;
export type PatternExcerpt = z.infer<typeof patternExcerpt>;
export type WritingPatterns = z.infer<typeof writingPatterns>;
export type WritingAnalysis = z.infer<typeof writingAnalysis>;

export const importWritingPreferenceInput = z.strictObject({ expectedAccountEpoch: revision, expectedRevision: revision, projectId: id, sourceProjectId: id, preference: writingRef, scope: writingScope });
export const saveWritingPreferenceInput = z.strictObject({
  pattern: z.optional(patternSource),
  expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, category: writingCategory, scope: writingScope, instruction: writingInstruction, existing: z.nullable(writingRef), replace: z.optional(writingRef), example: z.optional(writingExample),
});
export const setWritingPreferenceStateInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, preference: writingRef, active: z.boolean(), replace: z.optional(writingRef) });
export const setWritingMemoryEnabledInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, enabled: z.boolean(), settingsVersion: revision });
export const forgetWritingPreferenceInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, preference: writingRef });
export const clearWritingMemoryInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, expectedRevision: revision, settingsVersion: revision, count: z.number().int().min(0).max(30) });
export const previewWritingMemoryInput = z.strictObject({ expectedAccountEpoch: revision, projectId: id, purpose: z.enum(['draft', 'revise']), channel, excluded: z.array(id).max(6) });
export const writingPreview = z.strictObject({
  settingsVersion: revision, enabled: z.boolean(), effective: z.array(writingPreference).max(6),
  overridden: z.array(writingPreference).max(6), selected: writingRefs,
});
export const writingSelection = z.strictObject({ purpose: z.enum(['draft', 'revise']), channel, projectId: id, settingsVersion: revision, refs: writingRefs });
export type WritingSelection = z.infer<typeof writingSelection>;
export type WritingPreview = z.infer<typeof writingPreview>;
export type WritingPreference = z.infer<typeof writingPreference>;
export type WritingExample = z.infer<typeof writingExample>;
export type WritingRef = z.infer<typeof writingRef>;

export const request = z.strictObject({ writingRefs: z.optional(writingRefs), writingRevoked: z.literal(true).optional(), id, retryOf: z.nullable(id), threadId: z.optional(id), draftRevisionIds: z.array(id).max(100).optional(), target, context, sourceRevisionIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: text, channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable(), status: z.enum(['pending', 'running', 'completed', 'stopped', 'failed']), error: shortText, createdAt: timestamp });
export const change = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('brief'), value: briefValue }),
  z.strictObject({ kind: z.literal('createPiece'), name: shortText, body }),
  z.strictObject({ kind: z.literal('replaceText'), segment: revision, start: revision, end: revision, before: text, after: text }),
  z.strictObject({ kind: z.literal('piece'), body }),
  z.strictObject({ kind: z.literal('discussion'), text }),
  z.strictObject({ kind: z.literal('angles'), angles: z.array(z.strictObject({ angle: text, benefit: text, support: text, gaps: text })).min(1).max(5) })
]);
export const proposal = z.strictObject({ resultingRevisionId: z.optional(id), id, requestId: id, target, context, change, appliedChange: z.optional(change), explanation: text, appliedId: z.nullable(id), status: z.enum(['open', 'applied', 'dismissed']), createdAt: timestamp });
export const deliveryRecord = z.strictObject({ id, pieceIds: z.array(id).max(100), revisionIds: z.array(id).max(100), method: z.enum(['copy', 'export']), createdAt: timestamp });
export const ideaDevelopment = z.strictObject({ audience: shortText, angle: text, benefit: shortText, takeaway: shortText, preferredFormat: z.enum(['', 'linkedin', 'x']) });
export const ideaValue = z.strictObject({ title: shortText, notes: text, development: ideaDevelopment, triage: z.enum(['captured', 'exploring', 'ready']), starred: z.boolean(), tags: z.array(z.string().min(1).max(100)).max(20) });
export const ideaSource = z.strictObject({ id, sourceId: id, sourceRevisionId: id, title: shortText, kind: sourceKind, sourceText: text, reference, excerpt: text, selection: z.optional(ideaSelection), createdAt: timestamp });
export const idea = z.strictObject({ id, captureId: id, captureTitle: shortText, originalThought: z.string().min(1).max(48000).refine(value => value.trim().length > 0), version: revision, value: ideaValue, archived: z.boolean(), projectId: z.nullable(id), sources: z.array(ideaSource).max(100), createdAt: timestamp, updatedAt: timestamp });
export const ideaSourceHead = z.strictObject({ sourceId: id, revisionId: z.nullable(id) });
export const ideaRequest = z.strictObject({ id, retryOf: z.nullable(id), ideaId: id, ideaVersion: revision, sourceReferenceIds: z.array(id).max(100), sourceHeads: z.array(ideaSourceHead).max(100), includeHistory: z.boolean(), purpose: z.enum(['angles', 'chat']), prompt: z.string().min(1).max(48000), status: z.enum(['pending', 'running', 'completed', 'stopped', 'failed']), error: shortText, createdAt: timestamp });
export const ideaChange = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('discussion'), text }),
  z.strictObject({ kind: z.literal('angles'), angles: z.array(z.strictObject({ angle: text, benefit: shortText, support: text, gaps: text })).min(1).max(5) }),
  z.strictObject({ kind: z.literal('note'), text }),
  z.strictObject({ kind: z.literal('development'), value: ideaDevelopment })
]);
export const ideaProposal = z.strictObject({ id, ideaId: id, requestId: id, ideaVersion: revision, change: ideaChange, appliedChange: z.optional(ideaChange), explanation: text, status: z.enum(['open', 'applied', 'dismissed']), appliedVersion: z.nullable(revision), createdAt: timestamp });
export const ideaMessage = z.strictObject({ id, ideaId: id, requestId: id, role: z.enum(['user', 'assistant']), text, createdAt: timestamp });
const chatName = z.string().min(1).max(120).refine(value => value.trim() === value && value.length > 0);
export const chatFolder = z.strictObject({ id, projectId: id, name: chatName, channel: z.nullable(channel) });
export const chatThread = z.strictObject({ id, projectId: id, folderId: z.nullable(id), name: chatName, archived: z.boolean() });
export const chatWorkspace = z.strictObject({ folders: z.array(chatFolder).max(500), threads: z.array(chatThread).max(2000) });
export const createChatFolderInput = z.strictObject({ expectedRevision: revision, projectId: id, name: chatName, channel: z.nullable(channel) });
export const updateChatThreadInput = z.strictObject({ expectedRevision: revision, threadId: id, name: z.optional(chatName), folderId: z.optional(z.nullable(id)), archived: z.boolean().optional() }).refine(value => value.name !== undefined || value.folderId !== undefined || value.archived !== undefined);
export const createChatThreadInput = z.strictObject({ expectedRevision: revision, projectId: id, folderId: z.nullable(id), name: chatName });
const collectionName = z.string().min(1).max(100).refine(value => !!value.trim());
export const researchCollection = z.strictObject({ id, name: collectionName, sourceIds: z.array(id).max(500) });
export const webHighlight = z.strictObject({
  id, sourceId: id, sourceRevisionId: id, start: revision, end: revision, note: z.string().max(2000), createdAt: timestamp
});
// Legacy single outputs remain standalone. Batch membership references these same rows.
const repurposeRange = z.strictObject({ segment: revision, start: revision, end: revision })
  .refine(range => range.start < range.end);
export const repurposeOrigin = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('piece'), pieceId: id, revisionId: id, range: z.nullable(repurposeRange) }),
  z.strictObject({ kind: z.literal('publication'), publicationId: id, pieceId: id, revisionId: id, range: z.nullable(repurposeRange) }),
  z.strictObject({ kind: z.literal('source'), sourceId: id, revisionId: id, range: z.nullable(repurposeRange) }),
]);
export const repurposeValue = z.strictObject({
  name: z.string().max(500).refine(name => !!name.trim()), body,
  treatment: z.enum(['adapt', 'angle', 'explain', 'followUp']), direction: z.string().max(2000),
});
const duplicateIds = z.array(id).max(1001).refine(ids => ids.every((current, index) =>
  index === 0 || current > (ids[index - 1] ?? '')));
const setVersion = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const repurposeEvidence = z.array(z.strictObject({
  sourceId: id, revisionId: id, range: z.nullable(repurposeRange),
})).min(1).max(100);
export const repurposeAttempt = z.strictObject({
  writingRefs: z.optional(z.array(writingRef).min(1).max(6).refine(refs => new Set(refs.map(ref => ref.id)).size === refs.length)), writingRevoked: z.literal(true).optional(),
  batchOperationId: z.optional(id), batchDigest: z.optional(digest), batchVersion: z.optional(setVersion), ordinal: z.optional(revision),
  id, operationId: id, predecessorId: z.nullable(id), version: setVersion,
  startedAt: timestamp, finishedAt: z.nullable(timestamp),
  status: z.enum(['queued', 'running', 'stopped', 'failed', 'interrupted', 'stale', 'ready']),
  failure: z.enum(['unavailable', 'timeout', 'grounding', 'limit']).nullable(),
  suggestion: z.nullable(body), explanation: z.string().max(48000),
  support: z.array(z.strictObject({
    revisionId: id, start: z.number().int().nonnegative(), end: z.number().int().positive(),
  })).max(1000).optional(),
});
export type RepurposeAttempt = z.infer<typeof repurposeAttempt>;
export const startRepurposeGenerationInput = z.strictObject({
  writingSelection: z.optional(writingSelection),
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, operationId: id,
  origin: repurposeOrigin, value: repurposeValue, evidence: repurposeEvidence,
  includeBrief: z.boolean(), includeBrand: z.boolean(), confirmed: z.literal(true),
});
export const stopRepurposeGenerationInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, setId: id, expectedVersion: setVersion, expectedBatchVersion: z.optional(setVersion), attemptId: id,
});
export const retryRepurposeOutputInput = z.strictObject({
  writingSelection: z.optional(writingSelection),
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, setId: id, expectedVersion: setVersion, expectedBatchVersion: z.optional(setVersion),
  attemptId: id, operationId: id, confirmed: z.literal(true),
});
const mode = z.enum(['manual', 'assisted']);
const definition = z.strictObject({ mode, value: repurposeValue });
const rowChoice = z.strictObject({ id, version: setVersion, writingSelection: z.optional(writingSelection) });
export const createRepurposeBatchInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, operationId: id, origin: repurposeOrigin, evidence: z.union([repurposeEvidence, z.tuple([])]),
  includeBrief: z.boolean(), includeBrand: z.boolean(), outputs: z.array(definition).min(1).max(4),
});
export const changeRepurposeBatchInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, batchId: id, expectedBatchVersion: setVersion, action: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('add'), output: definition }),
    z.strictObject({ kind: z.literal('order'), ids: z.array(id).min(1).max(4) }),
  ]),
});
export const generateRepurposeBatchInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, batchId: id, expectedBatchVersion: setVersion, operationId: id, confirmed: z.literal(true), rows: z.array(rowChoice).min(1).max(4),
});
export const acceptRepurposeBatchInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, batchId: id, expectedBatchVersion: setVersion, operationId: id, rows: z.array(z.strictObject({ id, version: setVersion, acknowledgeWritingChange: z.boolean().optional(), duplicateIds: z.array(id).max(1004) })).min(1).max(4),
});
export const generateRepurposeBatchOutput = z.strictObject({
  revision, id, attempts: z.array(z.strictObject({ setId: id, attemptId: id })).min(1).max(4),
});
export const acceptRepurposeBatchOutput = z.strictObject({
  revision, id, mappings: z.array(z.strictObject({ setId: id, pieceId: id, revisionId: id })).min(1).max(4),
});
export const repurposeBatch = z.strictObject({
  id, projectId: id, operationId: id, creationDigest: digest, version: setVersion, rowIds: z.array(id).min(1).max(4),
  evidence: z.union([repurposeEvidence, z.tuple([])]), includeBrief: z.boolean(), brand: z.nullable(brand),
});
export type RepurposeBatch = z.infer<typeof repurposeBatch>;
export const repurposeSet = z.strictObject({
  batchId: z.optional(id), mode: z.optional(mode),
  assistance: z.optional(z.strictObject({
    evidence: repurposeEvidence, includeBrief: z.boolean(), brand: z.nullable(brand),
    candidateId: z.nullable(id), pendingId: z.nullable(id),
  })),
  attempts: z.array(repurposeAttempt).max(1000).optional(),
  id, projectId: id, operationId: id, creationDigest: digest, origin: repurposeOrigin, context,
  version: setVersion, createdAt: timestamp, updatedAt: timestamp, value: repurposeValue, dismissed: z.boolean(),
  receipt: z.strictObject({ batchOperationId: z.optional(id), batchDigest: z.optional(digest), batchVersion: z.optional(setVersion), ordinal: z.optional(revision), operationId: id, pieceId: id, revisionId: id, duplicateIds: z.array(id).max(1004), version: setVersion }).nullable(),
});
export const createRepurposeSetInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, operationId: id, origin: repurposeOrigin, value: repurposeValue,
});
export const saveRepurposeOutputInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, setId: id, expectedVersion: setVersion, expectedBatchVersion: z.optional(setVersion), action: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('edit'), value: repurposeValue }),
    z.strictObject({ kind: z.literal('dismiss') }),
    z.strictObject({ kind: z.literal('choose'), attemptId: id, useSuggestion: z.boolean() }),
  ]),
});
export const acceptRepurposeOutputsInput = z.strictObject({ acknowledgeWritingChange: z.boolean().optional(), expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, setId: id, expectedVersion: setVersion, operationId: id, duplicateIds });
export type RepurposeOrigin = z.infer<typeof repurposeOrigin>;
export type RepurposeValue = z.infer<typeof repurposeValue>;
export type RepurposeSet = z.infer<typeof repurposeSet>;

export const workspace = z.strictObject({ writingSettings: z.array(writingSetting).max(100).optional(), writingPreferences: z.array(writingPreference).max(300).optional(), repurposeBatches: z.array(repurposeBatch).max(250).optional(), repurposeSets: z.array(repurposeSet).max(1000).optional(), collections: z.array(researchCollection).max(100).optional(), highlights: z.array(webHighlight).max(1000).optional(), schemaVersion: z.literal(1), revision, brand, calendar: z.optional(calendar), chat: z.optional(chatWorkspace), projects: z.array(project).max(100), sources: z.array(source).max(500), sourceRevisions: z.array(sourceRevision).max(2000), briefs: z.array(briefRevision).max(2000), pieces: z.array(piece).max(1000), pieceRevisions: z.array(pieceRevision).max(4000), reviews: z.array(review).max(1000), approvals: z.array(approval).max(4000), publications: z.array(publication).max(2000), learnings: z.array(learning).max(2000), requests: z.array(request).max(1000), proposals: z.array(proposal).max(1000), messages: z.array(message).max(4000), deliveries: z.array(deliveryRecord).max(4000), ideas: z.array(idea).max(500).optional(), ideaRequests: z.array(ideaRequest).max(1000).optional(), ideaProposals: z.array(ideaProposal).max(1000).optional(), ideaMessages: z.array(ideaMessage).max(4000).optional() }).refine(value => [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items === undefined) || [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items !== undefined));
export type Idea = z.infer<typeof idea>;
export type IdeaValue = z.infer<typeof ideaValue>;
export type IdeaDevelopment = z.infer<typeof ideaDevelopment>;
export type IdeaSource = z.infer<typeof ideaSource>;
export type IdeaRequest = z.infer<typeof ideaRequest>;
export type IdeaChange = z.infer<typeof ideaChange>;
export type IdeaProposal = z.infer<typeof ideaProposal>;
export type Workspace = z.infer<typeof workspace>;
export type Body = z.infer<typeof body>;
export type BriefValue = z.infer<typeof briefValue>;
export type Context = z.infer<typeof context>;
export type Change = z.infer<typeof change>;
export type Request = z.infer<typeof request>;
export type Proposal = z.infer<typeof proposal>;
export type Review = z.infer<typeof review>;
export const readInput = z.null();
export const mutationOutput = z.strictObject({ revision, id: z.nullable(id) });
export const changed = z.strictObject({ revision, accountEpoch: revision });
export const createProjectInput = z.strictObject({ expectedRevision: revision, name: z.string().min(1).max(500), independentBrand: z.boolean().optional() });
export const saveProjectBrandInput = z.strictObject({ expectedRevision: revision, projectId: id, value: brand });
export const renameProjectInput = z.strictObject({ expectedRevision: revision, projectId: id, name: z.string().min(1).max(500) });
export const projectInput = z.strictObject({ expectedRevision: revision, projectId: id });
export const saveBrandInput = z.strictObject({ expectedRevision: revision, value: brand });
export const saveSourceInput = z.strictObject({ expectedRevision: revision, sourceId: z.nullable(id), title: z.string().min(1).max(500), kind: sourceKind, text: z.string().min(1).max(48000), reference, tags: z.array(shortText).max(20) });
export const restoreSourceInput = z.strictObject({ expectedRevision: revision, sourceId: id, revisionId: id });
export const linkSourceInput = z.strictObject({ expectedRevision: revision, projectId: id, sourceId: id, linked: z.boolean() });
export const saveBriefInput = z.strictObject({ expectedRevision: revision, projectId: id, value: briefValue });
export const createPieceInput = z.strictObject({ expectedRevision: revision, projectId: id, name: z.string().min(1).max(500), channel });
export const savePieceInput = z.strictObject({ expectedRevision: revision, pieceId: id, body });
export const restorePieceInput = z.strictObject({ expectedRevision: revision, pieceId: id, revisionId: id });
export const saveReviewInput = z.strictObject({ expectedRevision: revision, pieceId: id, checks: reviewChecks, questions: z.array(question).max(100), notes: text, supportingPassages: z.array(passageReview).max(300).optional() });
export const pieceInput = z.strictObject({ expectedRevision: revision, pieceId: id });
export const deliveryInput = z.strictObject({ projectId: z.nullable(id), pieceId: z.nullable(id) }).refine(value => (value.projectId === null) !== (value.pieceId === null));
export const deliveryOutput = z.strictObject({ pieces: z.array(z.strictObject({ pieceId: id, revisionId: id, name: shortText, body, text })).max(100), excluded: z.array(z.strictObject({ pieceId: id, name: shortText, reason: shortText })).max(100) });
export const recordDeliveryInput = z.strictObject({ expectedRevision: revision, pieceIds: z.array(id).min(1).max(100), revisionIds: z.array(id).min(1).max(100), method: z.enum(['copy', 'export']) });
export const recordPublicationInput = z.strictObject({ expectedRevision: revision, pieceId: id, revisionId: id, publishedAt: z.string().date(), reference, notes: text, plan: z.strictObject({ planId: id, expectedPlanVersionId: id }).nullable().optional() });
export const saveLearningInput = z.strictObject({ expectedRevision: revision, value: learning });
export const startAssistanceInput = z.strictObject({ writingSelection: z.optional(writingSelection), expectedAccountEpoch: z.optional(revision), expectedRevision: revision, projectId: id, threadId: z.optional(id), includeDrafts: z.boolean().optional(), expectedPieceRevisionId: z.optional(id), pieceId: z.nullable(id), sourceIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: z.string().min(1).max(48000), channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable() });
export const retryAssistanceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: z.optional(revision), requestId: id, withoutMemory: z.boolean().optional() });
export const requestInput = z.strictObject({ expectedRevision: revision, requestId: id });
export const applyProposalInput = z.strictObject({ expectedAccountEpoch: z.optional(revision), acknowledgeWritingChange: z.boolean().optional(), expectedRevision: revision, proposalId: id, editedChange: z.nullable(change) });
export const proposalInput = z.strictObject({ expectedRevision: revision, proposalId: id });
export const accountOutput = z.strictObject({ writingAccountEnabled: z.boolean().optional(), repurposeAccountEnabled: z.boolean().optional(), webAccountEnabled: z.boolean().optional(), epoch: revision, configured: z.boolean(), mode: z.enum(['device', 'signedOut', 'account']), email: z.string().max(320), aiAvailable: z.boolean(), secureStorage: z.boolean().optional(), remembered: z.boolean().optional(), sessionState: z.enum(['active', 'signedOut', 'restoring', 'offline', 'reauthRequired', 'forgetFailed', 'device']).optional() });
export const signInInput = z.strictObject({ email: z.string().email().max(320), password: z.string().min(8).max(256), rememberDevice: z.boolean().optional() });
export const emailInput = z.strictObject({ email: z.string().email().max(320) });
export const accountActionOutput = z.strictObject({ status: z.enum(['signedIn', 'signedOut', 'checkEmail']) });

export const deliveryReceipt = z.strictObject({ cancelled: z.boolean(), count: revision, excluded: z.array(z.strictObject({ pieceId: id, name: shortText, reason: shortText })).max(100) });
export const exportInput = z.strictObject({ exportId: id, projectId: z.nullable(id), pieceId: z.nullable(id) }).refine(value => (value.projectId === null) !== (value.pieceId === null));
export const exportStatusInput = z.strictObject({ exportId: id });
export const exportStatus = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('pending') }),
  z.strictObject({ status: z.literal('completed'), receipt: deliveryReceipt }),
  z.strictObject({ status: z.literal('failed'), code: z.enum(['FORBIDDEN', 'CONFLICT', 'INTERNAL', 'STORE_UNAVAILABLE', 'BUSY', 'LIMIT_EXCEEDED']), fileSaved: z.boolean() })
]);
export type ExportStatus = z.infer<typeof exportStatus>;

export const resumeCursor = z.strictObject({ projectId: id, section: z.enum(['Brief', 'Sources', 'Write', 'Review', 'Delivery']) });
export const getResumeOutput = z.strictObject({ accountEpoch: revision, cursor: z.nullable(resumeCursor) });
export const saveResumeInput = z.strictObject({ accountEpoch: revision, cursor: z.nullable(resumeCursor) });

export const captureIdeaInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, captureId: id, text: z.string().min(1).max(48000).refine(value => value.trim().length > 0), title: shortText });
export const saveIdeaInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, value: ideaValue });
export const setIdeaArchivedInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, archived: z.boolean() });
export const saveResearchCollectionInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, collectionId: z.nullable(id), name: collectionName, sourceIds: z.array(id).max(500)
});
export const removeResearchCollectionInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, collectionId: id });
export const saveWebHighlightInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, highlightId: z.nullable(id), sourceId: id,
  sourceRevisionId: id, start: revision, end: revision, note: z.string().max(2000)
});
export const removeWebHighlightInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, highlightId: id });
export const captureIdeaWithSourceInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, captureId: id, text: z.string().min(1).max(48000).refine(value => !!value.trim()),
  title: shortText, sourceId: id, sourceRevisionId: id, excerpt: text, selection: z.optional(ideaSelection), expectedHeadId: id
});
export const researchItem = z.strictObject({ sourceId: id, sourceRevisionId: id, expectedHeadId: id, selection: z.nullable(ideaSelection) });
export const addResearchToProjectInput = z.strictObject({
  expectedRevision: revision, expectedAccountEpoch: revision, projectId: id, items: z.array(researchItem).min(1).max(100)
});
export const researchProjectOutput = z.strictObject({ revision, id, sourceIds: z.array(id).min(1).max(100) });
export const linkIdeaSourceInput = z.strictObject({ expectedHeadId: z.optional(id), expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, sourceId: id, sourceRevisionId: id, excerpt: text, selection: z.optional(ideaSelection) });
export const removeIdeaSourceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, referenceId: id });
export const ideaConversionField = z.enum(['audience', 'angle', 'benefit', 'takeaway', 'preferredFormat']);
export const convertIdeaInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, name: z.string().min(1).max(500).refine(value => value.trim().length > 0), sourceSelections: z.array(z.strictObject({ referenceId: id, observedHeadRevisionId: z.nullable(id) })).max(100), fields: z.array(ideaConversionField).max(5) });
export const startIdeaAssistanceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, sourceReferenceIds: z.array(id).max(100), includeHistory: z.boolean(), purpose: z.enum(['angles', 'chat']), prompt: z.string().min(1).max(48000).refine(value => value.trim().length > 0) });
export const ideaRequestInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, requestId: id });
export const applyIdeaProposalInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, proposalId: id, editedChange: z.nullable(ideaChange) });
export const ideaProposalInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, proposalId: id });
export const beginImportInput = z.strictObject({ expectedRevision: revision, importId: id, projectId: z.nullable(id), title: z.string().min(1).max(500), filename: z.string().min(1).max(255), format: importFormat, byteLength: z.number().int().positive().max(1048576) });
export const uploadImportChunkInput = z.strictObject({ expectedRevision: revision, importId: id, offset: revision, base64: z.string().min(4).max(65536).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) });
export const importInput = z.strictObject({ expectedRevision: revision, importId: id });
export const adoptImportInput = z.strictObject({ expectedRevision: revision, importId: id, candidateRevisionId: id, expectedSourceRevisionId: id });
export const correctPassageInput = z.strictObject({ expectedRevision: revision, sourceId: id, passageId: id, text: z.string().min(1).max(48000), speaker: z.string().max(100), uncertain: z.boolean() });
export const originalChunkInput = z.strictObject({ sourceId: id, offset: revision });
export const saveOriginalInput = z.strictObject({ sourceId: id, exportId: id });
export const originalChunkOutput = z.strictObject({ base64: z.string().max(65536), totalBytes: z.number().int().positive().max(1048576), filename: z.string().max(255), format: importFormat, sha256: z.string().length(64) });
export const audioChunkOutput = z.strictObject({ base64: z.string().max(65536), totalBytes: z.number().int().positive().max(1048576), mime: z.enum(['audio/mp4', 'audio/mpeg', 'audio/wav']), sha256: z.string().length(64) });
export type ImportFormat = z.infer<typeof importFormat>;
export type ImportedRevision = z.infer<typeof importedRevision>;
export type SourceImport = z.infer<typeof sourceImport>;
export type Passage = z.infer<typeof passage>;
export type PassageReview = z.infer<typeof passageReview>;

export const savePlanInput = z.strictObject({ expectedRevision: revision, pieceId: id, expectedPlanVersionId: z.nullable(id), details: planDetails });
export const removePlanInput = z.strictObject({ expectedRevision: revision, pieceId: id, expectedPlanVersionId: id });
export const saveCalendarPreferencesInput = z.strictObject({ expectedRevision: revision, displayTimeZone: calendarTimeZone });
export const askCalendarInput = z.strictObject({ expectedRevision: revision, scope: calendarScope, pieceIds: z.array(id).max(100), prompt: z.string().min(1).max(4000) });
export const applyCalendarProposalInput = z.strictObject({ expectedRevision: revision, conversationId: id, edits: z.array(calendarEdit).min(1).max(100).nullable() });
export const dismissCalendarProposalInput = z.strictObject({ expectedRevision: revision, conversationId: id });

function splitPair(text: string, offset: number): boolean {
  const before = text.charCodeAt(offset - 1), after = text.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

// Resolve by immutable identity even when the parent has since changed or been unlinked.
export function repurposeOriginal(w: Workspace, origin: RepurposeOrigin): Body | null {
  let original: Body;
  if (origin.kind === 'source') {
    const source = w.sourceRevisions.find(r => r.id === origin.revisionId && r.sourceId === origin.sourceId);
    if (!source) return null;
    original = { channel: 'linkedin', segments: [source.text] };
  } else {
    const saved = w.pieceRevisions.find(r => r.id === origin.revisionId && r.pieceId === origin.pieceId);
    if (!saved) return null;
    original = saved.body;
    if (origin.kind === 'publication') {
      const published = w.publications.find(p => p.id === origin.publicationId && p.pieceId === origin.pieceId && p.revisionId === saved.id);
      if (!published || published.body.channel !== original.channel ||
          JSON.stringify(published.body.segments) !== JSON.stringify(original.segments)) return null;
    }
  }
  if (!origin.range) return original.segments.some(text => text.trim()) ? original : null;
  const { segment, start, end } = origin.range;
  const text = original.segments[segment];
  if (!text || start < 0 || start >= end || end > text.length || splitPair(text, start) || splitPair(text, end)) return null;
  const excerpt = text.slice(start, end);
  return excerpt.trim() ? { channel: original.channel, segments: [excerpt] } : null;
}

export function repurposeBodyKey(value: Body): string {
  return JSON.stringify([value.channel, value.segments.map(text => text.replace(/\r\n?/g, '\n').trim())]);
}

export function repurposeDuplicates(w: Workspace, set: RepurposeSet, selected: RepurposeSet[] = [], history?: {
  before: number; keys: ReadonlyMap<string, string>;
}): string[] {
  const key = repurposeBodyKey(set.value.body);
  const heads = new Map(w.pieces.filter(p => p.projectId === set.projectId).map(p => [p.id, p.revisionId]));
  const matches: string[] = [];
  if (history) {
    // Reconstruct project heads just before the child's first revision. Later
    // edits or restores must not alter which duplicates were confirmed.
    const seen = new Set<string>();
    for (let i = history.before - 1; i >= 0; i--) {
      const prior = w.pieceRevisions[i];
      if (!prior || !heads.has(prior.pieceId) || seen.has(prior.pieceId)) continue;
      seen.add(prior.pieceId);
      if (history.keys.get(prior.id) === key) matches.push(prior.id);
    }
  } else {
    for (const r of w.pieceRevisions) {
      if (heads.get(r.pieceId) === r.id && repurposeBodyKey(r.body) === key) matches.push(r.id);
    }
  }
  // Earlier receipts never recorded source matches. Preserve their original
  // acknowledgement list during history validation only, never on a new save.
  if (!history || set.origin.kind !== 'source' || set.receipt?.duplicateIds.includes(set.origin.revisionId)) {
    const original = repurposeOriginal(w, set.origin);
    // A source has no channel. Compare its exact selection as a single segment
    // in the destination channel, retaining segment boundaries for threads.
    if (original) {
      const channel = set.origin.kind === 'source' ? set.value.body.channel : original.channel;
      if (repurposeBodyKey({ channel, segments: original.segments }) === key) matches.push(set.origin.revisionId);
    }
  }
  for (const sibling of selected) {
    if (sibling.id !== set.id && repurposeBodyKey(sibling.value.body) === key) matches.push(sibling.id);
  }
  return [...new Set(matches)].sort();
}

export function repurposeStale(w: Workspace, set: RepurposeSet): string {
  const project = w.projects.find(p => p.id === set.projectId);
  if (!project || project.archived) return 'This project is unavailable or archived.';
  const origin = set.origin;
  if (origin.kind === 'piece' && !w.pieces.some(p => p.projectId === project.id && p.id === origin.pieceId && p.revisionId === origin.revisionId))
    return 'The original draft changed.';
  if (origin.kind === 'source' && (!project.sourceIds.includes(origin.sourceId) ||
      !w.sources.some(s => s.id === origin.sourceId && s.revisionId === origin.revisionId)))
    return 'The original source changed or was unlinked.';
  if (project.briefRevisionId !== set.context.briefRevisionId) return 'The project brief changed.';
  const includedBrand = set.assistance?.brand ?? w.repurposeBatches?.find(batch => batch.id === set.batchId)?.brand;
  if (includedBrand && JSON.stringify(includedBrand) !== JSON.stringify(project.brand ?? w.brand))
    return 'The included brand changed.';
  const prior = set.context.sourceRevisionIds;
  if (project.sourceIds.length !== prior.length) return 'The project source list changed.';
  for (const [index, sourceId] of project.sourceIds.entries()) {
    const current = w.sources.find(s => s.id === sourceId)?.revisionId;
    if (!current || prior[index] !== current) {
      const title = w.sourceRevisions.find(r => r.id === current)?.title;
      return title ? 'Project source changed: ' + title : 'The project sources changed.';
    }
  }
  return '';
}
