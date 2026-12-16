import type {
  PatternFinding,
  PatternOption,
  PatternSelection,
  Workspace,
} from '../../../shared/schemas/content';
import { approved } from './editorial';
import { categories, validExample } from './writing-memory';

type Channel = 'linkedin' | 'x';
type Category = PatternFinding['category'];
type Side = 'before' | 'after';
type Proposal = Workspace['proposals'][number];
type Exclusion = PatternSelection['examples'][number]['exclusions'][number];

export type Passage = { side: Side; segment: number; start: number; text: string };

// A resolved example keeps its eligible identity together with the retained
// runs of each side. Runs are contiguous slices of one immutable segment, so a
// comparison never joins text across an exclusion.
export type ResolvedExample = { option: PatternOption; passages: Passage[] };

export const maxExamples = 10;
export const maxFindings = 5;
const maxOptions = 2000;
const categoryOrder = categories;

/* ---------------------------------------------------------------- eligibility */

function pairFor(
  w: Workspace,
  proposal: Proposal,
  revision: Workspace['pieceRevisions'][number],
): { before: string[] | null; after: string[] } | undefined {
  const proposed = proposal.change;
  const accepted = proposal.appliedChange;
  const request = w.requests.find(item => item.id === proposal.requestId);
  if (!accepted || !request || request.channel !== revision.body.channel) return undefined;
  if (proposed.kind === 'replaceText' && accepted.kind === 'replaceText') {
    if (proposed.segment !== accepted.segment || proposed.start !== accepted.start ||
        proposed.end !== accepted.end || proposed.before !== accepted.before) return undefined;
    return { before: [proposed.after], after: [accepted.after] };
  }
  if (proposed.kind !== 'piece' && proposed.kind !== 'createPiece') return undefined;
  if (proposed.body.channel !== revision.body.channel) return undefined;
  if (proposed.kind === 'piece' && !w.pieceRevisions.some(item =>
      item.id === proposal.target.revisionId && item.pieceId === revision.pieceId &&
      item.body.channel === revision.body.channel)) return undefined;
  return { before: [...proposed.body.segments], after: [...revision.body.segments] };
}

// A piece is either currently approved or has a verified applied proposal. One
// option per current approval; edits contribute their exact accepted wording.
export function listWritingExamples(
  w: Workspace,
  projectId: string,
  channel: Channel,
): PatternOption[] {
  const project = w.projects.find((item) => item.id === projectId);
  if (!project || project.archived) throw new Error('INVALID_INPUT');
  const options: PatternOption[] = [];
  for (const piece of w.pieces) {
    if (piece.projectId !== projectId) continue;
    const revision = w.pieceRevisions.find(
      (item) => item.id === piece.revisionId && item.pieceId === piece.id,
    );
    if (!revision || revision.body.channel !== channel || !approved(w, piece.id)) continue;
    const review = [...w.reviews].reverse().find(item => item.pieceId === piece.id);
    const approval = [...w.approvals]
      .reverse()
      .find((item) => item.pieceId === piece.id && item.revisionId === revision.id && item.reviewId === review?.id);
    if (!approval) continue;
    options.push({
      pieceId: piece.id,
      revisionId: revision.id,
      proposalId: null,
      approvalId: approval.id,
      name: piece.name,
      createdAt: revision.createdAt,
      before: null,
      after: [...revision.body.segments],
    });
  }
  for (const proposal of w.proposals) {
    if (proposal.status !== 'applied' || proposal.target.projectId !== projectId) continue;
    if (!proposal.appliedId || !proposal.resultingRevisionId) continue;
    const piece = w.pieces.find(
      (item) => item.id === proposal.appliedId && item.projectId === projectId,
    );
    if (!piece || piece.revisionId !== proposal.resultingRevisionId) continue;
    const revision = w.pieceRevisions.find(
      (item) => item.id === proposal.resultingRevisionId && item.pieceId === piece.id,
    );
    if (!revision || revision.body.channel !== channel) continue;
    if (
      !validExample(w, projectId, {
        pieceId: piece.id,
        revisionId: revision.id,
        proposalId: proposal.id,
      })
    ) continue;
    const pair = pairFor(w, proposal, revision);
    if (!pair) continue;
    options.push({
      pieceId: piece.id,
      revisionId: revision.id,
      proposalId: proposal.id,
      approvalId: null,
      name: piece.name,
      createdAt: revision.createdAt,
      before: pair.before,
      after: pair.after,
    });
  }
  const seen = new Set<string>();
  const unique = options.filter((option) => {
    const key = `${option.pieceId}|${option.revisionId}|${option.proposalId}|${option.approvalId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  unique.sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) ||
      left.name.localeCompare(right.name) ||
      left.pieceId.localeCompare(right.pieceId) ||
      left.revisionId.localeCompare(right.revisionId) ||
      (left.proposalId ?? left.approvalId ?? '').localeCompare(
        right.proposalId ?? right.approvalId ?? '',
      ),
  );
  return unique.length > maxOptions ? unique.slice(0, maxOptions) : unique;
}

/* ------------------------------------------------------------------ resolution */

function pushRun(
  out: Passage[],
  side: Side,
  segment: number,
  text: string,
  start: number,
  end: number,
): void {
  if (end <= start) return;
  const run = text.slice(start, end);
  if (!/\S/u.test(run)) return;
  out.push({ side, segment, start, text: run });
}

function passagesOf(option: PatternOption, exclusions: Exclusion[]): Passage[] {
  const sides = { before: option.before, after: option.after };
  const cuts = new Map<string, { start: number; end: number }[]>();
  for (const exclusion of exclusions) {
    const text = sides[exclusion.side]?.[exclusion.segment];
    if (text === undefined) throw new Error('INVALID_INPUT');
    if (!(exclusion.start < exclusion.end) || exclusion.end > text.length) {
      throw new Error('INVALID_INPUT');
    }
    if (/\p{Cs}/u.test(text.slice(exclusion.start, exclusion.end))) throw new Error('INVALID_INPUT');
    const key = `${exclusion.side}|${exclusion.segment}`;
    const list = cuts.get(key) ?? [];
    list.push({ start: exclusion.start, end: exclusion.end });
    cuts.set(key, list);
  }
  const passages: Passage[] = [];
  for (const side of ['before', 'after'] as const) {
    for (const [segment, text] of (sides[side] ?? []).entries()) {
      const ranges = (cuts.get(`${side}|${segment}`) ?? []).sort((a,b) => a.start - b.start);
      if (ranges.some((range, i) => range.start < (ranges[i-1]?.end ?? 0))) throw new Error('INVALID_INPUT');
      // Mask before clipping so excluding a quote mark cannot expose its contents.
      // The blockquote alternative uses multiline anchors. Only the end of the
      // entire segment (no next character) may terminate an unclosed quotation.
      for (const match of text.matchAll(/(?:\b[a-z]{1,32}:\/\/|www\.)\S+|[^\s@]{1,100}@[^\s@]+|\b[\w-]{1,63}(?:\.[\w-]{1,63}){0,12}\.[a-z]{2,}(?:[/?#]\S*)?|^[ \t]*>.*$|["“«][^"”»]*(?:["”»]|(?![\s\S]))|(?<![\p{L}\p{N}])['‘][\s\S]*?(?:['’](?![\p{L}\p{N}])|(?![\s\S]))/gimu)) {
        ranges.push({ start: match.index, end: match.index + match[0].length });
      }
      let cursor = 0;
      for (const range of ranges.sort((a,b) => a.start - b.start)) {
        pushRun(passages, side, segment, text, cursor, range.start);
        cursor = Math.max(cursor, range.end);
      }
      pushRun(passages, side, segment, text, cursor, text.length);
    }
  }
  return passages;
}

// Main resolves the creator's reviewed identities against the current aggregate.
// A selection that no longer matches an eligible example is stale, and an
// out-of-range exclusion is a malformed request.
export function resolvePatterns(w: Workspace, input: PatternSelection): ResolvedExample[] {
  const project = w.projects.find((item) => item.id === input.projectId);
  if (!project || project.archived) throw new Error('INVALID_INPUT');
  if (input.examples.length < 2 || input.examples.length > maxExamples) {
    throw new Error('INVALID_INPUT');
  }
  if (input.confirmed !== true) throw new Error('INVALID_INPUT');
  const pieces = new Set<string>();
  for (const example of input.examples) {
    if ((example.proposalId === null) === (example.approvalId === null)) {
      throw new Error('INVALID_INPUT');
    }
    if (pieces.has(example.pieceId)) throw new Error('INVALID_INPUT');
    pieces.add(example.pieceId);
  }
  const eligible = listWritingExamples(w, input.projectId, input.channel);
  return input.examples.map((example) => {
    const option = eligible.find(
      (item) =>
        item.pieceId === example.pieceId &&
        item.revisionId === example.revisionId &&
        item.proposalId === example.proposalId &&
        item.approvalId === example.approvalId,
    );
    if (!option) throw new Error('CONFLICT');
    const passages = passagesOf(option, example.exclusions);
    if (!passages.some(item => item.side === 'after')) throw new Error('INVALID_INPUT');
    return { option, passages };
  });
}

/* ----------------------------------------------------------- text comparison */

const normalize = (value: string) => value.replace(/\s+/gu, ' ').trim();
const hashtagLine = /\n[ \t]*#[\p{L}_]+(?:\s+#[\p{L}_]+)*\s*$/u;
// Keep inference deliberately narrow. Repeating a name, correction or claim
// does not turn it into a stylistic substitution.
const discourse = /^(?:here['’]s (?:the thing|why|what matters|the deal)|let['’]s (?:dive in|begin|get started)|in (?:conclusion|summary|other words|short)|at the end of the day|to (?:sum up|wrap up|be clear|put it simply)|the bottom line|quick (?:thought|reminder|note)|what do you think|let me know(?: what you think)?|thanks? (?:you )?for reading|stay tuned|hope this helps|that['’]s (?:it|all)|follow (?:me )?for more|as (?:you know|always)|fun fact|unpopular opinion|did you know|picture this|real talk|hot take)[.!?,:…]*$/iu;
const substitutions = [
  ['utilize','use'], ['utilise','use'], ['in order to','to'], ['due to the fact that','because'],
  ['at this point in time','now'], ['a large number of','many'], ['for example','for instance'],
  ['in addition','also'], ['however','but'], ['leverage','use'], ['get started','start'],
  ['game changer','useful change'], ['dive deep','look closely'], ['deep dive','closer look'],
  ['colour','color'], ['organise','organize'], ['prioritise','prioritize'],
];

type Evidence = { pieceId: string; before: string | null; after: string };

type Candidate = {
  category: Category;
  instruction: string;
  kind: 'head' | 'tail' | 'question' | 'paragraphs' | 'substitution' | 'hashtags';
  phrase: string;
  support: Evidence[];
  supportPieces: Set<string>;
  contrary: Evidence[];
  contraryPieces: Set<string>;
};

// Compare only intact aligned segments. A clipped run cannot be evidence
// that the creator removed the text on the other side of an exclusion.
function intact(example: ResolvedExample, side: Side, segment: number) {
  const text = example.option[side]?.[segment];
  return example.passages.find(run => run.side === side && run.segment === segment && run.text === text)?.text;
}

function candidate(
  map: Map<string, Candidate>,
  key: string,
  seed: Omit<Candidate, 'support' | 'supportPieces' | 'contrary' | 'contraryPieces'>,
): Candidate {
  const found = map.get(key);
  if (found) return found;
  const created: Candidate = {
    ...seed,
    support: [],
    supportPieces: new Set(),
    contrary: [],
    contraryPieces: new Set(),
  };
  map.set(key, created);
  return created;
}

function addSupport(record: Candidate, pieceId: string, evidence: Evidence): void {
  if (record.supportPieces.has(pieceId)) return;
  record.supportPieces.add(pieceId);
  if (record.support.length < 10) record.support.push(evidence);
}

function addContrary(record: Candidate, pieceId: string, evidence: Evidence): void {
  if (record.contraryPieces.has(pieceId)) return;
  record.contraryPieces.add(pieceId);
  if (record.contrary.length < 10) record.contrary.push(evidence);
}

// Local, deterministic signals only. Countable formatting plus exact boundary
// and phrase changes, with support and contrary counts per distinct piece.
export function detectPatterns(examples: ResolvedExample[]): PatternFinding[] {
  const map = new Map<string, Candidate>();
  for (const example of examples) {
    const { option } = example;
    const last = option.after.length - 1;
    for (const [segment] of option.after.entries()) {
      const after = intact(example, 'after', segment);
      if (!after) continue;
      const before = intact(example, 'before', segment) ?? null;
      const support = (category: Category, kind: Candidate['kind'], instruction: string, phrase = '') => {
        const record = candidate(map, instruction.toLowerCase(), { category, kind, phrase: phrase.toLowerCase(), instruction });
        addSupport(record, option.pieceId, { pieceId: option.pieceId, before, after });
      };
      if (option.before === null) {
        if (segment === last && after.trimEnd().endsWith('?')) support('ending', 'question', 'End with a question.');
        if (/\n\s*\n/u.test(after)) support('formatting','paragraphs','Separate paragraphs with a blank line.');
        continue;
      }
      if (!before || option.before.length !== option.after.length) continue;
      const left = normalize(before);
      const right = normalize(after);
      if (left === right) continue;
      if (segment === last && hashtagLine.test(before) && normalize(before.replace(hashtagLine,'')) === right) {
        support('formatting','hashtags','Leave off the final line of hashtags.');
        continue;
      }
      const opening = segment === 0 && left.endsWith(' ' + right);
      const ending = segment === last && left.startsWith(right + ' ');
      if (opening || ending) {
        const phrase = (opening ? left.slice(0, -right.length) : left.slice(right.length)).trim();
        if (!discourse.test(phrase) || right.toLowerCase().includes(phrase.toLowerCase())) continue;
        const category = opening ? 'opening' : 'ending';
        support(category, opening ? 'head' : 'tail', `Skip the ${opening ? 'opening' : 'closing'} phrase “${phrase}”.`, phrase);
        continue;
      }
      for (const pair of substitutions) {
        for (const [from,to] of [pair,[...pair].reverse()]) {
          if (!from || !to) continue;
          const pattern = new RegExp(`\\b${from}\\b`, 'iu');
          const match = pattern.exec(left);
          if (match && left.replace(pattern, to).toLowerCase() === right.toLowerCase() && !pattern.test(right)) {
            support('language','substitution', `Replace “${from}” with “${to}”.`, from);
          }
        }
      }
    }
  }

  for (const record of map.values()) {
    for (const example of examples) {
      const { option } = example;
      if (record.supportPieces.has(option.pieceId)) continue;
      for (const [segment] of option.after.entries()) {
        const after = intact(example,'after',segment);
        if (!after) continue;
        const value = normalize(after).toLowerCase();
        const last = segment === option.after.length - 1;
        const contrary = record.kind === 'head' ? segment === 0 && value.startsWith(record.phrase)
          : record.kind === 'tail' ? last && value.endsWith(record.phrase)
          : record.kind === 'question' ? last && !value.endsWith('?')
          : record.kind === 'paragraphs' ? /\n/u.test(after) && !/\n\s*\n/u.test(after)
          : record.kind === 'hashtags' ? last && hashtagLine.test(after)
          : new RegExp(`\\b${record.phrase}\\b`, 'iu').test(value);
        if (contrary) addContrary(record, option.pieceId, { pieceId: option.pieceId,
          before: intact(example,'before',segment) ?? null, after });
      }
    }
  }

  const findings: PatternFinding[] = [];
  const ranked = [...map.values()].filter(
    (record) => record.supportPieces.size >= 2 && record.supportPieces.size > record.contraryPieces.size,
  );
  ranked.sort(
    (left, right) =>
      right.supportPieces.size - left.supportPieces.size ||
      left.contraryPieces.size - right.contraryPieces.size ||
      categoryOrder.indexOf(left.category) - categoryOrder.indexOf(right.category) ||
      left.instruction.localeCompare(right.instruction),
  );
  for (const record of ranked) {
    if (findings.length >= maxFindings) break;
    findings.push({
      category: record.category,
      instruction: record.instruction,
      support: record.support.slice(0, 10),
      contrary: record.contrary,
    });
  }
  return findings;
}
