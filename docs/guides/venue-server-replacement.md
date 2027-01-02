# The venue's computer died

You have the cloud. Nothing is restored from the old computer: the cloud has everything it sent. **Keep selling while
you do this** on any phone or computer at your cloud address.

You need: a new computer, the installer (or the program file), and somebody who may manage the account.

| | |
| --- | --- |
| **1.** In the cloud: Settings, Venue servers. The old server shows *Not connected*. | ![](img/replace-1-not-connected-en.png) |
| **2.** Install the new computer (`docs/INSTALL.md`). Leave the cloud address **empty** for now. Then in the cloud press **Move to the cloud** and tick *The computer is lost or broken*. Do this only if it really is: sales it had not sent are then missing. | ![](img/replace-2-computer-lost-en.png) |
| **3.** Press **Connect a server**. Note the code; it works once, for 30 minutes. | ![](img/replace-3-new-code-en.png) |
| **4.** On the new computer type your cloud address and the code. | ![](img/replace-4-type-code-en.png) |
| **5.** Wait until it says it is ready, and sign in. | ![](img/replace-5-ready-en.png) |
| **6.** Settings, Tills and screens: add each till and screen again with a new code. Add printers again if they were on USB. Open a shift and sell. | ![](img/replace-6-screens-en.png) |

Invoices go on with a new beginning (`B1A-…`), so no number is used twice. If the old computer turns up, it may still
send its old sales for 30 days.

## How long it takes

Rehearsed on 2 January 2027 in containers on one machine (`node scripts/venue-replace.ts <image> en|ar [demo]`):

| Part | A company made on the spot | The demo restaurant, weeks of trading (1,632 invoices) |
| --- | --- | --- |
| Loading the program from a file | 7 s | 7 s |
| Installing | 14 s | 14 s |
| Taking the branch back in the cloud | 2 s | 1 s |
| Connecting and copying everything | 6 s | 100 s |
| Signing in and selling | 1 s | 1 s |

**About two to three minutes of the computers' work.** A script did the typing. **Not measured:** a person reading and
typing, pairing the screens, a real mini-PC, the Windows installer, a venue's own internet line (the copy is then as
slow as the line), and a restaurant with years of history.

## Without a cloud

There is nothing to copy from but your copy drive. Install the new computer, then give the installer the drive and the
**recovery key** from your printed sheet (Linux: `./install.sh`, then `./recover.sh /mnt/usb <recovery key>`). Sales
after the last night's copy are gone.

**Before it happens:** print Settings, Health, "If this computer breaks", and keep it away from the computer.
