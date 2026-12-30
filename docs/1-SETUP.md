# Setting up

Use company email accounts for every step. Allow half a day. Menu names on other sites may change; look for the closest match.

## 1. Put it online

1. **Code (GitHub).** With a company email, create a GitHub *organisation*, then a **private** repository. Upload everything in this folder, including the hidden `.github` folder. In the repository's settings, protect the main branch so the *Check* must pass.
2. **Database (Supabase, or any Postgres 15+).** Create an organisation and a project in the **Mumbai (ap-south-1)** region. Use a paid plan: free projects pause when idle and have no automatic backups. From *Connect*, copy the **transaction pooler** address. From the database settings, download the SSL certificate.
3. **Hosting (Vercel).** Create a team, choose *Add new project* and pick the repository. A company needs the Pro plan; the free plan is for personal use and runs timers only once a day. On Pro, change the schedule in `vercel.json` to `*/15 * * * *` so reminders go out on time. Add these under *Environment Variables* before the first deploy:

| Name | Value |
|---|---|
| `DATABASE_URL` | The pooler address, with the database password in it |
| `DATABASE_CA` | The full text of the certificate |
| `APP_SECRET`, `CRON_SECRET` | Two different long random texts (a password manager can make them) |
| `SETUP_KEY` | Any strong password, used once |
| `APP_URL` | The address people will use, such as `https://crm.example.com` |

4. Deploy. The database tables are created by themselves.
5. Open the address. Create the first admin with the setup key, then scan the two-step picture. Delete `SETUP_KEY` from the hosting settings.
6. Optional: press *Add sample data*, let the team explore, then remove it in **Setup** before any real person goes in.

## 2. Connect the tools

Do one at a time. For each: add its keys in the hosting settings, **redeploy**, open **Setup**, copy the address shown there into the tool, then press *Turn on*.

### Razorpay
1. Start in Razorpay **test mode**. Create API keys: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`.
2. Invent a webhook secret, save it as `RAZORPAY_WEBHOOK_SECRET`, and add a webhook with the address from Setup and the same secret. Choose the events `payment.captured`, `payment_link.paid` and `refund.processed`.
3. Create a small event, book yourself, pay the link, and check the booking turns to *Paid*.
4. Swap in the live keys and make a live webhook.

If you prefer one Razorpay page for a whole event, put the event's code (like `WA-7KQ2M`) in the page description. Ask for `attendee_name` and `attendee_phone` on that page if you can. **Test one payment first:** if the code does not come through, payments wait on the Payments screen to be matched by hand.

### Interakt
1. Check that your plan includes the API, and webhooks for incoming messages.
2. `INTERAKT_API_KEY` is in Interakt's developer settings. Invent `INTERAKT_WEBHOOK_SECRET` and enter it with the webhook address.
3. Create each message as a template in Interakt, wait for approval, and paste its code name in **Setup, Message wording**. For attendance reminders on WhatsApp, do this for *To staff: mark attendance* and add each staff member's number.
4. Send one message to a colleague before using it with members.

Only messages from that day on are recorded. Chats on personal phones are not. *Open Interakt* on a profile goes to the Interakt inbox, where you search by phone number. Interakt does not publish a link to one person's chat; if you find one, add it in Setup, Interakt.

### NeoDove
1. Invent `NEODOVE_WEBHOOK_KEY` (24+ characters). In NeoDove, open Integrations, Webhook; add the address with your key at the end; choose *Lead Create* and *Lead Dispose*.
2. Add a test lead in NeoDove. NeoDove does not publish the exact names of the details it sends. If the lead does not appear, open **Health**, press *See what came in*, copy the right names into **Setup, NeoDove**, and press *Try again*.

### AI note reader (optional)
Notes already fill in the profile using simple English rules inside the CRM. An AI reader understands Hindi and mixed notes, and longer sentences. To add it, get a Sarvam API key, save it as `NOTE_AI_KEY`, redeploy, and turn it on in Setup. Any service with an OpenAI-style chat address works too (`NOTE_AI_URL`, `NOTE_AI_MODEL`). Names, numbers and emails are removed first, but the rest of the note leaves the CRM, so name the service in the privacy notice. Try it on ten real-style notes before relying on it.

### Member app
Give the app's developers [4-MEMBER-APP-API.md](4-MEMBER-APP-API.md) and, privately, `MEMBER_APP_API_KEY`.

## 3. Bring in existing people and past events
Open the **Excel** screen (admins only). It shows the exact format, and has a template to download with a sheet that explains every column. You can also upload a sheet you already have (.xlsx or .csv) and match its columns on screen.

1. **People:** one row each. Name and phone are needed on every row, because together they identify a member. A couple can share one phone. Small differences (*Asha* and *Asha Rao* on the same phone) are treated as one person.
2. **Past events:** one row for each person at each event, with what they paid. This matters: without it everybody looks like a new lead, and retention and top members start empty.
3. Press *Check this file*. You see what will be added, what will be skipped and why. Nothing is saved until you confirm.
4. Fix skipped rows in Excel and upload the same file again. Nothing is brought in twice.
5. Open **People, Check possible doubles** afterwards.

Try a small file first. Take a database backup before a very large one: an upload cannot be undone with one button.
