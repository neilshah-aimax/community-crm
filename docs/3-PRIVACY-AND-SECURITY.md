# Privacy and security

This describes what the software does. It is not legal advice or a certificate. Have a lawyer approve the notice, and have someone independent test the live setup.

## Protections built in
- Separate sign-in for each person, with compulsory two-step codes. Eight wrong tries lock that sign-in for 15 minutes.
- Excel uploads and downloads are for admins only, and each one is recorded. Downloaded files are outside the CRM's protection, so keep them on work devices and delete them after use. Two roles. Only admins can download lists, see what each member has spent in Insights, export, join or erase people, or change settings.
- Phone numbers are hidden until someone presses *Show number*, which is recorded.
- A permanent record of who did what, which the app cannot edit.
- Every message from Razorpay and Interakt is checked for a valid signature. NeoDove has a private address. The member app has a private key.
- Private keys live only in the hosting settings. No card or bank details are ever stored; Razorpay keeps those.
- Strict browser protections, encrypted connections, and database tables closed to public web access.

**The hosting must provide:** encryption at rest and daily backups (choose a paid database plan in Mumbai).

## Privacy law (Digital Personal Data Protection Act)
Most duties for businesses start on **13 May 2027**. How the CRM helps:

| Duty | In the CRM | The company still has to |
|---|---|---|
| Clear notice and consent | Records each yes or no, when, how, and which notice version | Write the notice and show it when asking |
| Use only for the stated reason | Separate permission for WhatsApp and for profile details | Tell the team not to note health details |
| Keep it accurate | Notes fill in details, ask before replacing one, and can be undone | Read what was filled in after each note |
| Withdraw as easily as agree | One button; replying STOP on WhatsApp also works | Offer a contact for requests |
| Access, correction, erasure | Edit, *Download their data*, *Erase* | Answer in time. Erase in Interakt, NeoDove and Razorpay too, as the law allows |
| Keep records of activity | The activity record is kept at least three years | Keep hosting logs for at least one year |
| Report a leak | The record shows who opened or downloaded what | Follow the steps below |
| Don't keep data for ever | Copies of incoming data are deleted after 90 days, and unfinished Excel uploads after one day | Decide how long to keep inactive people, and erase them |

Erasing removes the name and contact details but leaves payment amounts and attendance counts without a name, because accounts must add up. Backups hold erased people until they expire.

## Points the notice should cover (for the lawyer)
What is collected (name, phone, birthday, family, work, interests, attendance, payments, messages); why (run events, suggest better ones, send messages); who handles it (hosting, database, Razorpay, Interakt, NeoDove, and the AI note reader if it is on); how long it is kept; how to see, correct, withdraw or erase; whom to contact; how to complain to the Data Protection Board. Family members' details are personal data too.

## If data may have leaked
1. **Stop it.** Remove the person's access in Setup, Team. Change the affected private keys.
2. **Write down** when you noticed, what was seen, and whose. Health shows the activity record.
3. **Call the lawyer the same day.** Under the 2025 Rules, affected people and the Data Protection Board must be told without delay, with a fuller report to the Board within 72 hours. Other rules, such as CERT-In's, can be shorter.
4. **Tell members plainly**: what happened, what it means for them, what you are doing.
5. Fix the cause and note what changed.
