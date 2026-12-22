import { createClient, type User } from "@supabase/supabase-js";
import type { CloudUser } from "./cloudTransport";

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const client =
  window.isSecureContext &&
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  key?.startsWith("sb_publishable_")
    ? createClient(url, key, {
        auth: {
          flowType: "pkce",
          storage: sessionStorage,
          detectSessionInUrl: true,
        },
      })
    : null;
const redirectTo = location.origin + location.pathname + "?shared";
function db() {
  if (!client)
    throw new Error(
      "Open Probem on HTTPS or localhost with a configured Supabase project.",
    );
  return client;
}
function identity(user: User): CloudUser {
  if (!user.email || !user.email_confirmed_at || user.is_anonymous)
    throw new Error("Verify your email before signing in.");
  return {
    email: user.email,
    name:
      typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : user.email,
  };
}
async function session() {
  const { data, error } = await db().auth.getSession();
  if (error) throw error;
  return data.session;
}
export async function status() {
  const user = client ? (await session())?.user : null;
  return { configured: !!client, user: user ? identity(user) : null };
}
export async function signIn(
  kind: "google" | "signup" | "email",
  email: string,
  password: string,
) {
  const auth = db().auth;
  if (kind === "google") {
    const response = await fetch(url + "/auth/v1/settings", {
      headers: { apikey: key },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const enabled = response.ok && (await response.json())?.external?.google;
    if (!response.ok || typeof enabled !== "boolean")
      throw new Error("Could not check Google sign-in. Try again or use email.");
    if (!enabled)
      throw new Error("Google sign-in is disabled in Supabase. Use email instead.");
    const { error } = await auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo, queryParams: { prompt: "select_account" } },
    });
    if (error) throw error;
    return null;
  }
  const { data, error } =
    kind === "signup"
      ? await auth.signUp({
          email,
          password,
          options: { emailRedirectTo: redirectTo },
        })
      : await auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session ? identity(data.session.user) : null;
}
export async function signOut() {
  const { error } = await db().auth.signOut({ scope: "local" });
  if (error) throw error;
}
export async function rpc<T>(name: string, args: Record<string, unknown>) {
  const { data, error } = await db().rpc("probem_" + name, args);
  if (error)
    throw new Error(
      error.code === "PGRST202"
        ? "Apply the Probem sharing migration in Supabase to enable shared projects."
        : error.message,
    );
  return data as T;
}
export async function revision() {
  const { data, error } = await db()
    .from("probem_signals")
    .select("revision")
    .maybeSingle();
  if (error) throw error;
  return String(data?.revision ?? 0);
}
export async function subscribe(
  reload: () => void,
  update: (s: string) => void,
) {
  const user = (await session())?.user;
  if (!user) throw new Error("Sign in again.");
  const channel = db().channel("probem-" + crypto.randomUUID());
  const filter = {
    schema: "public",
    table: "probem_signals",
    filter: "user_id=eq." + user.id,
  };
  channel
    .on("postgres_changes", { ...filter, event: "INSERT" }, reload)
    .on("postgres_changes", { ...filter, event: "UPDATE" }, reload);
  channel.subscribe((state) => {
    if (state === "SUBSCRIBED") {
      update("Live");
      reload();
    } else update("Reconnecting · 30s checks");
  });
  const { data } = db().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") setTimeout(reload, 0);
  });
  return () => {
    data.subscription.unsubscribe();
    void db().removeChannel(channel);
  };
}
