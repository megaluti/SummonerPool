import type { SupabaseClient } from "@supabase/supabase-js";
import { validateNewPassword } from "./passwordPolicy";

/**
 * Password recovery and Google sign-in on top of Supabase Auth.
 *
 * Supabase Auth (GoTrue) is this project's authentication back-end, so the
 * security-sensitive parts live there: it generates a random recovery token,
 * stores only its hash with an expiry (`otp_expiry`), consumes it on first use,
 * replaces any older pending token for the user, and rate limits both the
 * request and verification endpoints. These helpers implement the client side
 * and keep the user-visible behaviour uniform (no account enumeration).
 */
export type AuthApi = Pick<SupabaseClient["auth"], "resetPasswordForEmail" | "verifyOtp" | "updateUser" | "signOut" | "signInWithOAuth">;

export const RESET_REQUEST_MESSAGE =
  "If an account exists for that email, a link to reset the password is on its way. The link expires in 60 minutes and works once.";
export const INVALID_RESET_LINK =
  "This reset link is invalid, has expired, or was already used. Request a new link.";
const RATE_LIMITED = "Too many requests. Wait a few minutes and try again.";

type ErrorLike = { message?: string; status?: number; code?: string } | null | undefined;
export type FlowResult = { ok: true; message: string } | { ok: false; error: string; sessionEstablished?: boolean };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isRateLimited(error: ErrorLike) {
  return error?.status === 429 || error?.code === "over_email_send_rate_limit" || error?.code === "over_request_rate_limit";
}

export async function requestPasswordReset(auth: AuthApi, email: string, redirectTo: string): Promise<FlowResult> {
  const normalized = email.trim().toLowerCase();
  if (!EMAIL_PATTERN.test(normalized)) return { ok: false, error: "Enter a valid email address." };
  const { error } = await auth.resetPasswordForEmail(normalized, { redirectTo });
  if (isRateLimited(error)) return { ok: false, error: RATE_LIMITED };
  // Any other outcome (including errors that could hint whether the account
  // exists) yields the same answer, so registered emails cannot be probed.
  if (error && (error.status ?? 0) >= 500) return { ok: false, error: "The reset email could not be sent right now. Try again later." };
  return { ok: true, message: RESET_REQUEST_MESSAGE };
}

/** Reads the recovery token from `#/reset-password?token=...` (also accepts `token_hash`). */
export function readResetToken(search: string): string | null {
  const params = new URLSearchParams(search);
  const token = params.get("token") ?? params.get("token_hash");
  return token && /^[A-Za-z0-9_-]{8,256}$/.test(token) ? token : null;
}

export async function completePasswordReset(
  auth: AuthApi,
  input: { token: string | null; password: string; confirmation: string; hasRecoverySession: boolean },
): Promise<FlowResult> {
  const policyError = validateNewPassword(input.password, input.confirmation);
  if (policyError) return { ok: false, error: policyError };

  if (!input.hasRecoverySession) {
    if (!input.token) return { ok: false, error: INVALID_RESET_LINK };
    const { error } = await auth.verifyOtp({ token_hash: input.token, type: "recovery" });
    if (isRateLimited(error)) return { ok: false, error: RATE_LIMITED };
    if (error) return { ok: false, error: INVALID_RESET_LINK };
  }

  const { error: updateError } = await auth.updateUser({ password: input.password });
  if (updateError) {
    const reason = updateError.code === "same_password"
      ? "Choose a password different from the current one."
      : updateError.code === "weak_password" ? updateError.message : "The password could not be updated. Try again.";
    return { ok: false, error: reason, sessionEstablished: true };
  }
  // End every other session that may have been opened with the old password.
  await auth.signOut({ scope: "others" }).catch(() => undefined);
  return { ok: true, message: "Your password was updated." };
}

export async function signInWithGoogle(auth: AuthApi, redirectTo: string): Promise<FlowResult> {
  // supabase-js generates the OAuth `state` and the PKCE verifier/challenge and
  // verifies them when Supabase redirects back with `?code=`.
  const { error } = await auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, queryParams: { prompt: "select_account" } },
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true, message: "Redirecting to Google…" };
}

/** URL Supabase should send users back to: the app root, without the hash route. */
export function appRootUrl(location: Pick<Location, "origin" | "pathname">) {
  return `${location.origin}${location.pathname}`;
}
