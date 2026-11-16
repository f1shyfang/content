import { describe, expect, it } from 'vitest';
import { contract } from '../../../src/shared/contracts/content/contract';
import { ideaChange, workspace } from '../../../src/shared/schemas/content';

const id = '00000000-0000-4000-8000-000000000001';
const legacy = {
  schemaVersion: 1, revision: 0,
  brand: { name: '', description: '', audience: '', tone: '', examples: '', avoid: '' },
  projects: [], sources: [], sourceRevisions: [], briefs: [], pieces: [], pieceRevisions: [],
  reviews: [], approvals: [], publications: [], learnings: [], requests: [], proposals: [], messages: [], deliveries: [],
};

describe('Idea Backlog public contract', () => {
  it('accepts a thought alone while rejecting blank text and authority supplied by the caller', () => {
    const capture = { expectedRevision: 0, expectedAccountEpoch: 0, captureId: id, text: 'A passing thought', title: '' };
    expect(contract.commands.captureIdea.input.safeParse(capture).success).toBe(true);
    expect(contract.commands.captureIdea.input.safeParse({ ...capture, text: ' \n\t' }).success).toBe(false);
    expect(contract.commands.captureIdea.input.safeParse({ ...capture, ownerId: id }).success).toBe(false);
    const { expectedAccountEpoch: _epoch, ...withoutEpoch } = capture;
    expect(contract.commands.captureIdea.input.safeParse(withoutEpoch).success).toBe(false);
  });

  it('reads legacy workspaces and requires a complete set of valid idea collections', () => {
    expect(workspace.safeParse(legacy).success).toBe(true);
    const expanded = { ...legacy, ideas: [], ideaRequests: [], ideaMessages: [], ideaProposals: [] };
    expect(workspace.safeParse(expanded).success).toBe(true);
    const calendar = { displayTimeZone: 'UTC', plans: [], conversations: [] };
    expect(workspace.safeParse({ ...legacy, calendar }).success).toBe(true);
    expect(workspace.safeParse({ ...expanded, calendar }).success).toBe(true);
    expect(workspace.safeParse({ ...legacy, calendar, ideas: [] }).success).toBe(false);
    expect(workspace.safeParse({ ...legacy, ideas: [] }).success).toBe(false);
    expect(workspace.safeParse({ ...expanded, ideaRequests: null }).success).toBe(false);
    expect(workspace.safeParse({ ...expanded, schemaVersion: 2 }).success).toBe(false);
  });

  it('limits assistance proposals to discussion, notes, angles, and development', () => {
    expect(ideaChange.safeParse({ kind: 'note', text: 'A question to investigate' }).success).toBe(true);
    for (const change of [
      { kind: 'triage', value: 'ready' },
      { kind: 'starred', value: true },
      { kind: 'convert', projectId: id },
      { kind: 'note', text: 'A suggestion', archived: true },
    ]) expect(ideaChange.safeParse(change).success).toBe(false);
  });

  it('requires conversion to identify its idea version, source heads, and selected saved fields', () => {
    const input = { expectedRevision: 0, expectedAccountEpoch: 0, ideaId: id, expectedIdeaVersion: 0, name: 'A project', sourceSelections: [{ referenceId: id, observedHeadRevisionId: id }], fields: ['angle'] };
    expect(contract.commands.convertIdea.input.safeParse(input).success).toBe(true);
    expect(contract.commands.convertIdea.input.safeParse({ ...input, fields: ['notes'] }).success).toBe(false);
    expect(contract.commands.convertIdea.input.safeParse({ ...input, name: '  ' }).success).toBe(false);
    expect(contract.commands.convertIdea.input.safeParse({ ...input, sourceSelections: [{ referenceId: id }] }).success).toBe(false);
  });
});
