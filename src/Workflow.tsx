import type { Props } from "./features/actions";
import {TestCases} from "./features/TestCases";
import { Plan } from "./features/Plan";
import { Requirements } from "./features/Requirements";
import { Traceability } from "./features/Traceability";
import { Readiness } from "./features/Readiness";
import { Runs } from "./features/Runs";
import { Integrations } from "./features/Integrations";
import { Evidence } from "./features/Evidence";
import { Closure } from "./features/Closure";
import { Reports } from "./features/Reports";
import { Settings } from "./features/Settings";
export function Workflow(props: Props) {
  switch (props.page) {
    case "Plan & risks":
      return <Plan {...props} />;
    case "Requirements":
      return <Requirements {...props} />;
    case "Test cases":return <TestCases {...props}/>;
    case "Traceability":
      return <Traceability {...props} />;
    case "Readiness":
      return <Readiness {...props} />;
    case "Manual testing":
      return <Runs {...props} />;
    case "Playwright":
    case "JMeter":
      return <Integrations {...props} />;
    case "Evidence & defects":
      return <Evidence {...props} />;
    case "Closure":
      return <Closure {...props} />;
    case "Reports":
      return <Reports {...props} />;
    case "Project settings":
      return <Settings {...props} />;
    default:
      return null;
  }
}
