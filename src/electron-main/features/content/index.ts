import type { ResourceHandle } from "../../persistence/public";
import { createAccount } from "./account";
import { createServices } from "./services";
import { createStore } from "./store";
import { createHandlers } from "./handlers";
export async function createFeature(deps: {
  account: ResourceHandle<"content.account">;
  workspace: ResourceHandle<"content.workspace">;
  publish: (event: string, value: unknown) => void;
}) {
  const account = createAccount(deps.account);
  const services = createServices(account);
  const store = await createStore(deps.workspace, deps.publish, services, undefined, account);
  return { handlers: createHandlers(store), dispose: store.dispose };
}
