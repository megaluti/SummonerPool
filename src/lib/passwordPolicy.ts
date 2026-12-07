/**
 * Password policy shared by sign-up and password reset. Supabase enforces the
 * same minimum server-side (`minimum_password_length` in supabase/config.toml);
 * 72 bytes is bcrypt's input limit, which Supabase Auth also rejects beyond.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export function passwordProblems(password: string): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_LENGTH) problems.push(`Use at most ${PASSWORD_MAX_LENGTH} bytes.`);
  if (password.length > 0 && password.trim().length === 0) problems.push("The password cannot be only spaces.");
  return problems;
}

export function validateNewPassword(password: string, confirmation: string): string | null {
  const problems = passwordProblems(password);
  if (problems.length) return problems.join(" ");
  if (password !== confirmation) return "The passwords do not match.";
  return null;
}
