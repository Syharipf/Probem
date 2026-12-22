import { type Props } from "./actions";
import { Trace, Attempts, Defects } from "./Records";
export function Traceability(props: Props) {
  return (
    <>
      <Trace {...props} />
      <Attempts {...props} />
      <Defects {...props} />
    </>
  );
}
