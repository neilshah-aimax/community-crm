# For developers and AI coding assistants

Next.js 16 (App Router, server components, server actions), TypeScript, plain SQL on Postgres. No ORM and few libraries, on purpose. Users are non-technical community staff: keep screens simple, large and in plain words.

**Before you finish any change:** `npm run check` (types, tests, build, opens every screen). Add a test for each bug fixed.

## Map
- `lib/rules.ts` pure business rules. `lib/settings.ts` what admins can change, and defaults.
- `lib/bookings.ts`, `lib/people.ts` core operations. `lib/connectors/*` outside services.
- `lib/inbound.ts` everything received (saved once, replayable). `lib/outbox.ts` everything sent (saved first, retried). `lib/tick.ts` the reminder clock.
- `lib/demo.ts` the public demo. It runs only when no database is attached. Buttons that take in real data or change sign-ins are switched off there by name.
- `lib/insights.ts` cohort and retention sums. `lib/insights-data.ts` their SQL. Money is always `amount - refunded`.
- `lib/note-reader.ts` reads free text with rules; `lib/connectors/note-ai.ts` optional AI; `lib/notes.ts` saves, fills in, accepts and undoes. A note's own words are never changed.
- `lib/sheet-format.ts` upload columns. `lib/import.ts` reads, plans and applies an upload; preview and apply share `plan()`. `lib/export.ts` downloads.
- `app/actions.ts` one function per button, wrapped by `act(role, name, fn)`. `lib/messages.ts` the wording. `app/api/v1` the member app API.

## Rules to keep
0. A person is **phone + name** (`upsertPerson`). Never look someone up by phone alone; use `onPhone()` and `pickByName()`.
1. Every page calls `requireStaff()` and every action uses `act()`. Admin-only work says `'admin'`.
2. SQL values always go in as `$1` parameters. Money is integer paise. Format times with the helpers in `components/ui.tsx` (India time).
3. Inside `tx(async run => ...)` use only `run`, never the global `q`: the built-in database would wait for ever.
4. Never call an outside service inside a transaction. Use `enqueue()`.
5. Never message anyone without a WhatsApp permission. Never retry a WhatsApp send that might have worked. Never contact sample people.
6. Record anything sensitive with `audit()`, without personal details. Never log names, phones, emails or keys.
7. Never edit an existing file in `db/migrations`; add the next number. New tables need `enable row level security`. Add new personal data to `exportPerson` and `erasePerson`.
8. Private keys come from environment variables and are listed in `.env.example`.
9. `TEST_DATABASE_URL` points tests at a real Postgres and **wipes it**. Never use a live address.
