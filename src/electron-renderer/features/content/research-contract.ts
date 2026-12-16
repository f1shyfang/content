import type { Workspace } from "../../../shared/schemas/content";
export type { ResearchCitation } from "../../../shared/schemas/content";
export type { ContentApi as ResearchApi } from "./session";
export type ResearchWorkspace = Workspace;
export type ResearchHighlight = NonNullable<Workspace["highlights"]>[number];
export type ResearchCollection = NonNullable<Workspace["collections"]>[number];
export type ResearchSelection = NonNullable<NonNullable<Workspace["ideas"]>[number]["sources"][number]["selection"]>;
export type ResearchEvidenceItem = {
  key: string;
  sourceId: string;
  sourceRevisionId: string;
  observedHeadId: string | null;
  start: number | null;
  end: number | null;
  excerpt: string;
};
