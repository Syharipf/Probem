import type { Workspace } from "../../workspace";
import { Picker } from "../requirements/Picker";

export type EnvironmentTarget = { environmentId?: string; deviceId?: string };

export function TargetPicker({ state, value, change, disabled }: {
  state: Workspace["state"];
  value: EnvironmentTarget;
  change: (value: EnvironmentTarget) => void;
  disabled?: boolean;
}) {
  const environments = state.catalog?.configuration ?? [];
  const devices = (state.catalog?.devices ?? []).filter(row =>
    !value.environmentId || !row.environment || row.environment === value.environmentId
  );
  if (!environments.length && !devices.length) return null;
  return <div className="execPair">
    {!!environments.length && <div>Environment
      <Picker label="Execution environment" clear placeholder="Unspecified environment"
        value={value.environmentId ?? ""} options={environments.map(row => row.id)}
        display={id => environments.find(row => row.id === id)?.title ?? id}
        disabled={disabled}
        onChange={id => change({
          environmentId: id || undefined,
          deviceId: devices.some(row => row.id === value.deviceId && (!id || !row.environment || row.environment === id))
            ? value.deviceId : undefined,
        })} />
    </div>}
    {!!devices.length && <div>Device or browser
      <Picker label="Execution device or browser" clear placeholder="Unspecified device"
        value={value.deviceId ?? ""} options={devices.map(row => row.id)}
        display={id => devices.find(row => row.id === id)?.title ?? id}
        disabled={disabled}
        onChange={id => change({ ...value, deviceId: id || undefined })} />
    </div>}
  </div>;
}
