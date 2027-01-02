# Installing

One computer runs everything: the server, the database and a nightly backup.

| Where | How | Who reaches it |
| --- | --- | --- |
| A Windows mini-PC in the venue | Double click `MubinFlow-Setup-….exe` | Every device on the venue's network, also without internet |
| A Linux computer in the venue | `./install.sh` | The same |
| The same, working together with the cloud | Type the cloud address in the installer, or `./install.sh --cloud https://app.example.com` | The same. Everything also arrives in the cloud |
| A machine on the internet | `./install.sh --domain app.example.com` | Everybody, with https. Point the domain at the machine first |

Give a computer in a venue a fixed address in the router, because tills and printed table codes use it.

The cloud itself, hosted in the UAE with backups to object storage and updates in service hours: `docs/HOSTING.md`.

## Windows

Needs Windows 10 (1809) or 11 or Server 2019, 64-bit, 4 GB of memory, 40 GB of disk. Nothing else has to be installed.

1. Get the installer. The workflow `Installer` builds it and keeps it as an artifact of its run. Nothing is published.
2. Double click it. It asks, all optional: the cloud address, a folder for the copy away from the computer (a USB drive), a name for phones (below), and, for a replacement computer, where the copy is and the old recovery key.
3. It ends by showing the **recovery key**. Write it down and keep it away from the computer.

The installer carries its own Node and PostgreSQL. It makes a scheduled task `MubinFlow` that starts with the computer, before anybody signs in, as the restricted account *Network Service*. It stops the computer from sleeping and lets the local network reach ports 80 and 443. If another program on the computer already uses one of them, the installer takes a free one (8080, 8443, …) and shows the address with it. Records are in `C:\ProgramData\MubinFlow`; uninstalling keeps them. The Start menu has "Back up now" and "Put a backup back".

**Why this and not Docker on Windows.** Docker needs WSL, which needs virtualisation switched on in the computer's firmware, starts only after somebody signs in unless set up by hand, and Docker Desktop needs a paid licence for larger companies. A shop owner cannot repair any of that. A service with its own Node and PostgreSQL has none of these parts. The price is that the Windows version has its own supervisor (`deploy/box`), which is tested on Linux against a real PostgreSQL and on a Windows runner by the workflow.

## Linux

Needs 64-bit Linux and [Docker](https://docs.docker.com/engine/install/).

1. Build the program once: `docker build -f deploy/Dockerfile -t mubinflow .` For computers without internet, save it together with the database: `docker pull postgres:16-bookworm && docker save mubinflow postgres:16-bookworm -o image.tar` (add `caddy:2` for `--domain`). On the computer, `MF_PULL=never ./install.sh` makes sure nothing is looked for outside.
2. Copy the folder `deploy` (and `image.tar`, if used) to the computer.
3. Run `./install.sh` with any of: `--cloud`, `--domain`, `--copy /mnt/usb`, `--https-name … --https-token …`, `--backups`, `--address`, `--port`. It writes `.env` with new secrets, starts everything and says which address to open.
4. **Keep a copy of `.env` away from the computer.** Its `MF_SECRET_KEY` is the recovery key: without it nobody can read the allergies, bank details and two-step sign-in in a backup, or open the copy.

## Printers: installed with the server

The server computer is also the printing computer. Once the restaurant is set up it connects its own bridge (`apps/bridge`), which shows under Settings, Printers and hardware as "This computer": add the printers there. Nothing is typed. On Windows it reaches network, USB and system printers of that computer; with Docker, network printers only. A computer that stops being wanted can be disconnected there and stays so.

Printers on another computer use the bridge's own installer (`deploy/windows/bridge.iss`, workflow `Bridge installer`, or `deploy/bridge/install.sh` on Linux).

## If the computer breaks

Print the sheet **now**: Settings, Health, "If this computer breaks", in English or Arabic. Write the recovery key and where the copy is on it by hand, and keep it away from the computer.

## Encryption

What is encrypted by the product: passwords and other secrets in the database, every backup (on this computer and the copy away from it), and the connection where https is used.

**The database itself is not.** Anybody who takes the computer or its disk can read it, so encrypt the disk under it:

- **Windows:** Settings, Privacy and security, Device encryption; or search for "Manage BitLocker" and turn it on for the drive (Windows Pro). Keep BitLocker's recovery key somewhere else than this computer.
- **Linux in a venue:** choose full-disk encryption (LUKS) when installing the system. It cannot be added later without reinstalling. Somebody must then type the passphrase after a power cut, or set up unlocking by the computer's TPM.
- **At a host (cloud or rented server):** turn on volume encryption for the disk that holds `/var/lib/docker`, then set `MF_DISK_ENCRYPTED=yes` in `.env` and run `./install.sh`. The server cannot see this from inside, so it takes your word.
- **Where the data is:** UAE law expects personal data to stay in the UAE by default. Set `MF_DATA_REGION` in `.env` to the two-letter country of the server (`AE`). Settings, Personal data shows it, and warns when it is missing or different.

Settings, Health warns until the disk is found or said to be encrypted.

## Every day

| To do | Linux | Windows |
| --- | --- | --- |
| Back up now (also each night at 04:30, keeps 14 days) | `./backup.sh` | Start menu, Back up now |
| Put a backup back | `./restore.sh <name>` | Start menu, Put a backup back |
| Restore drill (also by itself, once a month) | `./drill.sh` | `node deploy\box\cli.ts drill --home C:\ProgramData\MubinFlow` from the program folder |
| New version | Copy the new folder `deploy` over the old one, then `./update.sh image.tar` | Run the new installer |
| The owner is locked out: no password, no phone, no recovery codes | `docker compose exec app node apps/api/src/cli.ts recover <email>` | `node deploy\box\cli.ts unlock --home C:\ProgramData\MubinFlow <email>` from the program folder |
| What is wrong | Settings, Health. `docker compose ps`, `docker compose logs --tail 100` | Settings, Health. `C:\ProgramData\MubinFlow\logs` |

Every night the backup is also **put back into a second database** to prove it can be, and copied, encrypted, to the copy folder. Backups are encrypted on this computer too; one made by an earlier version stays as it was until it is deleted by age. Settings, Health shows each result. The owner is told in the app when a backup or copy fails, or when there has been no good backup for a day. A venue's results travel to the cloud, which also raises the alarm when a venue has been silent for a day.

The copy is in `mubinflow-copy/` in that folder, in the format of `openssl enc -aes-256-cbc -pbkdf2`. On Linux, plug a drive back in and restart the computer, so that the backup container sees it again.

The database sorts with ICU `en-US`, which the PostgreSQL in the Docker image and in the Windows installer both have. An installation made before this keeps its old sorting until a backup is put back, which makes the database anew.

## Restore drill

The nightly test shows that a backup opens. The drill shows that it holds **everything**: the backup is put back into a second database beside the running one, and the rows of every table and the totals of sales, VAT, payments, tips, stock and the ledger are compared with what was written down from the very instant the backup was made. It also looks that every stored file is in the backup. Nothing running is touched.

- The dated report is in the backup folder, under `drills`, with what the running database holds now beside it.
- It runs after the first nightly backup and then once a month. Settings, Health shows the last one, and the seller's console shows the cloud's and every venue's.
- A drill that finds a difference alerts the owner. Do not rely on those backups; keep the report and ask for help.
- It needs free space for a second copy of the database, as the nightly test does.

## New versions

A new version is never put in under somebody who is selling.

- **Windows.** The installer only copies the new version beside the old one. Between 05:00 and 07:00, and only when no till has an open shift, it backs up, changes over and checks that the new one answers. If it does not, the database and the version before come back, and the owner is told.
- **Old versions** are removed, keeping the one running, the one before it, and one that waits. The installer does this for what it brought; the service for what it fetched.
- **By itself (off by default).** Windows: pass `/UPDATEURL=<address> /UPDATEKEY=<public key>` to the installer. The address serves a signed description (`node deploy/box/sign-release.ts`, which publishes nothing) of a zipped release; only one signed with that key, and whose content matches, is unpacked, and then it goes in at night as above. Linux: `./install.sh --auto-update <image>` asks cron to run `auto-update.sh` each night.
- **Linux.** `./update.sh` refuses while a till has an open shift, and asks before running between 03:00 and 09:00 is over. It takes the same way back.
- **The cloud first.** Venues may run an older version for a while: rows with columns or tables they do not know are skipped, and what only the cloud knows is kept. This needs every new column to have a default or allow empty, which a test checks. A venue newer than the cloud is refused until the cloud is updated.

## Moving a venue without a cloud into one

Everything comes along: people and their passwords, the menu, sales, invoices with their numbers, the books, guests, photos and documents. One file, encrypted, carried by hand.

1. Close every shift. With the venue's server running:
   - Linux: `docker compose exec app node apps/api/src/cli.ts move-out /data/venue.mfmove`, then `docker compose cp app:/data/venue.mfmove .`
   - Windows, from the program folder: `node deploy\box\cli.ts move-out --home C:\ProgramData\MubinFlow C:\venue.mfmove`
2. It prints the file's password, once. **Switch the venue's server off**: what is sold on it from now on does not move.
3. On the cloud server: `docker compose cp venue.mfmove app:/data/` and `docker compose exec -e MF_MOVE_PASSWORD=<password> app node apps/api/src/cli.ts move-in /data/venue.mfmove`. One unreadable record, a wrong password or a cut file, and nothing is moved.
4. Check in the cloud: sign in (the same email and password), today's report, the last invoice. Then delete both copies of the file.
5. Tills and tablets are paired with the cloud with new codes. To keep selling without internet, install the computer in the venue afresh and connect it as a venue server (Settings, Venue servers); keep the old one's last backup.

Not carried: who is signed in, keys of other software that calls the API (make new ones), the venue's own web address for guests (choose it again), and what was typed and not sent.

## A computer that broke

One page with pictures, for the person in the venue: `docs/guides/venue-server-replacement.md` (Arabic: `.ar.md`).

- **With the cloud** (nothing is restored, the cloud has everything): install the new computer with the cloud address left empty, then in the cloud choose Settings, Venue servers, Move to the cloud, "The computer is lost or broken", connect a server, and type the code on the new computer. Invoices go on with a new prefix.
- **Without a cloud:** install the new computer and give the copy folder and the recovery key: in the Windows installer, or on Linux `./install.sh` and then `./recover.sh /mnt/usb <recovery key>`.

After any restore, invoices go on with a new prefix such as `B1R2701312205-`: sales after the backup may have used the next numbers, and a number may never be used twice.

## Restoring the cloud while venues are live

Nothing a venue still has is lost.

1. Stop the app: `docker compose stop app`.
2. `./restore.sh <backup>`. It runs the step that marks every venue server (`node apps/api/src/cli.ts restored`).
3. Start it. **Leave the venue computers on.** Each one, when it next connects, sends back everything it holds and then takes a new copy. The later version of each record wins.

If the step is forgotten, the cloud notices a venue that is ahead of it and asks the same. A venue the backup does not know, because it was connected after the backup was made, says so under Settings, Venue servers: prepare a server for the branch in the cloud and type the new code on that computer. It keeps its records.

What cannot come back: what was entered in the cloud itself after the backup, and records deleted after the backup, which appear again. With a database service of a cloud provider, run `node apps/api/src/cli.ts restored` after its point-in-time recovery.

## Safe address for phones (https)

Phones allow the camera and "add to home screen" only over https, and accept it without a warning only with a certificate from a public authority, for a name. Guests need none of this: table codes lead to the cloud.

| Way | Warnings on phones | Costs | Without internet | Verdict |
| --- | --- | --- | --- | --- |
| A name under our own domain, the certificate fetched by the cloud | none | one domain for all venues | the same as below | **built; needs the domain** (next part). Nothing to set up in the venue |
| A free name from duckdns.org and a Let's Encrypt certificate | none | nothing | certificate lasts 90 days, renewed with 30 left; the name must still resolve (below) | **built, the default** |
| A name of your own (at Cloudflare) and the same certificate | none | a domain, a few dollars a year | the same | **built, the better option**: your name, not a third party's |
| Our own certificate authority, installed on each phone | until installed, and again on each new phone; impossible for guests | nothing | works | not built: owners cannot do it |
| Names like sslip.io | cannot get a certificate | | | not possible |
| Plain http | camera and installing blocked | nothing | works | what stays available beside https |

**A name from the cloud.** Set two things on the cloud and restart it: `MF_VENUE_DOMAIN` (a domain, or part of one, used for nothing else, such as `venues.example.com`) and `MF_VENUE_DNS_TOKEN` (a Cloudflare API token that may edit the DNS of that zone and no other). Every venue server connected to that cloud then gets a name such as `v1f3a….venues.example.com`, pointed at its address in the venue, and a certificate. The venue makes the private key itself and sends only the request. It renews 30 days before the end, so the certificate outlasts at least a month without internet. Settings, Health on the venue shows the address to type on a phone. Plain `http://` keeps working beside it. Let's Encrypt gives 50 new certificates a week for one domain and a venue needs about six a year, so ask them for more before a few hundred venues.

On Linux, `./install.sh --cloud …` starts the front door that serves this (ports 80 and 443). An installation from before needs `COMPOSE_PROFILES=https-venue`, `MF_LISTEN=127.0.0.1:8080` and `MF_PROXIES=1` in `.env`.

**A name of the venue's own**, without a cloud or without our domain. At duckdns.org sign in, make a name such as `palm-marina`, and copy the token. Give both to the installer (`palm-marina.duckdns.org`). The computer proves the name by a DNS record, so nothing has to reach it from outside, points the name at its own local address, and renews by itself. The certificate and its name appear in public certificate logs.

**Without internet** phones cannot look the name up. Add the name to the router as a local DNS entry for the computer's address, which most routers allow. Some routers refuse public names that point to a local address ("DNS rebinding protection"): allow the name there. Tills and screens can always use the plain `http://` address, which keeps working.

## Reaching it from outside

Nobody should open a port in the venue's router.

| Way | Verdict |
| --- | --- |
| Through the cloud: the venue computer calls out, and the cloud passes requests for the branch on to it | **Default, built.** Same sign-in and rights, nothing to set up beyond connecting the server |
| A tunnel service (Cloudflare Tunnel, Tailscale) | Possible for a venue without a cloud. Another company and account to look after. Not built |
| A forwarded port and a changing address | Exposes the computer to the whole internet. Not supported |

A venue without a cloud is reached inside the venue only.

## A restaurant's own web address

On a machine installed with `--domain`, a restaurant can use its own name for its shop and booking page (Settings, Guest ordering). The certificate is fetched by itself once the name has passed the check. A machine installed before this needs the new `compose.yaml` and `Caddyfile` in its folder, then `docker compose up -d`.

## Cards in Apple Wallet and Google Wallet

A guest can keep a booking or a gift card in the phone's wallet. This needs keys in the seller's name, set in `.env` beside `compose.yaml` (line breaks in a key written as `\n`), then `docker compose up -d`:

| Wallet | Settings |
| --- | --- |
| Apple | `MF_WALLET_APPLE_CERT` and `MF_WALLET_APPLE_KEY` (a pass type certificate and its key), `MF_WALLET_APPLE_WWDR` (Apple's intermediate certificate), `MF_WALLET_APPLE_PASS_TYPE`, `MF_WALLET_APPLE_TEAM` |
| Google | `MF_WALLET_GOOGLE_ISSUER`, `MF_WALLET_GOOGLE_EMAIL` and `MF_WALLET_GOOGLE_KEY` (the wallet issuer and its service account) |

Until they are set, a live system offers no wallet buttons.

## Safety

- The app runs without administrator rights. On Linux its file system is read-only and it never knows the password of the database's owner.
- The database answers only on the computer itself.
- On Linux the backup folder is closed to other accounts on the computer, and on Windows the whole data folder is. Backups on a disk elsewhere hold guests, staff and sales: keep them locked away.
- `deploy/test.sh <image>` installs with Docker, backs up, copies, loses the computer, recovers, and updates well and badly. CI runs it on every change. The workflow `Installer` does the Windows part.
