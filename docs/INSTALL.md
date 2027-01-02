# Installing

One computer runs everything: the server, the database and a nightly backup. Two kinds of place:

| Where | Command | Who reaches it |
| --- | --- | --- |
| A small computer in the venue | `./install.sh` | Every device on the venue's network, also without internet |
| The same, working together with the cloud | `./install.sh --cloud https://app.example.com` | The same. Everything also arrives in the cloud |
| A machine on the internet | `./install.sh --domain app.example.com` | Everybody, with https. Point the domain at the machine first |

Needs: 64-bit Linux, 4 GB of memory, 40 GB of disk, [Docker](https://docs.docker.com/engine/install/). Give a computer in a venue a fixed address in the router, because tills and printed table codes use it.

## Steps

1. Build the program once: `docker build -f deploy/Dockerfile -t mubinflow .` Then `docker save mubinflow -o image.tar`, for computers without a registry.
2. Copy the folder `deploy` (and `image.tar`, if used) to the computer.
3. Run the command from the table. It writes `.env` with new secrets, starts everything and says which address to open.
4. **Keep a copy of `.env` and of the backups on another device.** Without `MF_SECRET_KEY` nobody can read the allergies, bank details and two-step sign-in in a backup. `--backups /mnt/usb` writes the backups to another disk straight away.

## Every day

| To do | Command |
| --- | --- |
| Back up now (also runs each night at 04:30, keeps 14 days) | `./backup.sh` |
| Put a backup back | `./restore.sh <name>` |
| New version. Backs up first, and a version that cannot start leaves the old one running | `./update.sh image.tar` or `./update.sh <image>` |
| What is wrong | `docker compose ps`, `docker compose logs --tail 100` |

**A lost computer.** With the cloud: install on a new one, then in the cloud choose Settings, Venue servers, "The computer is lost or broken" and connect the new one. Nothing needs restoring, and `restore.sh` refuses. Without the cloud: copy the folder with its `.env` and backups to the new computer, run `./install.sh`, then `./restore.sh <name>`.

After restoring, invoices go on with a new prefix such as `B1R2701312205-`. Sales made after the backup may have used the next numbers, and a number may never be used twice.

## A restaurant's own web address

On a machine installed with `--domain`, a restaurant can use its own name for its shop and booking page (Settings, Guest ordering). The certificate is fetched by itself once the name has passed the check. A machine installed before this needs the new `compose.yaml` and `Caddyfile` in its folder, then `docker compose up -d`.

## Safety

- The app runs without root rights, on a read-only file system, and does not know the password of the database's owner. Only the update step does.
- The database is not reachable from the network.
- The backup folder is closed to other accounts on the computer. Copies on a USB disk or elsewhere hold guests, staff and sales: keep them locked away.
- `deploy/test.sh <image>` installs, signs up, backs up, loses the computer, restores and updates. CI runs it on every change.

## Open

- Windows without Docker: no installer yet.
- In a venue the address is plain http. Browsers then allow no camera, no home-screen app and no direct printer access.
- After putting back a backup of the **cloud**, venue servers know more than the cloud does. They must be connected again, and sales they had already sent after the backup are not sent a second time.
- A failed backup is only written to the log. The owner is not told yet.
