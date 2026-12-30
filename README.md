# Community CRM

A CRM for a community of people aged 55 and over: leads, members, events, attendance, payments and WhatsApp messages in one place. It is written for a community team, not for technical people.

Every person, event and payment in the demo is invented.

**Live demo:** https://community-crm-demo.vercel.app (no sign-in; it resets every hour)

## The problem

Small community teams run events from several tools at once: payments in one, WhatsApp in another, call notes in a third, attendance in someone's head. Nobody can answer simple questions. Who came last month? Who has stopped coming? Who paid but never got matched to an event?

## Try these

1. **Today** lists what needs doing now, such as attendance to mark and payments nobody could match.
2. **People → any member → write a note.** Type *"Moved to Bandra, loves chess, prefers weekday mornings"*. The profile fills itself in, and your own words are kept.
3. **Insights** shows monthly cohorts, retention, top members and member trends as pie charts.
4. **Payments** shows how a payment from a son's phone is caught and matched to his parent's booking.
5. **Excel** downloads any list as a spreadsheet.

## Product choices

| Choice | Why |
|---|---|
| A person is phone number **plus** name | Couples and families in this age group often share one phone |
| "Going quiet" is judged against each member's own usual gap | Someone who comes monthly is not at risk after three weeks |
| Attendance has reminders that move up to an admin | It was the fact most often missing, and retention depends on it |
| Notes never overwrite a detail without asking | Staff trust a tool that shows what it changed and can undo it |
| No WhatsApp message without recorded permission | India's DPDP Act, and good manners |
| Large text, plain words, few screens | The team is not technical |

## How it is built

Next.js 16, TypeScript and plain SQL on Postgres, with few libraries. Compulsory two-step sign-in, an audit log, encrypted secrets and a strict content security policy. 79 automated tests, plus a check that opens every screen.

The slots for Razorpay, Interakt, NeoDove and a member app are written and tested against simulated messages. They have not been run against live accounts.

The public demo runs on a small in-memory Postgres filled with sample data, and turns itself off as soon as a real database is attached.

| Read this | For |
|---|---|
| [docs/1-SETUP.md](docs/1-SETUP.md) | Running it for real |
| [docs/2-MAINTAIN.md](docs/2-MAINTAIN.md) | Fixing and changing it |
| [docs/3-PRIVACY-AND-SECURITY.md](docs/3-PRIVACY-AND-SECURITY.md) | Protections and privacy law |
| [docs/4-MEMBER-APP-API.md](docs/4-MEMBER-APP-API.md) | Connecting a member app |
| [AGENTS.md](AGENTS.md) | Developers and AI coding assistants |

**Run it on a laptop:** install Node 22.18 or newer, then `npm ci`, `npm run build` and `DEMO_MODE=1 npm start`. Open http://localhost:3000.

## About this project

Designed and directed by Neil Shah, and built with AI coding tools. It grew out of an internship with a 55+ community. No data, branding or accounts from that organisation are included.
