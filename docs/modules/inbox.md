# Inbox

Calls, WhatsApp, text messages and everything the system sends, one conversation per phone number (`modules/inbox`).
Screens: `/inbox`, `/settings/messages`, and the call window on every screen of whoever has `inbox.calls`.

## How it works

- Whether a conversation is done, put off or unread is worked out from times (`domain/thread.ts`). A guest who writes again brings it back, and two servers cannot disagree.
- Sending is a queue. A message is marked `sending` before it leaves, so it never leaves twice. One that got no answer is shown as failed and a person decides. Only the cloud sends, or a venue that has no cloud.
- The same event twice writes one message: the id comes from what it is about.
- WhatsApp: free text for 24 hours after the guest last wrote, after that only a template Meta approved. Templates are looked for under `booking_confirmed`, `table_ready` and so on (editable). Their values are numbered in the order the places appear; the wording screen shows the text to submit.
- A sign-in code is kept sealed and shown as dots.
- Chat booking is off until switched on. It asks day, number of people, then time (free times depend on the number), with buttons, in the guest's language. Anything it does not understand goes to a person. It stays quiet while a colleague is writing.
- Offers (campaigns of the guests module) go out in the allowed hours, by SMS from `AD-<sender>`, never to the do-not-call list. A guest who writes STOP is put on the list.
- A message from a guest can be kept as feedback, where the guests module follows it up.
- A guest's receipt link is the text `receipt` (template name `receipt`).
- Other modules: `sendSignInCode(ctx, { phone, code, language })`, `sendReceiptLink(ctx, { phone, link, language, key })`, `canMessageGuests(ctx)` and `deliverOutbox(services)` from `index.ts`.

## Connecting

- WhatsApp: phone number ID, access token, app secret. Then enter the shown address and verify token in Meta and subscribe to `messages`.
- SMS: any provider that takes `POST {from, to, text}` with a bearer token over https and answers `{id}`. Others need an adapter in `infrastructure/providers.ts`.
- Phone systems post to `/api/inbox/phone/<line>`. The secret is shown once.
  - Any system: headers `x-mf-timestamp` (Unix seconds, 5 minutes of leeway) and `x-mf-signature: sha256=<hex HMAC-SHA256 of "timestamp.body">`. Body `{ callId, from, event: ringing|answered|ended|missed, at?, durationSeconds?, recordingUrl? }`.
  - 3CX: header `x-mf-key: <secret>`, body `{ number, type: Ringing|Inbound|Missed|Notanswered, startTime?, durationSeconds?, callId?, recordingUrl? }`, as a CRM template would send it.
  - Yeastar: `x-signature` (base64 HMAC-SHA256 of the body), call state events (type 30011).
- A recording's address is kept only when the branch switches that on.
- An address somebody outside typed or answered with (the SMS gateway, Meta's file links) is called only through `platform/outside.ts`: https, public addresses only, checked as the socket connects, no redirects, limits on time and size. Other packages use the same.
- The practice provider `test` exists only outside production. A saved one counts as not connected on a live system.
- A caller ID box on an ordinary line: add it as "Caller ID box on the phone line", then on the venue computer `node src/main.ts --caller-id <port> --caller-url <address> --caller-key <secret>` (the bridge keeps these). The bridge posts each `NMBR=` line the box writes; the server reads it (`infrastructure/phone-lines.ts`). The box only says that somebody rings. **No real box was tried**; boxes that speak another way need another adapter.

## With a server in the venue

- Conversations travel both ways. The venue writes, the cloud sends and reports back.
- WhatsApp and SMS keys never reach the venue computer, and are changed in the cloud: the venue's settings page says so and links there. Phone systems, wording, replies and the do-not-call list are on both.
- A phone system in the building can post to the venue server, so calls show without internet.

## Open

- Never tried against the real services: Meta, an SMS provider, 3CX, Yeastar. Each is built from its public format and tested with signed examples.
- No email sender, so email campaigns are marked failed.
- The menu can be sent as a link the branch enters. Staff cannot send pictures or files.
- Voice messages and videos from guests are not kept.
- Guests are not asked for feedback by message after a visit.
- WhatsApp ordering, address history and routing a call to another branch are not built.
- "Order ready" goes only when a guest is on the order.
- Booking by chat is tested against the database, not in a browser (there is no guest's phone to drive).
- A forgotten guest's messages are deleted, but the files of pictures they sent stay stored.

## The assistant on the telephone

`application/assistant.ts`, reached through a telephone service (`infrastructure/voice/services`, Twilio only). It is a fixed exchange: language, day, people, time, yes. No model is asked, so it has nothing to make up. It says first that it is a machine; 0 or a word for a person passes the caller on, so does anything about an allergy, and so does a second answer it cannot read. A passed caller is flagged in the inbox. Keys are in `inbox.assistant`, in the cloud only.

Never tried on a real call. To check first: how well Arabic speech is recognised, and whether a UAE number can be had. It takes bookings only: it does not change or cancel one, and takes the caller's number as the name.

## The assistant a person who works here asks (E39)

`application/owner-assistant.ts`. A person links their own WhatsApp number from Account: a code, sent from that phone within 10 minutes. From then on their messages are theirs, not a guest's: none is kept in the conversations. Questions are answered by the reports (`insights.ask`), and "set latte to 18" or "raise latte by 1" changes the usual price after a yes. Both run as that person, with their rights and the account's limits as for a screen; "sign out everywhere", a new password or leaving ends the link. Words are read by fixed patterns, not a model. While linked, that number cannot book as a guest.
