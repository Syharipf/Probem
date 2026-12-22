import { useId, useState } from "react";
import { signIn } from "./cloudTransport";
import { Globe, Eye, EyeOff } from "lucide-react";
import "./cloudLogin.css";

type User = { email: string; name: string };
export function CloudLogin({
  configured,
  onSignedIn,
  onBusy,
}: {
  configured: boolean;
  onSignedIn: (user: User) => void;
  onBusy: (value: boolean) => void;
}) {
  const passwordId = useId();
  const [signup, setSignup] = useState(false);
  const [pending, setPending] = useState<"google" | "email">();
  const [show, reveal] = useState(false);
  const [error, fail] = useState("");
  const [confirmation, notify] = useState("");
  const busy = !!pending;
  const action = signup ? "Create account" : "Sign in";
  function mode(next: boolean) {
    setSignup(next);
    reveal(false);
    fail("");
    notify("");
  }
  async function authenticate(form?: HTMLFormElement) {
    if (busy || !configured) return;
    fail("");
    notify("");
    const input = form && new FormData(form);
    const email = String(input?.get("email") ?? "").trim();
    const password = String(input?.get("password") ?? "");
    if (input && signup && input.get("confirmation") !== password) {
      fail("Passwords do not match.");
      return;
    }
    setPending(form ? "email" : "google");
    onBusy(true);
    try {
      const user = await signIn(
        !input ? "google" : signup ? "signup" : "email",
        email,
        password,
      );
      if (!input && !user) return;
      if (user) onSignedIn(user);
      else {
        mode(false);
        notify(
          "Check " +
            email +
            " for a confirmation link. Verify your email, then sign in here.",
        );
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(undefined);
      onBusy(false);
    }
  }

  return (
    <div className="cloudLogin">
      {!configured && (
        <div className="cloudSetup" role="status">
          <strong>Cloud sign-in is not configured</strong>
          Use HTTPS or localhost and configure the Supabase URL and publishable
          key. Local projects are still available.
        </div>
      )}
      <button
        type="button"
        className="cloudGoogle"
        disabled={busy || !configured}
        onClick={() => authenticate()}
      >
        <Globe aria-hidden="true" />
        {pending === "google"
          ? "Continue in your browser…"
          : "Continue with Google"}
      </button>
      <div className="cloudDivider">or use email</div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void authenticate(event.currentTarget);
        }}
      >
        <label>
          Email address
          <input
            type="email"
            name="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            disabled={busy}
          />
        </label>
        <div className="cloudPassword">
          <label htmlFor={passwordId}>Password</label>
          <div className="cloudSecret">
            <input
              key={action}
              id={passwordId}
              type={show ? "text" : "password"}
              name="password"
              required
              autoComplete={signup ? "new-password" : "current-password"}
              placeholder={
                signup ? "Choose a strong password" : "Enter your password"
              }
              disabled={busy}
            />
            <button
              type="button"
              disabled={busy}
              aria-label={show ? "Hide password" : "Show password"}
              onClick={() => reveal(!show)}
            >
              {show ? <EyeOff /> : <Eye />}
            </button>
          </div>
        </div>
        {signup && (
          <label>
            Confirm password
            <input
              type={show ? "text" : "password"}
              name="confirmation"
              required
              autoComplete="new-password"
              disabled={busy}
            />
          </label>
        )}
        {error && <div role="alert">{error}</div>}
        {confirmation && <div role="status">{confirmation}</div>}
        <button type="submit" disabled={busy || !configured}>
          {pending === "email"
            ? signup
              ? "Creating account…"
              : "Signing in…"
            : action}
        </button>
      </form>
      <div className="cloudSwitch">
        {signup ? "Already have an account?" : "New to Probem?"}
        <button type="button" disabled={busy} onClick={() => mode(!signup)}>
          {signup ? "Sign in" : "Create account"}
        </button>
      </div>
    </div>
  );
}
