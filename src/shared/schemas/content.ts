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
export const project = z.strictObject({ id, name: shortText, archived: z.boolean(), sourceIds: z.array(id).max(100), briefRevisionId: id, createdAt: timestamp, updatedAt: timestamp, preferredFormat: z.optional(channel) });
export const source = z.strictObject({ id, revisionId: id });
export const sourceRevision = z.strictObject({ id, sourceId: id, title: shortText, kind: sourceKind, text, reference, tags: z.array(shortText).max(20), createdAt: timestamp, provenance: z.strictObject({ ideaId: id, referenceId: id, sourceId: id, sourceRevisionId: id, excerpt: text }).optional() });
export const briefRevision = z.strictObject({ id, projectId: id, value: briefValue, sourceRevisionIds: z.array(id).max(100), createdAt: timestamp });
export const piece = z.strictObject({ id, projectId: id, name: shortText, revisionId: id });
export const pieceRevision = z.strictObject({ id, pieceId: id, body, context, createdAt: timestamp });
export const reviewChecks = z.strictObject({ accuracy: z.boolean(), support: z.boolean(), clarity: z.boolean(), voice: z.boolean(), takeaway: z.boolean(), action: z.boolean(), format: z.boolean() });
export const question = z.strictObject({ id, text: shortText, blocking: z.boolean(), resolved: z.boolean() });
export const review = z.strictObject({ id, pieceId: id, revisionId: id, context, checks: reviewChecks, questions: z.array(question).max(100), notes: text });
export const approval = z.strictObject({ id, pieceId: id, revisionId: id, context, reviewId: id, approvedBy: shortText, createdAt: timestamp });
export const publication = z.strictObject({ id, pieceId: id, revisionId: id, body, publishedAt: z.string().date(), reference, notes: text, recordedAt: timestamp });
export const learning = z.strictObject({ publicationId: id, audienceQuestions: text, observations: text, results: text, interpretation: text, lesson: text, nextExperiment: text });
export const message = z.strictObject({ id, projectId: id, requestId: id, role: z.enum(['user', 'assistant']), text, createdAt: timestamp });
export const target = z.strictObject({ projectId: id, pieceId: z.nullable(id), revisionId: z.nullable(id) });
export const request = z.strictObject({ id, retryOf: z.nullable(id), target, context, sourceRevisionIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: text, channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable(), status: z.enum(['pending', 'running', 'completed', 'stopped', 'failed']), error: shortText, createdAt: timestamp });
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
export const ideaSource = z.strictObject({ id, sourceId: id, sourceRevisionId: id, title: shortText, kind: sourceKind, sourceText: text, reference, excerpt: text, createdAt: timestamp });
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
export const workspace = z.strictObject({ schemaVersion: z.literal(1), revision, brand, calendar: z.optional(calendar), projects: z.array(project).max(100), sources: z.array(source).max(500), sourceRevisions: z.array(sourceRevision).max(2000), briefs: z.array(briefRevision).max(2000), pieces: z.array(piece).max(1000), pieceRevisions: z.array(pieceRevision).max(4000), reviews: z.array(review).max(1000), approvals: z.array(approval).max(4000), publications: z.array(publication).max(2000), learnings: z.array(learning).max(2000), requests: z.array(request).max(1000), proposals: z.array(proposal).max(1000), messages: z.array(message).max(4000), deliveries: z.array(deliveryRecord).max(4000), ideas: z.array(idea).max(500).optional(), ideaRequests: z.array(ideaRequest).max(1000).optional(), ideaProposals: z.array(ideaProposal).max(1000).optional(), ideaMessages: z.array(ideaMessage).max(4000).optional() }).refine(value => [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items === undefined) || [value.ideas, value.ideaRequests, value.ideaProposals, value.ideaMessages].every(items => items !== undefined));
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
export const createProjectInput = z.strictObject({ expectedRevision: revision, name: z.string().min(1).max(500) });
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
export const saveReviewInput = z.strictObject({ expectedRevision: revision, pieceId: id, checks: reviewChecks, questions: z.array(question).max(100), notes: text });
export const pieceInput = z.strictObject({ expectedRevision: revision, pieceId: id });
export const deliveryInput = z.strictObject({ projectId: z.nullable(id), pieceId: z.nullable(id) }).refine(value => (value.projectId === null) !== (value.pieceId === null));
export const deliveryOutput = z.strictObject({ pieces: z.array(z.strictObject({ pieceId: id, revisionId: id, name: shortText, body, text })).max(100), excluded: z.array(z.strictObject({ pieceId: id, name: shortText, reason: shortText })).max(100) });
export const recordDeliveryInput = z.strictObject({ expectedRevision: revision, pieceIds: z.array(id).min(1).max(100), revisionIds: z.array(id).min(1).max(100), method: z.enum(['copy', 'export']) });
export const recordPublicationInput = z.strictObject({ expectedRevision: revision, pieceId: id, revisionId: id, publishedAt: z.string().date(), reference, notes: text, plan: z.strictObject({ planId: id, expectedPlanVersionId: id }).nullable().optional() });
export const saveLearningInput = z.strictObject({ expectedRevision: revision, value: learning });
export const startAssistanceInput = z.strictObject({ expectedRevision: revision, projectId: id, pieceId: z.nullable(id), sourceIds: z.array(id).max(100), includeBrief: z.boolean(), includeBrand: z.boolean(), includeHistory: z.boolean().optional(), includeReview: z.boolean().optional(), purpose: z.enum(['angles', 'draft', 'revise', 'chat']), prompt: z.string().min(1).max(48000), channel, selection: z.strictObject({ segment: revision, start: revision, end: revision, text }).nullable() });
export const requestInput = z.strictObject({ expectedRevision: revision, requestId: id });
export const applyProposalInput = z.strictObject({ expectedRevision: revision, proposalId: id, editedChange: z.nullable(change) });
export const proposalInput = z.strictObject({ expectedRevision: revision, proposalId: id });
export const accountOutput = z.strictObject({ epoch: revision, configured: z.boolean(), mode: z.enum(['device', 'signedOut', 'account']), email: z.string().max(320), aiAvailable: z.boolean(), secureStorage: z.boolean().optional(), remembered: z.boolean().optional(), sessionState: z.enum(['active', 'signedOut', 'restoring', 'offline', 'reauthRequired', 'forgetFailed', 'device']).optional() });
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
export const linkIdeaSourceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, sourceId: id, sourceRevisionId: id, excerpt: text });
export const removeIdeaSourceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, referenceId: id });
export const ideaConversionField = z.enum(['audience', 'angle', 'benefit', 'takeaway', 'preferredFormat']);
export const convertIdeaInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, name: z.string().min(1).max(500).refine(value => value.trim().length > 0), sourceSelections: z.array(z.strictObject({ referenceId: id, observedHeadRevisionId: z.nullable(id) })).max(100), fields: z.array(ideaConversionField).max(5) });
export const startIdeaAssistanceInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, ideaId: id, expectedIdeaVersion: revision, sourceReferenceIds: z.array(id).max(100), includeHistory: z.boolean(), purpose: z.enum(['angles', 'chat']), prompt: z.string().min(1).max(48000).refine(value => value.trim().length > 0) });
export const ideaRequestInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, requestId: id });
export const applyIdeaProposalInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, proposalId: id, editedChange: z.nullable(ideaChange) });
export const ideaProposalInput = z.strictObject({ expectedRevision: revision, expectedAccountEpoch: revision, proposalId: id });
export const savePlanInput = z.strictObject({ expectedRevision: revision, pieceId: id, expectedPlanVersionId: z.nullable(id), details: planDetails });
export const removePlanInput = z.strictObject({ expectedRevision: revision, pieceId: id, expectedPlanVersionId: id });
export const saveCalendarPreferencesInput = z.strictObject({ expectedRevision: revision, displayTimeZone: calendarTimeZone });
export const askCalendarInput = z.strictObject({ expectedRevision: revision, scope: calendarScope, pieceIds: z.array(id).max(100), prompt: z.string().min(1).max(4000) });
export const applyCalendarProposalInput = z.strictObject({ expectedRevision: revision, conversationId: id, edits: z.array(calendarEdit).min(1).max(100).nullable() });
export const dismissCalendarProposalInput = z.strictObject({ expectedRevision: revision, conversationId: id });
