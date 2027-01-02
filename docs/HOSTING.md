# Hosting the cloud in the UAE

Everything for the day the owner picks a host. Nothing has been created in any cloud, and nothing here was tried on
one: it was tried on one Linux machine with Docker, with a stand-in for the object storage.

## Pick a host

The product needs one Linux virtual machine with Docker, a disk, a public address, and object storage in the same
country. The research found no blanket rule that data must stay in the UAE, but transfers abroad have conditions
(`docs/research/02`, P6). We keep everything in the UAE.

| Host | Machine | Backups | Read this first |
| --- | --- | --- | --- |
| **Azure, UAE North (Dubai)**, suggested first | Standard_D4s_v5 | Azure Blob does **not** speak S3, which `ship.ts` does. Use an S3-compatible store of a UAE provider | Also a different company for the copy, which is safer |
| A UAE provider (AEserver, BlessHost, Serverspace and others) | Their 4 vCPU, 16 GB plan | Bamboozle sells S3-compatible storage in Dubai | None was tried. Ask how a disk failure and a site failure are covered |
| AWS, `me-central-1` | m7g or m7i | S3 | **Do not choose before checking the AWS Health Dashboard.** Third-party reports say the region was damaged on 1 March 2026 and was still impaired in autumn, with data lost in one zone and AWS advising customers to move out. We could not open AWS's own pages to confirm it |

Reports used: [status.ctrl-alt.co](https://status.ctrl-alt.co/incidents/01KJMTYZ22258HD1K7Z59TPZ10),
[isdown.app](https://isdown.app/status/aws/incidents/544429-increased-error-rates-uae),
[hiymah.com](https://hiymah.com/insights/aws-uae-region/). For Azure UAE North we found no report of damage; a short
incident across many regions around 30 September 2026 included it
([isdown.app](https://isdown.app/status/azure/uae-north)).

**The lesson of that spring, whoever you choose:** a copy of the backups must live somewhere that does not fail with
the server. "Same country" and "survives a disaster" pull against each other; a second provider in another city of the
UAE serves both.

Use an x86 machine. The image was only built and tried on x86.

## Set it up

1. Create the machine (Ubuntu 24.04), with **disk encryption at the host switched on**, and install
   [Docker](https://docs.docker.com/engine/install/). Open ports 80 and 443 to everybody and 22 to yourself only.
2. Point the domain at it: an A record, `app.example.com`.
3. Create the bucket (below) and a key for it.
4. Build the program once and carry it over, as `docs/INSTALL.md` says for Linux, with the folder `deploy`.
5. In the folder `deploy`:

   ```bash
   export MF_S3_ENDPOINT=https://… MF_S3_REGION=… MF_S3_BUCKET=… MF_S3_ACCESS_KEY=… MF_S3_SECRET_KEY=…
   ./hosting/setup.sh --domain app.example.com --image mubinflow
   ```

6. Make your console account with the command it prints. Then, in `.env`, set `MF_DISK_ENCRYPTED=yes` and run
   `docker compose up -d`.
7. **Copy `.env` somewhere safe, away from the host.** Without `MF_SECRET_KEY` no backup can be opened.

**Certificates** are fetched and renewed by themselves (Caddy, Let's Encrypt): for your domain, and for each
restaurant's own web address once it passes the check. For names and certificates for venue servers, also export
`MF_VENUE_DOMAIN` and `MF_VENUE_DNS_TOKEN` before `setup.sh` (`docs/INSTALL.md`, "A name from the cloud").

## Backups in the bucket

Each night the server makes an encrypted dump and **puts it back into a second database to prove it opens**. The
service `ship` then sends it, with the stored files, to the bucket, and Settings, Health shows whether that worked.
A file is sent once and never changed or removed from the server.

Settings of the bucket, made at the provider:

- **Private.** No public reading of any kind.
- **A key that may put, read and list, and not delete.** A stolen server then cannot remove the backups. Where the
  provider offers versioning or an object lock, switch it on.
- **Remove old dumps after 35 days**, by a rule on names that start `mubinflow-` (after your prefix). **Never a rule on
  `files/`**: a file is sent once, and every later dump needs it.
- Remove unfinished multipart uploads after 7 days.

Files over 64 MB go in parts, so there is no 5 GB ceiling.

### Getting them back onto a new machine

On the new machine, with Docker and the folder `deploy`, and **the old `.env`** put in it:

```bash
./hosting/setup.sh
docker compose run --rm --no-deps -v "$PWD/backups:/restore" -e MF_BACKUP_FOLDER=/restore ship node deploy/box/ship.ts fetch
./restore.sh <the name it printed>
```

Then point the domain at the new machine. Practise this once before the first customer, and once a year. What cannot
come back is what was entered after the last night's backup. **That is up to 24 hours of sales of venues without their
own server.** For less, use the host's disk snapshots every hour, or add PostgreSQL log shipping, which is not built.
Venue servers send back what they hold (`docs/INSTALL.md`, "Restoring the cloud while venues are live").

**Once a month the backup is drilled** (`./drill.sh`, also by itself): put back beside the running database and every
total compared (`docs/INSTALL.md`, "Restore drill"). The operator's console shows the last good one.

## Knowing it is up

- `https://…/api/health` answers when the program runs, `https://…/api/ready` when it also reaches its database.
- Have a service **outside the host** ask `/api/ready` every minute and message somebody. Nothing on the machine can
  say that the machine is gone.
- The console's status page counts the minutes the program ran. It cannot see a cut line in front of it.
- Settings, Health shows backups, the copy to the bucket, and disk space.

## New versions in service hours

```bash
./hosting/update.sh image.tar        # or the name of an image in a registry
```

It backs up, lets the new version prepare the database while the old one serves, starts a second copy of the new
version, replaces the first, and removes the second. If the new one does not start, the old one never stopped. To go
back, run it again with the old image: the database is not turned back, and the old version lives with the new
columns, as venue servers do.

`./deploy/hosting/test.sh <image> [extra processes]` proves it: four tills sell through the front door while the update
runs, and the test fails if one sale is refused or the books differ from what was sold. On one machine:

| Extra processes | Sales during two runs | Refused | Invoices and payments | Slowest sale |
| --- | --- | --- | --- | --- |
| none | 359 and 381 | 0 | the same as the sales | 0.7 s |
| 2 | 384 and 456 | 0 | the same as the sales | 1.3 s |

An earlier version of this drill found three refused sales in each update: a process on its way out turned away what
arrived on open connections. It answers them now.

**Not measured:** a busy day's volume, open screens' live connections (cut when their copy stops, opened again by the
screen), and venues with their own server reached through the cloud, who may be "not connected" for some seconds while
the first process changes (their tills go on selling). Do not use it for a version whose release notes ask for a stop,
and not the first time in a rush hour.
The machine itself (system updates, a bigger size) still needs a quiet hour; venues with their own server sell
through it.

## How big, and what it costs

### What was measured

From `docs/PERFORMANCE.md`, on 4 processors and 16 GB, with the load generator on the same machine:

- 30 very busy branches (450 screens, about 1,500 orders each a day): the program used 52% of one processor and 400 MB,
  the database 71% of one and 412 MB. Every answer within 213 ms.
- At a peak two thirds higher, one program process is near its limit. The program is one process.
- Two years of one busy branch: 7.6 GB of database.
- A backup dump is about **a seventh** of the database (measured on the demo restaurant: 116 MB of records made a
  17 MB dump). So one year of one busy branch is a dump of about 0.55 GB.

So **one program process is good for about 30 busy branches**, whatever the size of the machine. With spare
processors, give it extra processes: `MF_EXTRA_APPS=2 ./hosting/setup.sh` (`docs/PERFORMANCE.md`). The front door and
the update without a stop follow them. How many branches a bigger machine then carries was **not measured here**, so the
figures below still count one installation for every 30 busy branches: on the high side.

Most restaurants are far quieter than this "busy branch". The figures below are therefore high.

### Per month

US dollars; 1 USD = 3.6725 AED. **All prices are from third-party pages in January 2027, not from the providers' own
price lists, which we could not open. Check them on the provider's calculator before deciding.** VAT is extra.

| | 1 branch | 20 branches | 200 branches |
| --- | --- | --- | --- |
| Installations | 1 | 1 | 7 or 8 |
| Machine each | 2 vCPU, 8 GB (D2s_v5) | 4 vCPU, 16 GB (D4s_v5) | the same |
| Machines, paid by the hour | about 86 | about 172 | about 1,200 to 1,375 |
| Machines, reserved a year | about 53 | about 106 | about 740 to 850 |
| Disk (SSD, about 0.135 a GB), first year | 128 GB: 17 | 512 GB: 69 | 8 × 512 GB: 550 |
| Bucket, after a year | about 1 | about 12 | about 120 |
| Data sent out (first 100 GB free, then about 0.18 a GB) | 0 | about 30 | about 470 |
| **Total, reserved** | **about 70** | **about 220** | **about 1,900 to 2,000** |

At a UAE provider: BlessHost lists 4 vCPU, 4 GB, 80 GB at AED 525 a month billed yearly, which is enough for one
branch; we found no published price for 16 GB.

### How those were worked out, and what is unsure

- **D4s_v5 in UAE North**: 0.235 an hour, 0.1452 reserved
  ([azurespeed.com](https://www.azurespeed.com/AzureVmPricing/Standard_D4s_v5),
  [cld2day.com](https://cld2day.com/tools/azure-vm/standard_d4s_v5)). D2s_v5 is taken as half of it.
- **Disk and blob prices** were only found for East US. UAE prices are usually higher.
- **Bucket storage** at 0.03 a GB a month ([Bamboozle](https://bamboozle.me/storage/object-storage/) from 0.0288),
  35 dumps kept. Stored pictures and documents are left out: they depend on the customers.
- **Disk** must hold the database, the 14 dumps kept on the machine and, each night, a second copy of the database for
  the test restore: about four times the database. For 20 busy branches 512 GB is enough for the first year and **not
  for the second** (then 1 TB, or fewer days kept, `MF_BACKUP_KEEP_DAYS`).
- **Not measured:** how long the nightly dump and test restore take at tens of gigabytes.
- **Data sent out** ([Microsoft](https://azure.microsoft.com/en-us/pricing/details/bandwidth/) for the free 100 GB,
  [blazingcdn.com](https://blog.blazingcdn.com/en-us/azure-bandwidth-pricing-egress-costs-and-how-to-lower-them) for the
  UAE rate) assumes 300 KB a sale, the most the till test allows, and 1,500 sales a day in each branch. Other screens
  and guests' phones were not measured. **This figure could be several times too low or too high.**
- Not included: the outside uptime service, the domain, support plans, and the people who look after it.
