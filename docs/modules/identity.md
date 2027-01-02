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

## Cards and wristbands

A manager adds one under Settings, People, by tapping it on a reader that types (USB or Bluetooth "keyboard" readers) or, on Android Chrome over https, by holding it to the device (Web NFC). The same way signs in on a paired till. Only a fingerprint of the number is kept (`identity.sign_in_card`), and it reaches venue servers.

A card session holds only what floor staff hold (`CARD_GIVES` in `platform/actor.ts`): a card can be lent or copied, so a manager who signs in with one is still asked for their PIN for a manager's act. That also drops any extra right a custom role gave. Some readers send the number in another form than Web NFC does: add the card with the kind of reader it will be used on. No real reader or card was tried.

## Open

- The link goes out through the company's own email account (`platform/mail`). A company without one gets nothing, and the page cannot say so without telling which addresses exist: it says "if". A server in a venue holds no email account, so links are asked for in the cloud.

## Approving from a phone

Beside the PIN pad, "Ask a manager on their phone" sends the question to everybody who holds the permission (notice and phone notice), who answers on `/approvals`. It waits 5 minutes; a yes is handed to the one who asked, once, and lasts 2 minutes, as the PIN's does. Nobody approves their own. The question and its answer travel between a venue server and the cloud, so a manager away from the venue can answer. With the line down the button is not offered.

## How far back a person may look

Settings, People. A number of days; empty means no limit, and whoever may manage the company is never limited. Every GET with a date in its question (`from`, `to`, `date`, `day`, `month`, `year`) that reaches further back is refused (`history_limit`), and a list that would start at the beginning starts at the limit (`platform/history-limit.ts`). A list with no date of its own is not limited.


## Take it back (E100)

`platform/setting-history.ts` lists the settings a person changes on screens. Each change through `ctx.saveSetting` in a request is written to `platform.setting_change` with the right it needed. Activity shows the last day of them; taking one back needs that right and works on the newest standing change only. Law and money settings are refused once a sale, payment or payroll has followed, and in the cloud for a branch with its own server. Settings kept in their own tables (charges, branch details, alert rules, roles) are not covered.
