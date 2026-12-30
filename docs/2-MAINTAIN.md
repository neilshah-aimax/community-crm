# Looking after it

## Every week (5 minutes)
Open **Health**. If it says *Everything is working*, you are done.

## Something looks wrong
1. Open **Health**. Problems are listed in plain words with a reference like `A1B2C3`.
2. *Came in but could not be used* or *Could not be sent*: read the reason, fix it, press **Try again**. Payment links retry on their own.
3. *Problems in the app*: press **Copy report** and give it to a developer or an AI coding assistant together with this repository. Reports leave out names, numbers and emails.
4. If a change you just made broke it, go back in one click: Vercel, Deployments, pick the last good one, *Promote* (or *Rollback*). Your data is not touched.

| What you see | Usual cause |
|---|---|
| Reminder clock is late | `CRON_SECRET` missing, or the hosting is not on the Pro plan |
| No payments arriving | The webhook secret differs between Razorpay and the hosting settings, or test and live keys are mixed |
| WhatsApp messages fail | The template code name or number of blanks does not match Interakt |
| Leads missing | NeoDove names need updating. See *What came in* on Health |
| Nobody can sign in | A developer runs `npm run reset-access -- person@company.in` with the live settings |

## Changes that need no developer
All in **Setup**: event types, areas, sources, message wording, churn rules, NeoDove names, staff access, memberships, and each connection's on/off switch.

## Changes that need one
Small ones are quick, because each kind of change has one home:

| To change | File |
|---|---|
| Colours | `app/theme.css` |
| Words shown after pressing a button | `lib/messages.ts` |
| How stages, churn risk or member prices are worked out | `lib/rules.ts` |
| Details on the Member trends screen | `lib/trends.ts`. One line adds a new one to split or filter by |
| Retention and cohort sums | `lib/insights.ts` (tested), with the data fetched in `lib/insights-data.ts` |
| Columns allowed in an Excel upload, and their help text | `lib/sheet-format.ts` (updates the template, the help and the checks together) |
| How notes are read | `lib/note-reader.ts`. Add the note it got wrong to `tests/notes.test.ts` first |
| Excel downloads | `lib/export.ts` |
| A screen | `app/(app)/...` (folders match the web address) |
| What a button does | `app/actions.ts` |
| Razorpay, Interakt, NeoDove or member app | `lib/connectors/` |
| A new detail to store | a new file in `db/migrations/` |

**Safe way to make a change:** ask for it on a separate branch, let the *Check* on GitHub turn green, look at it running on a laptop with sample data (`npm run dev`), then merge. Merging puts it live.

Never paste real member data or private keys into an AI assistant.

## Every three months
Ask a developer to update the libraries (`npm update`, then `npm run check`), review who has access, and practise restoring a backup.
