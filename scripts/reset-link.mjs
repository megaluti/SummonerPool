// Development helper: prints a password-reset link for an existing user when no
// email provider is configured. Uses the service-role key, so run it only on
// your machine against a development project; never ship that key.
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... APP_URL=http://localhost:5173 \
//     node scripts/reset-link.mjs person@example.com
import { createClient } from "@supabase/supabase-js";

const [email] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, APP_URL = "http://localhost:5173" } = process.env;
if (!email || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/reset-link.mjs <email>");
  process.exit(1);
}
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
if (error) {
  // Same output as for a real request: do not reveal whether the email exists.
  console.log("If the account exists, a link was generated.");
  process.exit(0);
}
console.log(`[dev] password reset link for ${email}:\n${APP_URL.replace(/\/$/, "")}/#/reset-password?token=${data.properties.hashed_token}`);
