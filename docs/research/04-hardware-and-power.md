# Hardware, power and internet

Behind the page a venue reads (`/print/equipment`, linked from the equipment step of the setup guide; texts in
`apps/web/src/shared/i18n/locales/equipment`, who needs what in `apps/web/src/features/setup/equipment.ts`). The list of
devices lives there and nowhere else.

**No device has been tried.** Everything below about a device is what the software asks of it.

## Where the requirements come from

| Requirement | Source in this repository |
| --- | --- |
| Printers and label printers must take ESC/POS; 80 mm (576 dots) or 58 mm (384 dots); network port 9100, USB, serial or the computer's printer list | `docs/modules/devices.md`, `packages/contracts/src/devices`, `apps/bridge/src/printer.ts` |
| Drawer opens through the printer | `docs/modules/devices.md` |
| Scale sends text lines at 9600 baud, 8 data bits, no parity | `apps/bridge/src/scale.ts` |
| Scanner types like a keyboard | `docs/modules/devices.md` |
| Venue server: Windows 10 1809 or newer, or Linux with Docker; 4 GB, 40 GB | `docs/INSTALL.md` |
| A venue server keeps selling without internet; without one a till only keeps its open order | `docs/modules/sync.md`, `docs/modules/payments.md`, `docs/modules/devices.md` |
| Only desktop Chrome is tested | `playwright.config.ts` |

## Our advice, not a standard

- UPS rated for at least 1.5 times the added watts of what hangs on it, and 30 minutes at that load.
- A monthly try of the second internet line.

No official UAE requirement for either was looked for.

## Models, suppliers and prices

None are published. Checked on 2 January 2027: the makers' own sites (epson.eu, starmicronics.com, tp-link.com, se.com)
could not be opened from the build session, so no model could be confirmed from its maker's page. Search results alone
showed why that matters: Star's sheet for the TSP143IV lists its own command sets and not ESC/POS, and shops disagree
about the watts of a common APC UPS. No dated UAE price source was opened either.

## Open

- Try one printer, drawer, scanner, scale and card terminal on real hardware, then name what worked.
- Confirm models on the makers' pages from a machine that can open them.
