import { useId, useRef, useState } from "react";
import { Eye, EyeOff, KeyRound, LockKeyhole, Mail, UserRound } from "lucide-react";
import { LoginBackdrop, LoginDemo } from "./LoginDemo";
import { discoverHost, hosted, chooseProject, projectSlug } from "../hosted";
import type { LocalProject } from "../projects";
import type { DesktopProviders, Payload } from "../workspace";
import { supportsPasskey } from "./passkey";
import "./login.css";

type Provider = "google" | "github";

export function Login({
  invite, project, busy, act, error, notice, providers, back,
}: {
  project: LocalProject;
  invite?: string;
  busy?: string;
  act: (data: Payload) => Promise<boolean | void>;
  error?: string;
  notice?: string;
  providers?: DesktopProviders;
  back?: () => void;
}) {
  const [invitation, setInvitation] = useState(hosted && !!invite);
  const [signup, setSignup] = useState(false);
  const [show, reveal] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [standaloneOpen, setStandaloneOpen] = useState(false);
  const [remember, setRemember] = useState(false);
  const username = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();

  function focusHeading() {
    requestAnimationFrame(() => heading.current?.focus());
  }

  function resetForgot() {
    setForgot(false);
    setPersonal(false);
    setStandaloneOpen(false);
  }

  function toggleForgot() {
    if (forgot) resetForgot();
    else setForgot(true);
  }

  function setMode(next: boolean) {
    reveal(false);
    resetForgot();
    setSignup(next);
    focusHeading();
  }

  function setInviteMode(next: boolean) {
    reveal(false);
    resetForgot();
    setInvitation(next);
    focusHeading();
  }

  async function social(provider: Provider) {
    const field = username.current;
    if (signup && (!field || !field.reportValidity())) return;
    if (await act({ provider, signup, remember, username: field?.value.trim() }) && signup) setMode(false);
  }

  return (
    <div className="loginScreen">
      <LoginBackdrop />
      <section className="loginPanel" aria-labelledby={id}>
        <div className="loginPanelContent">
          <header className="loginHeading">
            <h1 id={id} ref={heading} tabIndex={-1}>{invitation ? "Join workspace" : signup ? "Join your QA workspace" : "Welcome back"}</h1>
            <p>{invitation ? `Use your invitation to join ${project.name}.` : signup
              ? "Create your account so a QA Lead can add you to the project."
              : "Sign in to view results and defects."}</p>
          </header>
          {error && <p className="loginMessage" role="alert" key={`error:${error}`}>{error}</p>}
          {notice && <p className="loginMessage" role="status" key={`notice:${notice}`}>{notice}</p>}
          {busy && <p className="loginHint loginStatus" role="status" key={busy}>{busy === "provider" ? "Complete sign-in in your browser…" : "Connecting…"}</p>}
          {invitation ? (
            <form className="loginForm" key="invite" onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const raw = String(data.get("invite") || "").trim();
              const link = raw.includes("#") && URL.canParse(raw, location.href) ? new URL(raw, location.href) : undefined;
              const token = link ? new URLSearchParams(link.hash.slice(1)).get("invite") : raw;
              if (token && /^[a-f0-9]{64}$/.test(token)) {
                if (link) chooseProject(link.searchParams.get("project") || "");
                void act({ invite: token, remember: data.has("remember") });
              } else {
                const field = event.currentTarget.querySelector("input")!;
                field.setCustomValidity("Enter a valid invite link or token.");
                field.reportValidity();
              }
            }}>
              <label>Invite link or token
                <input key={invite} defaultValue={invite} name="invite" type="password" required disabled={!!busy}
                  autoComplete="off" onInput={(event) => event.currentTarget.setCustomValidity("")} />
              </label>
              <p className="loginHint">{supportsPasskey
                ? "After joining, save a passkey to return without another invite."
                : "Use a browser with passkey support to save guest access."}</p>
              <label className="loginRemember">
                <input type="checkbox" name="remember" disabled={!!busy} />
                Resume on this browser for up to 8 hours
              </label>
              <button className="loginSubmit" disabled={!!busy}>Join workspace</button>
              <button className="loginSecondary" type="button" disabled={!!busy} onClick={() => setInviteMode(false)}>Use username and password</button>
            </form>
          ) : (
            <>
              {!hosted && (
                <>
                  <div className="loginProviders">
                    <button type="button" className="loginGoogle" aria-label="Continue with Google" disabled={!!busy || !providers?.google} onClick={() => void social("google")}>
                      <img src="/auth/google.png" width={20} height={20} alt="" /> Google
                    </button>
                    <button type="button" aria-label="Continue with GitHub" disabled={!!busy || !providers?.github} onClick={() => void social("github")}>
                      <img src="/auth/github.svg" width={20} height={20} alt="" /> GitHub
                    </button>
                  </div>
                  <div className="loginDivider"><span>or use email</span></div>
                </>
              )}
              <form key={String(signup)} className="loginForm" onSubmit={async (event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                if (hosted && data.has("project")) chooseProject(String(data.get("project") || ""));
                if (await act({
                  username: String(data.get("username") ?? "").trim(),
                  password: data.get("password"),
                  ...(signup ? { signup: true, email: data.get("email") } : !hosted ? { remember, personal: data.has("personal") } : {}),
                }) && signup) setMode(false);
              }}>
                {hosted && !discoverHost && <label>Project (optional)
                  <input disabled={!!busy} name="project" autoComplete="off" placeholder="main" defaultValue={projectSlug} />
                </label>}
                <label>{signup || hosted ? "Username" : "Email or username"}
                  <span className="loginField">
                    {signup ? <UserRound aria-hidden="true" /> : <Mail aria-hidden="true" />}
                    <input required name="username" type="text" autoComplete="username" disabled={!!busy}
                    ref={username} pattern={signup ? "[a-zA-Z0-9._\\-]{1,48}" : undefined}
                    autoCapitalize="none" spellCheck={false} placeholder={signup ? "Your username" : "name@team.com"}
                    maxLength={signup ? 48 : 254} />
                  </span>
                </label>
                {signup && <label>Email
                  <span className="loginField"><Mail aria-hidden="true" />
                    <input required name="email" type="email" autoComplete="email" placeholder="name@team.com" disabled={!!busy} maxLength={254} />
                  </span>
                </label>}
                <div className="loginFieldGroup">
                  <label htmlFor={`${id}-password`}>Password</label>
                  <span className="loginField loginPassword">
                    <LockKeyhole aria-hidden="true" />
                    <input id={`${id}-password`} required name="password" type={show ? "text" : "password"} disabled={!!busy}
                      minLength={10} maxLength={256} autoComplete={signup ? "new-password" : "current-password"}
                      placeholder="At least 10 characters" />
                    <button type="button" aria-label={show ? "Hide password" : "Show password"} disabled={!!busy} onClick={() => reveal(!show)}>
                      {show ? <Eye key="show" aria-hidden="true" /> : <EyeOff key="hide" aria-hidden="true" />}
                    </button>
                  </span>
                </div>
                {!signup && (
                  <div className="loginFormOptions">
                    {!hosted && <label className="loginRemember">
                      <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.currentTarget.checked)} disabled={!!busy} />
                      Remember me for 30 days
                    </label>}
                    <button type="button" className="loginForgot" aria-expanded={forgot} onClick={toggleForgot}>
                      Forgot password?
                    </button>
                    <div className="loginForgotReveal" data-open={forgot} inert={!forgot || undefined} aria-hidden={!forgot || undefined}>
                      <div className="loginForgotRevealClip">
                        <div className="loginFieldGroup">
                          <p className="loginHint">Ask your workspace administrator for help with your account, or sign in with a connected provider.</p>
                          {!hosted && <details className="loginHint" open={standaloneOpen} onToggle={(event) => setStandaloneOpen(event.currentTarget.open)}>
                            <summary>Standalone project access</summary>
                            <label className="loginRemember">
                              <input type="checkbox" name="personal" checked={personal} onChange={(event) => setPersonal(event.currentTarget.checked)} disabled={!forgot || !!busy} />
                              Remove team access and continue in Personal mode
                            </label>
                          </details>}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                <button className="loginSubmit" disabled={!!busy}>{signup ? "Create account" : "Sign in"}</button>
                {!hosted && <button type="button" className="loginSecondary" onClick={() => setMode(!signup)} disabled={!!busy}>
                  {signup ? "Sign in" : "Create account"}
                </button>}
                {hosted && supportsPasskey && <button className="loginSecondary" type="button" disabled={!!busy}
                  onClick={() => void act({ passkey: true })}><KeyRound aria-hidden="true" /> Use passkey</button>}
                {hosted && invite && <button className="loginSecondary" type="button" disabled={!!busy}
                  onClick={() => setInviteMode(true)}>Use an invitation</button>}
              </form>
              <p className="loginFooter">
                {!hosted && !providers?.google && !providers?.github
                  ? "Google and GitHub are available when configured for this installation."
                  : signup
                    ? "A QA Lead assigns your project access after you create an account."
                    : "Testing runs in Probem Desktop. The web is for results and defect status."}
              </p>
            </>
          )}
        </div>
      </section>
      <LoginDemo back={back} />
    </div>
  );
}
