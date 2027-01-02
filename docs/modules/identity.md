# Identity: getting back in

The rest of identity is the example module to copy (see `CLAUDE.md`). This page is about recovery.

## How somebody gets back in

| What is lost | Way back |
| --- | --- |
| Password, email can be sent | Link from `/forgot-password`, good 30 minutes, once. The second step is still asked |
| Password, no email | A recovery code on the same page, or an owner or manager sets a new password under People |
| Phone (second step) | A recovery code at sign-in, or an owner or manager turns the second step off under People (only an owner for an owner) |
| Everything, sole owner | `node apps/api/src/cli.ts recover <email>` on the server itself, without internet |

## Decisions

- The link request answers the same for every address. It only says whether this server can send email at all. Requests are counted per address and per internet address.
- Ten recovery codes are made when two-step sign-in is turned on, shown once, and can be made anew under My account (with the password). They are stored keyed with the company's key, so a venue server can check them.
- Every recovery ends all sessions of the person, on every server (`app_user.session_epoch`). It is audited, and people who manage users are told.

## With a server in the venue

- Recovery codes, turning off the second step and the server command work at the venue without internet and travel to the cloud.
- A reset link is only good on the server that made it.

## Open

- The link goes out through the company's own email account (`platform/mail`). A company without one gets nothing, and the page cannot say so without telling which addresses exist: it says "if". A server in a venue holds no email account, so links are asked for in the cloud.
