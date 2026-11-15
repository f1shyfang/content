import type { ResourceHandle } from "../../persistence/public";
import { createStore } from "./store";
import { createHandlers } from "./handlers";
export async function createFeature(deps: {
  workspace: ResourceHandle<"content.workspace">;
  publish: (event: string, value: unknown) => void;
}) {
  const store = await createStore(deps.workspace, deps.publish);
  return { handlers: createHandlers(store), dispose: store.dispose };
}
