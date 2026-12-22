import {
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialRequestOptionsJSON,
  type PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/browser";
import { hostCall, projectSlug } from "../hosted";
import type { Session } from "../workspace";

export const supportsPasskey =
  import.meta.env.MODE === "pages" &&
  location.origin === "https://probem.syharipf.my.id" &&
  typeof PublicKeyCredential !== "undefined";

export const deviceKey = () =>
  JSON.stringify(["probem.guest", projectSlug || "main"]);

type Options<T> = { id: string; publicKey: T };
export async function loginWithPasskey() {
  const { id, publicKey } = await hostCall<
    Options<PublicKeyCredentialRequestOptionsJSON>
  >("", "passkey_login_start", {});
  const credential = await startAuthentication({ optionsJSON: publicKey });
  return hostCall<Session>("", "passkey_login_finish", { id, credential });
}

export async function registerPasskey(token: string) {
  const { id, publicKey } = await hostCall<
    Options<PublicKeyCredentialCreationOptionsJSON>
  >(token, "passkey_register_start", {});
  const credential = await startRegistration({
    optionsJSON: {
      ...publicKey,
      authenticatorSelection: {
        ...publicKey.authenticatorSelection,
        authenticatorAttachment: "platform",
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
    },
  });
  const result = await hostCall<{ ok: boolean }>(
    token,
    "passkey_register_finish",
    { id, credential },
  );
  if (!result.ok) throw Error("Could not register this passkey.");
  try {
    localStorage.removeItem(deviceKey());
  } catch {
    /* Storage may be unavailable. */
  }
}
