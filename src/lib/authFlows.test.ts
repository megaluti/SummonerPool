import { describe, expect, it, vi } from "vitest";
import { completePasswordReset, INVALID_RESET_LINK, readResetToken, requestPasswordReset, RESET_REQUEST_MESSAGE, signInWithGoogle, type AuthApi } from "./authFlows";

/**
 * In-memory stand-in for Supabase Auth's recovery endpoints, modelling the
 * guarantees the real service gives: only the token hash is stored, tokens
 * expire, are single use, and a new request replaces the pending one.
 */
function fakeAuth(registered: string[], now = () => Date.now()) {
  const pending = new Map<string, { email: string; expiresAt: number }>();
  const hash = (token: string) => `h:${[...token].reverse().join("")}`;
  const sent: { email: string; token: string }[] = [];
  let sessionEmail: string | null = null;
  const passwords = new Map<string, string>();
  const api = {
    resetPasswordForEmail: vi.fn(async (email: string) => {
      if (registered.includes(email)) {
        for (const [key, value] of pending) if (value.email === email) pending.delete(key);
        const token = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
        pending.set(hash(token), { email, expiresAt: now() + 3600_000 });
        sent.push({ email, token });
      }
      return { data: {}, error: null };
    }),
    verifyOtp: vi.fn(async ({ token_hash }: { token_hash: string }) => {
      const entry = pending.get(hash(token_hash));
      if (!entry || entry.expiresAt < now()) return { data: { user: null, session: null }, error: { message: "Token has expired or is invalid", status: 403, code: "otp_expired" } };
      pending.delete(hash(token_hash));
      sessionEmail = entry.email;
      return { data: { user: {}, session: {} }, error: null };
    }),
    updateUser: vi.fn(async ({ password }: { password: string }) => {
      if (!sessionEmail) return { data: { user: null }, error: { message: "Auth session missing!", status: 401 } };
      passwords.set(sessionEmail, password);
      return { data: { user: {} }, error: null };
    }),
    signOut: vi.fn(async () => ({ error: null })),
    signInWithOAuth: vi.fn(async () => ({ data: { provider: "google", url: "https://accounts.google.com" }, error: null })),
  };
  return { api: api as unknown as AuthApi, raw: api, sent, passwords, pending };
}

const input = (token: string | null) => ({ token, password: "new-password-1", confirmation: "new-password-1", hasRecoverySession: false });

describe("password reset request", () => {
  it("answers identically for registered and unregistered emails", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    const known = await requestPasswordReset(auth.api, "Ana@Example.com ", "https://app/");
    const unknown = await requestPasswordReset(auth.api, "nobody@example.com", "https://app/");
    expect(known).toEqual({ ok: true, message: RESET_REQUEST_MESSAGE });
    expect(unknown).toEqual(known);
    expect(auth.sent.map((item) => item.email)).toEqual(["ana@example.com"]);
  });

  it("reports rate limiting without revealing account existence", async () => {
    const auth = fakeAuth([]);
    auth.raw.resetPasswordForEmail.mockResolvedValueOnce({ data: {}, error: { message: "rate limit", status: 429 } } as never);
    expect(await requestPasswordReset(auth.api, "x@example.com", "https://app/")).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
  });

  it("rejects malformed emails before calling the server", async () => {
    const auth = fakeAuth([]);
    expect((await requestPasswordReset(auth.api, "not-an-email", "x")).ok).toBe(false);
    expect(auth.raw.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("password reset completion", () => {
  it("accepts a valid token and updates the password", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    const result = await completePasswordReset(auth.api, input(auth.sent[0].token));
    expect(result.ok).toBe(true);
    expect(auth.passwords.get("ana@example.com")).toBe("new-password-1");
    expect(auth.raw.signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("rejects an expired token", async () => {
    let clock = 0;
    const auth = fakeAuth(["ana@example.com"], () => clock);
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    clock = 3600_001;
    expect(await completePasswordReset(auth.api, input(auth.sent[0].token))).toEqual({ ok: false, error: INVALID_RESET_LINK });
    expect(auth.raw.updateUser).not.toHaveBeenCalled();
  });

  it("rejects a token that was already used", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    const token = auth.sent[0].token;
    expect((await completePasswordReset(auth.api, input(token))).ok).toBe(true);
    expect(await completePasswordReset(auth.api, input(token))).toEqual({ ok: false, error: INVALID_RESET_LINK });
  });

  it("rejects a token that never existed or is missing", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    expect(await completePasswordReset(auth.api, input("does-not-exist-123"))).toEqual({ ok: false, error: INVALID_RESET_LINK });
    expect(await completePasswordReset(auth.api, input(null))).toEqual({ ok: false, error: INVALID_RESET_LINK });
  });

  it("invalidates older pending tokens when a new one is requested", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    expect((await completePasswordReset(auth.api, input(auth.sent[0].token))).ok).toBe(false);
    expect((await completePasswordReset(auth.api, input(auth.sent[1].token))).ok).toBe(true);
  });

  it("applies the sign-up password policy before consuming the token", async () => {
    const auth = fakeAuth(["ana@example.com"]);
    await requestPasswordReset(auth.api, "ana@example.com", "x");
    const short = await completePasswordReset(auth.api, { ...input(auth.sent[0].token), password: "short", confirmation: "short" });
    const mismatch = await completePasswordReset(auth.api, { ...input(auth.sent[0].token), confirmation: "different-1" });
    expect(short).toMatchObject({ ok: false, error: expect.stringContaining("at least 8") });
    expect(mismatch).toMatchObject({ ok: false, error: "The passwords do not match." });
    expect(auth.raw.verifyOtp).not.toHaveBeenCalled();
    expect((await completePasswordReset(auth.api, input(auth.sent[0].token))).ok).toBe(true);
  });

  it("reads the token from the reset URL query", () => {
    expect(readResetToken("?token=abcDEF_123-xyz")).toBe("abcDEF_123-xyz");
    expect(readResetToken("?token_hash=abcdefgh123")).toBe("abcdefgh123");
    expect(readResetToken("?token=<script>")).toBeNull();
    expect(readResetToken("")).toBeNull();
  });
});

describe("Google sign-in", () => {
  it("starts the Supabase OAuth (PKCE) flow for the google provider", async () => {
    const auth = fakeAuth([]);
    expect((await signInWithGoogle(auth.api, "https://app/")).ok).toBe(true);
    expect(auth.raw.signInWithOAuth).toHaveBeenCalledWith({ provider: "google", options: { redirectTo: "https://app/", queryParams: { prompt: "select_account" } } });
  });
});
