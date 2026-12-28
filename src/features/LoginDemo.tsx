import { useEffect, useState, type CSSProperties, type PointerEvent } from "react";

const cases = [
  { id: "TC-001", title: "Sign in with valid password", evidence: "Evidence: screenshot and response log." },
  { id: "TC-002", title: "Reject a wrong password", evidence: "Evidence: error message captured." },
  { id: "TC-003", title: "Lock after 5 failed attempts", evidence: "Failed once, then passed on retest." },
  { id: "TC-004", title: "Reset password by email", evidence: "Evidence: reset link received." },
];

const timeline = [
  ["Queued", "Queued", "Queued", "Queued"],
  ["Running", "Queued", "Queued", "Queued"],
  ["Pass", "Running", "Queued", "Queued"],
  ["Pass", "Pass", "Running", "Queued"],
  ["Pass", "Pass", "Fail", "Running"],
  ["Pass", "Pass", "Retest", "Pass"],
  ["Pass", "Pass", "Pass", "Pass"],
  ["Pass", "Pass", "Pass", "Pass"],
  ["Pass", "Pass", "Pass", "Pass"],
  ["Pass", "Pass", "Pass", "Pass"],
];

const notes = [
  "Ready to run.",
  "Running TC-001.",
  "Running TC-002.",
  "Running TC-003.",
  "TC-003 failed. Defect opened.",
  "Developer fixed it. Retesting.",
  "Retest passed. Defect closed.",
  "All required cases passed.",
];
export function LoginBackdrop() {
  return (
    <div className="loginBackdrop" aria-hidden="true">
      <div className="loginFloatLabel" data-status="pass">PASS</div>
      <div className="loginFloatLabel" data-status="fail">FAIL</div>
      <div className="loginFloatLabel" data-status="retest">RETEST</div>
      <div className="loginFloatLabel" data-status="blocked">BLOCKED</div>
    </div>
  );
}

function moveLoginScene(event: PointerEvent<HTMLDivElement>) {
  if (event.pointerType !== "mouse" || !matchMedia("(prefers-reduced-motion: no-preference)").matches) {
    return;
  }

  const rect = event.currentTarget.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return;
  }

  const x = ((event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)) * 18;
  const y = ((event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)) * 18;

  event.currentTarget.style.setProperty("--login-pointer-x", `${x}px`);
  event.currentTarget.style.setProperty("--login-pointer-y", `${y}px`);
}

export function LoginDemo({ back }: { back?: () => void }) {
  const [step, setStep] = useState(0);
  const [hover, setHover] = useState<number>();
  const [focus, setFocus] = useState<number>();
  const [pinned, setPinned] = useState<number>();
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const picked = focus ?? hover ?? pinned;

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (reduced || picked !== undefined) return;
    const interval = window.setInterval(() => setStep((value) => (value + 1) % timeline.length), 1300);
    return () => window.clearInterval(interval);
  }, [picked, reduced]);

  const frame = reduced ? 7 : step;
  const states = timeline[frame];
  const completed = states.filter((state) => state === "Pass" || state === "Fail").length;
  const canRelease = frame >= 7;
  const brand = <><img src="/probem.svg" width={40} height={40} alt="" /> <span>Probem</span></>;

  return (
    <section aria-label="Product overview" className="loginGraphic">
      {back ? <button type="button" className="loginBrand" aria-label="Probem — Back to projects" onClick={back}>{brand}</button>
        : <div className="loginBrand">{brand}</div>}
      <div className="loginGraphicTitle">
        <h2>From requirement to release decision.</h2>
        <p>Run tests, keep the evidence, decide the release.</p>
      </div>
      <div
        className="loginScene"
        onPointerMove={moveLoginScene}
        onPointerLeave={(event) => {
          event.currentTarget.style.removeProperty("--login-pointer-x");
          event.currentTarget.style.removeProperty("--login-pointer-y");
        }}
      >
        {frame >= 4 && frame <= 6 && (
          <span className="loginDefect" key={frame}>{["DEF-001 opened", "DEF-001 ready for retest", "DEF-001 closed"][frame - 4]}</span>
        )}
        <div className="loginRun">
          <div className="loginRunHeader"><strong>Test run · Login</strong><span>sample data</span></div>
          <div className="loginRunProgress" aria-hidden="true"><span style={{ "--login-done": completed / 4 } as CSSProperties} /></div>
          <ul className="loginCases" aria-label="Example test cases">
            {cases.map(({ id, title }, i) => (
              <li key={id}>
                <button
                  type="button"
                  aria-pressed={pinned === i}
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(undefined)}
                  onFocus={() => setFocus(i)}
                  onBlur={() => setFocus(undefined)}
                  onClick={() => setPinned(pinned === i ? undefined : i)}
                >
                  <span className="loginCaseId">{id}</span>
                  <span className="loginCaseTitle">{title}</span>
                  <span className="loginBadge" data-state={states[i].toLowerCase()} key={`${id}-${states[i]}`}>
                    {["Running", "Retest"].includes(states[i]) && <span className="loginSpinner" aria-hidden="true" />}
                    {states[i]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="loginRunFooter">
            <div>{picked === undefined ? notes[Math.min(frame, notes.length - 1)] : cases[picked].evidence}</div>
            <span className="loginVerdict" data-go={canRelease} key={canRelease ? "go" : "pending"}>{canRelease ? "GO" : "PENDING"}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
