# Member app API

For the developers of the member app. Base address: `https://<crm-address>/api/v1`

- Call it **only from your server**, never from the phone. Send `Authorization: Bearer <MEMBER_APP_API_KEY>`.
- JSON in and out. Money is in **paise**. Times are ISO 8601 in UTC. Limit: 600 calls a minute.
- Errors look like `{"error":{"code":"event_not_open","message":"..."}}`. Codes: 401 wrong key, 404 `not_found`, 409 `event_not_open`, `event_started` or `phone_taken`, 422 `invalid`, 429 `too_many`, 503 `switched_off`, 500 `server_error`.

| Call | What it does |
|---|---|
| `GET /events` | Upcoming events open for booking, with price and places left (sample events are left out) |
| `PUT /members/{your_member_id}` | Creates or links a member. **Verify the phone with a one-time code first** |
| `GET /members/{your_member_id}` | Name, membership, and bookings with payment status |
| `POST /bookings` | Books a place. Safe to repeat: returns the same booking |
| `POST /bookings/{booking_id}/cancel` | Cancels. The next person on the waiting list moves up |

```http
PUT /members/u_123
{"name":"Asha Rao","phone":"+919876500000","phone_verified":true,"email":"a@example.in",
 "whatsapp_consent":true,"profile_consent":false,"notice_version":"v1"}

POST /bookings
{"member_id":"u_123","event_id":"<event id>"}

201 {"booking":{"id":"...","status":"booked","price_in_paise":30000,"payment_status":"unpaid",
     "payment_url":"https://rzp.io/...", ...}}
```

`status` is `booked`, `waitlist` or `cancelled`. `payment_status` is `unpaid`, `paid`, `free`, `membership` or `refunded`. If `payment_url` is null while unpaid, the link is still being made: read the member again shortly. A member is identified by phone **and** name, so a couple can have two accounts on one phone; send the name the member typed. If that same person is already linked to another account, you get `phone_taken`, and support should resolve it. `member_price` is true when a membership discount was used. The price is always worked out by the CRM, including member discounts.

## Being told about changes
Set `MEMBER_APP_WEBHOOK_URL` and the CRM will POST `{"type":"...","data":{...}}`:
`booking.paid`, `booking.cancelled`, `booking.confirmed_from_waitlist` (with `booking_id`), `event.changed`, `event.cancelled` (with `event_id`).

Check each one: `x-crm-signature` must equal `sha256=` + HMAC-SHA256 of `<x-crm-timestamp>.<raw body>` using the API key, and the timestamp should be under five minutes old. Reply 200 within ten seconds. A call may repeat, so handle it twice without harm.
