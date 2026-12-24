import type { Dispatch, SetStateAction } from "react";
import type { ModelsState, ServicesState } from "../shared.ts";
import { Fold, Row } from "./parts.tsx";
import { type Manager, OtherFolder, ServingPlugin } from "./plugin-settings.tsx";
import { DoesContext } from "./served.tsx";
import { Accounts, Connect } from "./sign-ins.tsx";

type Props = { models?: ModelsState; setModels: Dispatch<SetStateAction<ModelsState | undefined>>; modelError?: string; services?: ServicesState; manager: Manager };
/** Where models come from. */
export function Providers({ models, setModels, modelError, services, manager }: Props) {
  const { plugins = [], error, fail, call } = manager;
  if (modelError && !models) return <p className="err" role="alert">{modelError}</p>;
  if (!models) return <p>Loading…</p>;
  const { providers, local, failed } = models.signIn;
  const installed = plugins.filter(({ serves }) => serves);
  const others = providers.filter((one) => !one.in).map(({ name }) => name);
  const { on, all } = models.helpers;
  const does = { sums: on && (!all || (/^plugin:(.+)\/small$/.exec(all.provider)?.[1] ?? false)), hears: services?.services.find((one) => one.chosen && one.allowed)?.id };
  const none = !local && !installed.length && providers.every((one) => !one.in);
  return (
    <div className="plugins">
      <h2>Providers</h2>
      {error && !plugins.some(({ id }) => id === error.id) && <p className="err" role="alert">{error.says}</p>}
      <Accounts state={models} setState={setModels} />
      <DoesContext value={does}>{installed.map((one) => <ServingPlugin key={one.id} plugin={one} manager={manager} />)}</DoesContext>
      <Fold title="Add provider" says={others.join(", ")} needs={none || !!failed}>
        <Connect state={models} setState={setModels}><Row name="From a folder"><OtherFolder what="provider" call={call} fail={fail} /></Row></Connect>
      </Fold>
    </div>
  );
}
