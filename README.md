# Riftbound Shared Pool

A static React + TypeScript + Vite application for sharing a Riftbound TCG card pool. GitHub Pages hosts only the client; Supabase Auth and Postgres are the authoritative identity/database. The browser stores Supabase's auth session and app preferences only, not pool data.

## Features

- Email/password sign-up and sign-in, **Sign in with Google**, and **password recovery** by email, all through Supabase Auth.
- Create pools, invite a specific email using a one-time invitation ID, and accept the invitation after signing in with that same email. Pool creators are admins; invited users are members. Admins may invite. Members can register cards, create/edit/archive decks, allocate cards, transfer ownership, and request/confirm physical loans. Membership checks and writes are enforced by RLS and database functions.
- Search Riftcodex card names, inspect card images and metadata, and register bulk quantities as distinct physical copy rows.
- Each copy has independent `owner_id`, `holder_id`, and optional `deck_id` state. Ownership transfer does not move the card; a loan request does not change the holder until the recipient confirms it, and a return is completed only when the owner confirms it.
- **Bulk card registration**: paste a list or upload a `.txt`, preview the resolved cards and the problem lines (with suggestions), then add to or replace your quantities in one transaction.
- **Deck builder** with List / Full Art / Stats tabs, Riftbound construction rules (validated on the server), drafts, import/export (decklist text, `.txt`, compact deck code) and public read-only share links.
- Deck requests store a requested quantity per section; individual copies are allocated to active decks. Postgres locks the copy and requested-card rows in a transaction so duplicate copy reservations and concurrent over-allocation fail. Every section except the Maybeboard needs physical copies.
- **Want list** per pool: members list the cards they are looking for; everyone in the pool sees who wants what, grouped by set and filterable (filters live in the URL), with cards another member owns highlighted for trades.
- Filter inventory by name/set/collector number, owner, physical holder, allocation status, and deck. The activity view shows the audit trail.

## Setup

1. Create a Supabase project. In **Authentication → Providers**, enable Email. Configure the site's URL and redirect URLs to include the GitHub Pages URL (for example, `https://OWNER.github.io/REPOSITORY/`) and local development (`http://localhost:5173/`). The app uses hash routing so GitHub Pages does not need server-side route rewrites.
2. Apply every file in `supabase/migrations/` **in filename order** using the SQL Editor, or install the Supabase CLI and run:

   ```sh
   supabase link --project-ref YOUR_PROJECT_REF
   supabase db push
   ```

3. Copy `.env.example` to `.env.local` and provide the **project URL** and **anon/publishable key**:

   ```dotenv
   VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
   VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
   ```

   Never put a Supabase service-role key in a `VITE_*` variable or in this repository. The client uses the anon key; row-level security is the security boundary.
4. Install and run:

   ```sh
   npm ci
   npm run dev
   ```

5. Fill the card catalog (needed by bulk import, the deck builder and the want list; see [Card catalog](#card-catalog)):

   ```sh
   SUPABASE_URL=https://YOUR_PROJECT.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run sync:cards
   ```

6. Configure password recovery and, optionally, Google sign-in ([below](#authentication)).
7. Configure GitHub repository **Settings → Pages → Build and deployment → GitHub Actions**. Add Actions secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The workflow in `.github/workflows/deploy.yml` builds with the repository subpath as Vite's base, runs lint and unit tests, then publishes `dist/`. Push to `main` or run the workflow manually. If your default branch is not `main`, edit the workflow trigger. Set the deployed site URL in Supabase Auth settings.

## Riftcodex card search and CORS

Riftcodex's public API docs are at [riftcodex.com/docs](https://riftcodex.com/docs) and its OpenAPI document is [api.riftcodex.com/openapi.json](https://api.riftcodex.com/openapi.json). The published schema documents:

- `GET https://api.riftcodex.com/cards/name?fuzzy=...` (and `exact=...`), returning a paginated object with an `items` array.
- `GET https://api.riftcodex.com/cards/{id}` for card details.
- Card fields including `id`, `name`, `set.set_id`, `set.label`, `classification.rarity`, and `media.image_url`. The UI uses only the documented fuzzy name endpoint and fields.

The API docs do not specify CORS. A browser preflight probe during development was intercepted by Cloudflare, so this project does not claim that direct browser fetches are supported. It attempts direct access by default and surfaces a setup error if the browser blocks it.

For reliable browser access, deploy the included **external** Supabase Edge Function proxy (not GitHub Pages):

```sh
supabase functions deploy riftcodex-proxy --no-verify-jwt
```

The function allows only GET/OPTIONS and a bounded fuzzy-name search; it calls the documented Riftcodex endpoint server-side, validates the `items` response, sets permissive CORS for public card data, and uses no secrets. Add the resulting URL as the GitHub Actions secret `VITE_RIFTCODEX_PROXY_URL`, and as a local `.env.local` setting for development:

```dotenv
VITE_RIFTCODEX_PROXY_URL=https://YOUR_PROJECT.supabase.co/functions/v1/riftcodex-proxy
```

The proxy is intentionally public and read-only: it contains no privileged Supabase credentials and does not access pool data.

## Authentication

Supabase Auth is the authentication back-end. The project keeps its settings in `supabase/config.toml` (applied by `supabase start` locally and by `supabase config push` to a hosted project); on a hosted project you can also set the same values in the dashboard. All credentials come from environment variables, listed in `.env.example`.

| Variable | Where it is used | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | browser build | Supabase project and public anon key |
| `VITE_RIFTCODEX_PROXY_URL` | browser build | optional card-search proxy |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | scripts, integration tests | catalog sync, dev reset links; **never** in a `VITE_` variable |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL` | `supabase/config.toml` | Google OAuth client |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SENDER_EMAIL` | `supabase/config.toml` (commented block) | your own email provider |
| `APP_URL` | `scripts/reset-link.mjs` | base URL printed in development reset links |

### Password recovery

- **Forgot your password?** on the sign-in screen opens `#/forgot-password`. The answer is always the same, whether or not the email has an account.
- Supabase generates a random token, stores **only its hash** with an expiry (`otp_expiry = 3600`, i.e. 60 minutes), and emails a link to `#/reset-password?token=…` (template: `supabase/templates/recovery.html`). The token is single use; requesting a new link replaces any pending one. After a successful reset the other sessions of that user are signed out.
- The reset form applies the same password policy as sign-up (`src/lib/passwordPolicy.ts`, mirrored by `minimum_password_length`).
- Rate limits: `[auth.rate_limit]` in `supabase/config.toml` (`email_sent`, `token_verifications`) plus `max_frequency = "60s"` per address; the form also enforces a 60-second cooldown.
- Accounts created only with Google have no password; they can set one with this same flow.
- Hosted project: in **Authentication → Email Templates → Reset Password**, paste the template from `supabase/templates/recovery.html` (it links to `{{ .SiteURL }}/#/reset-password?token={{ .TokenHash }}`), and make sure **Site URL** is the app URL including the GitHub Pages subpath. With Supabase's default template the link goes through Supabase's verify endpoint instead; the app handles that too (it opens the reset form on the `PASSWORD_RECOVERY` event), but only in the browser that requested the email.

### Email delivery

Email goes through Supabase Auth's mailer, so the browser app never holds email credentials.

- **Local development** (`supabase start`): no provider is needed. Every email is captured in the local mail UI (Inbucket/Mailpit, http://localhost:54324), where you can open the reset link. You can also print a link in the console for any existing user:

  ```sh
  SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=... node scripts/reset-link.mjs person@example.com
  ```

- **Production**: Supabase's built-in sender is heavily rate limited and meant for testing. Configure your provider's SMTP in **Authentication → SMTP Settings** (or uncomment `[auth.email.smtp]` in `supabase/config.toml` and set the `SMTP_*` variables).

### Sign in with Google

The **Sign in with Google** / **Sign up with Google** buttons use Supabase's OAuth 2.0 / OpenID Connect integration with the PKCE flow: supabase-js creates and checks the `state` and the code verifier, and Supabase exchanges the code with Google.

- If the verified Google email already belongs to an account, Supabase links the Google identity to it; otherwise it creates a new user. Identities are stored in `auth.identities` as provider + provider user id (`sub`), which supports more providers later. The profile picks up the Google name when the user has no display name (`supabase/migrations/202612070001_auth_profiles.sql`).

To create the credentials:

1. In the [Google Cloud Console](https://console.cloud.google.com/), select or create a project, open **APIs & Services → OAuth consent screen**, choose *External*, fill in the app name and support email, and add the scopes `openid`, `email` and `profile`.
2. Open **APIs & Services → Credentials → Create credentials → OAuth client ID**, application type **Web application**.
3. Under **Authorized JavaScript origins** add your app origins (e.g. `https://OWNER.github.io`, `http://localhost:5173`).
4. Under **Authorized redirect URIs** add Supabase's callback, which is the value of `GOOGLE_CALLBACK_URL`: `https://YOUR_PROJECT.supabase.co/auth/v1/callback` (local: `http://127.0.0.1:54321/auth/v1/callback`).
5. Copy the client ID and secret into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (local), or into **Authentication → Providers → Google** in the Supabase dashboard (hosted).
6. In **Authentication → URL Configuration**, add the app URLs (with the GitHub Pages subpath) to the redirect allow list.

## Card catalog

Deck rules, stats, bulk import and the want list need card types, domains and costs, so the Riftcodex catalog is mirrored into the `public.cards` table (`supabase/migrations/202612070002_card_catalog.sql`). The table is readable by everyone and writable only with the service-role key. `npm run sync:cards` (`scripts/sync-cards.ts`) pages through Riftcodex's `GET /cards?page=&size=` endpoint and upserts every card; run it after each new set. Card codes are `SET-NNN` with an optional variant letter (`UNL-118A`), taken from Riftcodex's `public_code`/`riftbound_id` when they carry one, otherwise from `set.set_id` + `collector_number`. Keywords are read from the bracketed terms in the rules text (`[Accelerate]`, `[Shield 2]`).

## Card lists (import and export)

One parser (`src/lib/deckList.ts`) serves bulk registration, the want list and deck import; the exporter is its inverse.

Each line is `<quantity> <card name> [OPTIONAL-CODE]`:

```text
3 Cloud Drake
1 Jayce, Defender of Tomorrow [VEN-149]
1 Elder Dragon [UNL-118A]
```

- The code, when present, wins over the name (a warning notes any mismatch; an unknown code falls back to the name). Names match ignoring case, extra spaces and curly/straight apostrophes. Without a code, a name resolves to its base printing (no variant letter).
- Blank lines are ignored; `\n`, `\r\n` and a UTF-8 BOM are accepted. Uploads must be UTF-8 `.txt` files of up to 256 KB.
- Bad lines are reported with line number, original text and reason (invalid format, invalid quantity, card not found, unknown section), with up to three similar names for unknown cards. Nothing is dropped silently.

**Format A (flat list)**, used for bulk registration and the want list: repeated cards are summed (`2 Catalyst of Aeons` + `1 Catalyst of Aeons` = 3). Section headers, if present, are ignored. Example: `tests/fixtures/jayceDeck.txt`.

**Format B (sections)**, used for decks: headers `Legend:`, `Champion:`, `MainDeck:`, `Battlefields:`, `Runes:`, `Sideboard:` and `Maybeboard:` (case, spaces and the colon are flexible: `Main Deck`, `main deck:`, `maybe board`). Lines before any header go to the Main Deck; missing sections are simply empty. Example: `tests/fixtures/jayceDeck2.txt`. Export writes this format with sections in that order, cards sorted by name and each card's `[SET-NNN]` code; `parse(export(deck))` gives back the same deck.

**Deck code**: `RB1.` + base64url of the deflate-compressed `code:quantity:section` list. **Export Deck → Copy deck code** produces it and **Import → Use deck code** reads it.

## Deck rules

| Section | Rule |
|---|---|
| Legend | exactly 1 Legend |
| Champion | exactly 1 Champion Unit |
| Main Deck | exactly 39 Units, Spells or Gear |
| Battlefields | exactly 3 Battlefields |
| Runes | exactly 12 Runes from exactly 2 domains, which must be the Legend's domains when the Legend has domains |
| Sideboard | 0–10 Units, Spells or Gear |
| Maybeboard | any cards, any number; not part of the deck (no validation, no stats, no physical copies) |

`public.validate_deck_entries` (`supabase/migrations/202612070004_deck_sections.sql`) is the source of truth; `save_deck_list` replaces a deck's list atomically, stores `decks.is_valid`/`validation`, and releases allocated copies beyond the new quantities. `src/lib/deckRules.ts` mirrors it (same issue codes and messages) for instant feedback in the builder and the import dialog. Incomplete decks save as drafts and show what is missing.

Stats use the Main Deck plus the Champion only (Runes only for the power-vs-runes comparison).

## Migrations and rollback

Migrations live in `supabase/migrations/`. Supabase applies them forward only, so each new migration has a reverse script in `supabase/rollbacks/<same name>.down.sql`; run them newest first. Existing data is preserved: earlier deck requests become Main Deck entries. Rolling back the deck-sections migration merges a card's rows from several sections into one (summing quantities) and drops Maybeboard-only rows, because the old schema has no sections. Rolling back the want-list or catalog migrations drops those tables and their data.

## Database security and data model

The migration enables RLS on every user-facing table. Pool membership and admin checks are database functions, not UI-only checks. Writes to physical copies and loans go through authenticated Postgres functions that validate current membership and row state; no copy write grants are given to the browser. Invitation claiming checks the authenticated JWT email, expiration, and single-use state. Foreign keys ensure owners, holders, and decks belong to the same pool. Each copy row represents one physical card, while `deck_requests` records requested quantities.

The `allocate_copy` function locks the copy row and its matching deck request, then checks active deck membership, matching card ID, and remaining requested count before changing `deck_id`; the operation is atomic. Concurrent attempts serialize on those locks. A separate database trigger prevents reducing a request below copies already allocated. The `copies_audit_*` and `loan_requests_audit` triggers persist lifecycle changes.

## Tests

Lint, unit tests (parser, deck rules, stats, deck codes, auth flows, want list) and the production build:

```sh
npm run lint
npm test
npm run build
```

Database tests apply every migration to a throwaway local PostgreSQL database with a small Supabase auth stub (`tests/db/supabase_stub.sql`), run `tests/db/*.test.sql` (RLS, bulk import, deck validation parity, sharing, want list), then apply every rollback script and the migrations again. They need `psql` and a local server your user can create databases on:

```sh
npm run test:db
```

The database integration test creates temporary users, a temporary pool and temporary catalog cards, and exercises password-recovery tokens (unknown email, valid, reused and bogus tokens), bulk import, deck validation and sharing, want-list access rules, separate authenticated clients (cross-device persistence), non-member RLS/RPC rejection, concurrent duplicate-copy allocation, concurrent requested-quantity allocation, independent owner/holder updates, and confirmed loan handover/return. It uses the service-role key only in a local test process for temporary account setup/cleanup; never configure that key in GitHub Pages or the app:

```sh
SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY \
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_ONLY_SERVICE_ROLE_KEY \
npm run test:integration
```

Use a disposable Supabase project with the migration applied. The script deletes the test pool and temporary accounts in a `finally` block.

## Scope and assumptions

- The pool's owner is its initial admin. Invitations add members only; there is no admin-promotion workflow, invite email delivery, or multi-factor settings. Admins share an invitation ID with the intended email recipient using their normal communication channel.
- Every pool member can collaborate on inventory and decks; members cannot add other members or create invitations. Admin authority is limited to invitations and the admin-only database actions documented above.
- Ownership transfers are explicit but do not require the recipient to approve them. Physical handovers and returns require recipient/owner confirmation respectively. Pool membership cannot be removed from a member while copies or active loans reference them.
- Riftcodex is an external dependency and may rate-limit or change its API. Its current OpenAPI docs describe data used by the card adapter; upstream outages are displayed as errors and are never replaced with sample/mock data. The catalog sync assumes the paginated `GET /cards` listing; adjust `scripts/sync-cards.ts` if Riftcodex changes it.
- The card attributes in `tests/fixtures/testCatalog.ts` (and the SQL seed generated from it) are made up for tests and are not real card data.
- Browser storage may be used internally by Supabase Auth for the signed-in session. Collection data is fetched from Supabase and is not mirrored into local storage.
