// The one description of what an uploaded sheet may contain. The app's help, the Excel template, the column
// matching and the checks all come from this list, so they can never disagree.
export type Kind = 'people' | 'history'
export type Column = { key: string; name: string; must?: boolean; what: string; example: string; also?: string }
export const FORMAT: Record<Kind, { sheet: string; title: string; about: string; columns: Column[] }> = {
  people: {
    sheet: 'People', title: 'People', about: 'One row for each person: leads and members.',
    columns: [
      { key: 'name', name: 'Name', must: true, what: 'First name and surname', example: 'Asha Rao', also: 'full name, member name, customer name, lead name, member' },
      { key: 'phone', name: 'Phone', must: true, what: '10-digit mobile. Couples may share one. Other countries start with +', example: '98765 43210', also: 'mobile, mobile number, phone number, contact, contact number, whatsapp number, whatsapp, phone no, mobile no' },
      { key: 'email', name: 'Email', what: 'Email address', example: 'asha@example.in', also: 'email id, e-mail, mail' },
      { key: 'area', name: 'Area', what: 'Where they live', example: 'Bandra', also: 'location, locality, city' },
      { key: 'language', name: 'Language', what: 'Language they prefer', example: 'Hindi' },
      { key: 'source', name: 'Source', what: 'How they found the community', example: 'Instagram ad', also: 'lead source, how they found us, campaign' },
      { key: 'added', name: 'Added on', what: 'Date they first contacted you. Blank means today', example: '14/03/2026', also: 'joined on, join date, joining date, created on, lead date, date added, registered on' },
      { key: 'whatsapp_ok', name: 'WhatsApp OK', what: 'yes only if they agreed to WhatsApp messages', example: 'yes', also: 'whatsapp permission, whatsapp consent' },
      { key: 'profile_ok', name: 'Profile OK', what: 'yes only if they agreed that you keep the five details below', example: 'yes', also: 'profile permission, profile consent' },
      { key: 'birthday', name: 'Birthday', what: 'Date of birth. Kept only with Profile OK', example: '30/04/1962', also: 'birth date, date of birth, dob' },
      { key: 'work', name: 'Work', what: 'Working or not. Kept only with Profile OK', example: 'Retired', also: 'work status, occupation, profession' },
      { key: 'family', name: 'Family', what: 'Anything on family. Kept only with Profile OK', example: 'Daughter in Pune', also: 'family details, family note' },
      { key: 'interests', name: 'Interests', what: 'What they enjoy. Kept only with Profile OK', example: 'Carrom, singing', also: 'hobbies, likes' },
      { key: 'availability', name: 'Suits them', what: 'Days and times that suit them. Kept only with Profile OK', example: 'Weekday mornings', also: 'availability, best time, preferred time' },
    ],
  },
  history: {
    sheet: 'Past events', title: 'Past events', about: 'One row for each person at each event. Someone who came to five events has five rows.',
    columns: [
      { key: 'name', name: 'Name', must: true, what: 'The person who came', example: 'Asha Rao', also: 'full name, member name, customer name, attendee, attendee name, participant, member' },
      { key: 'phone', name: 'Phone', must: true, what: '10-digit mobile', example: '98765 43210', also: 'mobile, mobile number, phone number, contact, contact number, whatsapp number, phone no, mobile no' },
      { key: 'event', name: 'Event', must: true, what: 'Name of the event, written the same way on every row', example: 'Chair yoga', also: 'event name, activity, event title, title' },
      { key: 'date', name: 'Date', must: true, what: 'Date of the event', example: '02/10/2026', also: 'event date, date of event, activity date' },
      { key: 'time', name: 'Time', what: 'Start time. Blank means 10 am', example: '6:30 PM', also: 'event time, start time' },
      { key: 'type', name: 'Type', what: 'Type of event, as in Setup, Lists', example: 'Wellness', also: 'event type, category' },
      { key: 'area', name: 'Area', what: 'Where it was held', example: 'Bandra', also: 'location, venue area' },
      { key: 'amount', name: 'Amount', what: 'Rupees this person paid. Blank or 0 means nothing', example: '300', also: 'amount paid, paid, price, fee, amount (rs), amount (inr)' },
      { key: 'attended', name: 'Attended', what: 'yes or no. Blank means they came', example: 'yes', also: 'came, present, attendance, status' },
      { key: 'paid_on', name: 'Paid on', what: 'Date of payment. Blank means the event date', example: '28/09/2026', also: 'payment date, date of payment' },
      { key: 'payment_id', name: 'Payment ID', what: 'Razorpay payment ID, if you have it', example: 'pay_Nx12Ab34', also: 'razorpay id, razorpay payment id, transaction id' },
    ],
  },
}
export const TIPS = [
  'Put the column names in the first row and start the data in the second. The order does not matter, and extra columns are ignored.',
  'Write dates as day/month/year, such as 02/10/2026 for 2 October.',
  'Name and phone together identify each person. Small differences, like Asha and Asha Rao on the same phone, count as one person.',
  'Use one row for one thing. Remove total rows, merged cells and coloured headings between rows.',
  'Up to 10,000 rows and 4 MB in one file. Split a bigger file into parts.',
]
