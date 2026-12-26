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
export const sourceRevision = z.strictObject({ id, sourceId: id, title: shortText, kind: sourceKind, text, reference, tags: z.array(shortText).max(20), createdAt: timestamp, imported: z.optional(importedRevision), provenance: z.strictObject({ ideaId: id, referenceId: id, sourceId: id, sourceRevisionId: id, excerpt: text, selection: z.optional(ideaSelection) }).optional() });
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
export const message = z.strictObject({ id, projectId: id, requestId: id, role: z.enum(['user', 'assistant']), text, createdAt: timestamp });
export const target = z.strictObject({ projectId: id, pieceId: z.nullable(id), revisionId: z.nullable(id) });
export const request = z.strictObject({ id, retryOf: z.nullable(id), threadId: z.optional(id), draftRevisionIds: z.array(id).max(100).optional(), target, context, sourceRevisionIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: text, channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable(), status: z.enum(['pending', 'running', 'completed', 'stopped', 'failed']), error: shortText, createdAt: timestamp });
export const change = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('brief'), value: briefValue }),
  z.strictObject({ kind: z.literal('createPiece'), name: shortText, body }),
  z.strictObject({ kind: z.literal('replaceText'), segment: revision, start: revision, end: revision, before: text, after: text }),
  z.strictObject({ kind: z.literal('piece'), body }),
  z.strictObject({ kind: z.literal('discussion'), text }),
  z.strictObject({ kind: z.literal('angles'), angles: z.array(z.strictObject({ angle: text, benefit: text, support: text, gaps: text })).min(1).max(5) })
]);
export const proposal = z.strictObject({ id, requestId: id, target, context, change, appliedChange: z.optional(change), explanation: text, appliedId: z.nullable(id), status: z.enum(['open', 'applied', 'dismissed']), createdAt: timestamp });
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
export const workspace = z.strictObject({ schemaVersion: z.literal(1), revision, brand, calendar: z.optional(calendar), chat: z.optional(chatWorkspace), projects: z.array(project).max(100), sources: z.array(source).max(500), sourceRevisions: z.array(sourceRevision).max(2000), briefs: z.array(briefRevision).max(2000), pieces: z.array(piece).max(1000), pieceRevisions: z.array(pieceRevision).max(4000), reviews: z.array(review).max(1000), approvals: z.array(approval).max(4000), publications: z.array(publication).max(2000), learnings: z.array(learning).max(2000), requests: z.array(request).max(1000), proposals: z.array(proposal).max(1000), messages: z.array(message).max(4000), deliveries: z.array(deliveryRecord).max(4000), ideas: z.array(idea).max(500).optional(), ideaRequests: z.array(ideaRequest).max(1000).optional(), ideaProposals: z.array(ideaProposal).max(1000).optional(), ideaMessages: z.array(ideaMessage).max(4000).optional() }).refine(value => [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items === undefined) || [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items !== undefined));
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
export const deliveryOutput = z.strictObject({ revision, accountEpoch: revision, pieces: z.array(z.strictObject({ pieceId: id, revisionId: id, name: shortText, body, text })).max(100), excluded: z.array(z.strictObject({ pieceId: id, name: shortText, reason: shortText })).max(100) });
export const recordDeliveryInput = z.strictObject({ expectedRevision: revision, pieceIds: z.array(id).min(1).max(100), revisionIds: z.array(id).min(1).max(100), method: z.enum(['copy', 'export']) });
export const recordPublicationInput = z.strictObject({ expectedRevision: revision, pieceId: id, revisionId: id, publishedAt: z.string().date(), reference, notes: text, plan: z.strictObject({ planId: id, expectedPlanVersionId: id }).nullable().optional() });
export const saveLearningInput = z.strictObject({ expectedRevision: revision, value: learning });
export const startAssistanceInput = z.strictObject({ expectedRevision: revision, projectId: id, threadId: z.optional(id), includeDrafts: z.boolean().optional(), expectedPieceRevisionId: z.optional(id), pieceId: z.nullable(id), sourceIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: z.string().min(1).max(48000), channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable() });
export const requestInput = z.strictObject({ expectedRevision: revision, requestId: id });
export const applyProposalInput = z.strictObject({ expectedRevision: revision, proposalId: id, editedChange: z.nullable(change) });
export const proposalInput = z.strictObject({ expectedRevision: revision, proposalId: id });
export const accountOutput = z.strictObject({ epoch: revision, configured: z.boolean(), mode: z.enum(['device', 'signedOut', 'account']), email: z.string().max(320), aiAvailable: z.boolean(), secureStorage: z.boolean().optional(), remembered: z.boolean().optional(), sessionState: z.enum(['active', 'signedOut', 'restoring', 'offline', 'reauthRequired', 'forgetFailed', 'device']).optional() });
export const signInInput = z.strictObject({ email: z.string().email().max(320), password: z.string().min(8).max(256), rememberDevice: z.boolean().optional() });
export const emailInput = z.strictObject({ email: z.string().email().max(320) });
export const accountActionOutput = z.strictObject({ status: z.enum(['signedIn', 'signedOut', 'checkEmail']) });

const exclusions = z.array(z.strictObject({ pieceId: id, name: shortText, reason: shortText })).max(100);
export const deliveryReceipt = z.strictObject({ cancelled: z.boolean(), count: revision, excluded: exclusions });
const expectation = z.optional(z.strictObject({ projectId: id, expectedRevision: revision, expectedAccountEpoch: revision }));
function validDeliveryAction(value: { projectId: string | null; pieceId: string | null; expectation?: z.infer<typeof expectation> }) {
  return (value.projectId === null) !== (value.pieceId === null) &&
    (!value.expectation || value.expectation.projectId === value.projectId);
}
export const copyInput = z.strictObject({ projectId: z.nullable(id), pieceId: z.nullable(id), expectation }).refine(validDeliveryAction);
export type CopyInput = z.infer<typeof copyInput>;
export const exportInput = z.strictObject({ exportId: id, projectId: z.nullable(id), pieceId: z.nullable(id), expectation }).refine(validDeliveryAction);
const positiveCount = z.number().int().min(1).max(100);
export const copyReceipt = z.discriminatedUnion('outcome', [
  z.strictObject({ outcome: z.literal('empty'), cancelled: z.literal(false), count: z.literal(0), excluded: exclusions }),
  z.strictObject({ outcome: z.literal('cancelled'), cancelled: z.literal(true), count: z.literal(0), excluded: exclusions }),
  z.strictObject({ outcome: z.literal('copied'), cancelled: z.literal(false), count: positiveCount, excluded: exclusions }),
  z.strictObject({ outcome: z.literal('historyUnconfirmed'), cancelled: z.literal(false), count: positiveCount, excluded: exclusions })
]);
export type CopyReceipt = z.infer<typeof copyReceipt>;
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
export const linkIdeaSourceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, sourceId: id, sourceRevisionId: id, excerpt: text, selection: z.optional(ideaSelection) });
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
