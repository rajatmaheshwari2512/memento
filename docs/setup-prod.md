# Run Memento on a server (prod)

Prod is Memento for real: your photos on a server you control, at your own `https://` address,
with the Android app, the night captions and nightly backups. One command sets the server up;
another updates it after a change.

This guide is for a person and for an AI agent. Steps marked **MANUAL** need a person. To try
Memento first, without a server or any cost, use dev: [setup-dev.md](setup-dev.md).

## Dev or prod?

| | Dev (your computer) | Prod (a server) |
|---|---|---|
| Who it's for | Trying Memento, or changing its code | You and your family's real photos |
| Start it | `./memento dev up` | `./memento prod setup` once, then `./memento prod deploy` |
| Address | `http://localhost:8091`, logged in as a test admin | `https://photos.example.com` (your domain), with free HTTPS certificates |
| AI Edit (Gemini) | A free fake, unless you add a key | Real, with your key: each edit is paid |
| Backups | None | Every night, encrypted, to Amazon S3 Glacier Deep Archive (optional, strongly advised) |
| Night jobs | None. Captions don't run; the "not at night" rules are off | Captions 00:30–07:00, Immich's database copy at 02:00, the backup at 04:00 |
| Data | Made-up test photos; thrown away with `./memento dev reset` | Your photos, on the server's disk |
| Phone app | Can't reach it | The Android app, at your address |
| Immich's settings | Immich's defaults | Memento's choices, set by you once ([below](#mementos-immich-settings)) |
| Costs | Nothing | A domain, AI edits, backup storage; the server is free if it fits Oracle's free allowance |

Dev's full list of limits is in [setup-dev.md](setup-dev.md#devs-limits).

## The short version

```
cp .env.example .env && chmod 600 .env   # MANUAL: fill in the PROD parts
./memento prod check                     # what's missing, and which optional parts are on
./memento prod setup                     # MANUAL: in a terminal; asks you to type yes
```

Then open your address and make the admin account. The rest of this guide is each step in detail.

## Two ways to get a server

> **Tested on:** an Oracle Ampere (ARM) server, Ubuntu 24.04. Your own server (path b) and x86-64
> servers should work, but haven't been tried end to end yet.

**a. Setup makes one on Oracle Cloud.** Terraform makes Oracle's free ARM server (2 cores, 12 GB
of memory, 200 GB of disk), its network, and a spending alert. Fill in the ORACLE part of `.env`
and leave `SERVER_HOST` empty.

**b. Your own server.** Any Ubuntu 24.04 server, ARM64 or x86-64: a cloud server or one at home.
Put its address in `SERVER_HOST` and leave the ORACLE part empty.

Either way, the setup opens ports 80 and 443 in the server's own firewall: Oracle's firewall
rules, or `ufw` when it's on. If the server has no firewall of its own, the deploy says so, and
**MANUAL:** your provider's firewall (or your router, at home) must allow ports 80 and 443 from
anywhere.

Cloudflare DNS and backups are optional parts you turn on in `.env`.

## What you need

### On your computer

- A Mac, or Linux with `apt`. Setup installs Terraform, Ansible and rclone for you (on a Mac,
  with Homebrew: **MANUAL:** install it from https://brew.sh first).
- **Docker**, running: the website is built on your computer, in Docker. See
  [setup-dev.md](setup-dev.md#what-you-need). Not needed to run a [release](#releases).
- git, Python 3 and openssl (a Mac and most Linux computers have them).
- **An SSH key.** If you don't have one: `ssh-keygen -t ed25519`. Setup and Ansible use your
  normal SSH setup to log in to the server.

### Accounts (MANUAL)

| Account | Needed? | What for |
|---|---|---|
| **A domain** | Yes | The address people open, like `photos.example.com`. Any registrar. |
| **Google AI Studio** (aistudio.google.com) | Yes | A Gemini API key for AI Edit, with billing on. Each edit is paid. |
| **Oracle Cloud** (cloud.oracle.com) | Path a | The server. Upgrade the account to **Pay As You Go** (below). |
| **Cloudflare** | Optional | If your domain's DNS is on Cloudflare, setup makes the DNS record. Otherwise you add it by hand. |
| **AWS** | Optional, strongly advised | The backups. Without them, nothing is copied off the server: if its disk is lost, the photos are lost. |

### The server

- **Ubuntu 24.04**, ARM64 or x86-64.
- **About 2 cores and 12 GB of memory.** That's Oracle's free server, and Memento's memory limits
  are set for it. Less memory hasn't been tried: the night captions alone may use 3 GB, and smart
  search's model about 3 GB while it works through your photos.
- **Disk:** room for your photos and videos, plus some tens of GB for Ubuntu, the programs,
  the models and the thumbnails (which grow with your library). Oracle's free server has 200 GB.
- **Ports 80 and 443 open to everyone** (HTTPS, and the certificates). Port 22 (SSH) open to
  you. Oracle's path opens these for you.
- **SSH with your key**, as a user that can `sudo` without a password (`ubuntu` unless you set
  `SERVER_USER`).
- **A server at home:** forward ports 80 and 443 on your router to it, and use a fixed public
  address (or update the DNS record when it changes). If your internet provider blocks those
  ports or shares one address among many homes, the certificates can't be made.

## Step by step

### 1. MANUAL: the accounts

- **Gemini:** aistudio.google.com → Get API key. Turn on billing. When Google's prepaid balance
  runs out, AI Edit pauses until you add more; nothing else stops.
- **A domain:** buy one, and pick the name for Memento in it, like `photos.example.com`.
- **Oracle (path a):**
  1. Sign up at cloud.oracle.com with a card.
  2. Pick your **home region** carefully. It can't be changed later, and the free server is
     only in your home region.
  3. Upgrade to **Pay As You Go**. The free allowance still applies, and it's far more likely
     to get a free ARM server: accounts on the free tier alone rarely do, and their idle
     servers can be taken back.
  4. Install Oracle's CLI (Mac: `brew install oci-cli`) and run `oci setup config`. It asks for
     your user's and your tenancy's OCIDs (Oracle's console → your profile) and your region,
     then writes `~/.oci/config` and an API key.
  5. Add the public key it made in Oracle's console: your profile → API keys → Add API key.
- **Cloudflare (optional):** a token that may change your domain's DNS records, and nothing else.
  1. dash.cloudflare.com → your profile icon (top right) → My Profile → API Tokens → Create Token.
  2. Next to **Edit zone DNS**, click Use template. It gives the permission Zone · DNS · Edit.
  3. Add a second permission: Zone · Zone · Read (setup looks your domain up by its name).
  4. Under Zone Resources: Include · Specific zone · your domain.
  5. Continue to summary → Create Token. Copy the token: Cloudflare shows it only once.
- **AWS (optional, strongly advised):**
  1. Make an account. Make an IAM user with admin rights for yourself (not the root login), and
     an access key for it.
  2. Install the AWS CLI (Mac: `brew install awscli`) and run `aws configure --profile <name>`
     with that key. Setup uses the profile to make the bucket and a backup user that can add
     files but never delete them. You'll use the same profile for restores.

### 2. MANUAL: fill in `.env`

```
cp .env.example .env && chmod 600 .env
```

`.env` holds every setting and secret. It's never committed. Each line of `.env.example` says
what it is, its default, where to get it, and what happens if it's empty. Fill in, by part:

| Part in `.env.example` | When | What |
|---|---|---|
| `PROD: REQUIRED` | Always | `MEMENTO_DOMAIN`, `GEMINI_API_KEY`, and `TZ` (your time zone, like `Europe/London`; the night jobs and AI Edit's daily limits follow it) |
| `PROD: RELEASE` | Optional | Leave empty to build from your copy of the code; see [Releases](#releases) |
| `PROD: YOUR OWN SERVER` | Path b | `SERVER_HOST`, and `SERVER_USER` if it isn't `ubuntu` |
| `PROD: ORACLE SERVER` | Path a | `OCI_TENANCY_OCID`: your tenancy's OCID, Oracle's ID for your account, which looks like `ocid1.tenancy.oc1..<letters>` (the `tenancy=` line in `~/.oci/config`). `OCI_BUDGET_AMOUNT`: the monthly spending alert, a whole number **in your Oracle account's billing currency** (Billing → Cost Analysis shows which; it may not be your country's). `OCI_BUDGET_EMAIL`: where the alert goes. The others have defaults. |
| `PROD: CLOUDFLARE DNS` | Optional | `CLOUDFLARE_API_TOKEN` |
| `PROD: BACKUPS` | Optional, strongly advised | `BACKUP_BUCKET_NAME` (unique across all of AWS, like `memento-backup-<random letters>`), `AWS_REGION`, `AWS_PROFILE` |
| `DEV and PROD` | Optional | `MUSIC_DIR`, if your recap music isn't in `.local/recap-music/tracks/` (step 9) |
| `GENERATED` | Leave empty | Setup fills these in and never changes one that's set |
| `ANDROID` | Optional | Only to keep the app's signing key somewhere else |

Leave the `DEV` part alone; prod doesn't read it.

**Making the backup bucket yourself** (instead of `AWS_PROFILE`): letting setup make it is
simpler. If you do make it, match what setup's Terraform makes (`infra/modules/aws-backup/main.tf`):

- **The bucket:** versioning on; block all public access; a lifecycle rule that deletes
  replaced (noncurrent) versions after 180 days, and one that aborts unfinished uploads after
  7 days.
- **A user for the server,** with a policy that allows `s3:ListBucket` on the bucket, and
  `s3:PutObject`, `s3:GetObject`, `s3:AbortMultipartUpload` and `s3:ListMultipartUploadParts` on
  its files, and that explicitly **denies** `s3:DeleteObject`, `s3:DeleteObjectVersion`,
  `s3:DeleteBucket`, `s3:PutBucketVersioning`, `s3:PutLifecycleConfiguration` and
  `s3:PutBucketPolicy`. An access key for it goes in `BACKUP_ACCESS_KEY_ID` and
  `BACKUP_SECRET_ACCESS_KEY`.
- **The two backup passwords:** make them yourself, two long random passwords, saved in your
  password manager. Put each into `.env` (`BACKUP_CRYPT_PASSWORD_OBSCURED`,
  `BACKUP_CRYPT_PASSWORD2_OBSCURED`) as `rclone obscure -` prints it.

### 3. `./memento prod check`

It reads `.env`, changes nothing, and prints:

- **Optional parts:** which are on (Oracle server, Cloudflare DNS, backups).
- **To fill in or fix:** each setting that's missing or wrong, and where to get it. Fix them and
  run it again until this list is gone.
- **`./memento prod setup` fills in:** the generated settings. Before the first setup, this list
  is expected: check ends with "Not ready yet: ./memento prod setup fills in the rest."

### 4. MANUAL: `./memento prod setup`

Run it yourself, in a terminal. It:

1. installs what's missing: Ansible, Terraform (only if a Terraform part is on), and rclone (only
   to make the backup passwords);
2. fills in the empty generated settings: the database password, Memento's secret, the two backup
   passwords and the Android key's password;
3. **shows the two backup passwords once,** as soon as it makes them, even if it then stops on
   something else. **MANUAL: save them in your password manager now.** Without them, nobody can
   read the backups. If you missed them, `rclone reveal <value>` turns each
   `BACKUP_CRYPT_…_OBSCURED` value in `.env` back into its password;
4. if Oracle, Cloudflare or AWS is on: shows Terraform's plan, then waits. **MANUAL: read the
   plan, then type `yes`** (or `new server` when the plan makes an Oracle server; it costs
   nothing within the free allowance). Anything else stops, and nothing changes. Setup refuses
   on its own any plan that would delete something;
5. deploys: builds the website on your computer, then sets up the server with Ansible (with
   `MEMENTO_VERSION`, it builds nothing and the server pulls that [release](#releases)).

The deploy trusts a new server's SSH key on its first connection, so it doesn't stop to ask. A
server whose key has changed (one rebuilt at the same address) still stops it, on purpose:
**MANUAL:** forget the old key with `ssh-keygen -R <address>`, then run it again.

The first deploy takes a while: it downloads Immich and the models onto the server and builds
Memento's three images there. If setup stops, fix what it says and run it again: it carries on
where it stopped.

It ends with: "Memento is at https://photos.example.com. Still by hand (MANUAL):" and a list.

### 5. MANUAL: the DNS record (only without Cloudflare)

Point `MEMENTO_DOMAIN` at the server: an **A record** to its IPv4 address. If your DNS provider
has a proxy (Cloudflare's orange cloud), keep it **off** ("DNS only"): a proxy stops uploads over
100 MB, so long videos would fail.

| | With Cloudflare | Without Cloudflare |
|---|---|---|
| **Path a (Oracle)** | Setup makes the record. Nothing to do. | Setup makes the server, deploys to its address, and prints the record to add. Add it before your next deploy: later deploys reach the server by `MEMENTO_DOMAIN`. |
| **Path b (yours)** | `SERVER_HOST` must be the server's IPv4 address; setup makes the record. | Add it whenever you like, before or after setup: the deploy reaches the server at `SERVER_HOST`. |

Until the record is there, the site doesn't open. HTTPS starts working on its own once the record
points at the server: Caddy, the program in front of Memento, keeps trying to get the
certificate. To check the record: `dig +short photos.example.com` prints the server's address.

### 6. MANUAL: make the admin account, right away

Open `https://photos.example.com`. **The first person to sign up becomes the admin**, so do it
straight after setup. Then add the others: Administration → Users.

### 7. MANUAL: Memento's Immich settings

Setup doesn't change Immich's own settings. Set them once, in the browser, before you upload
photos: [the table below](#mementos-immich-settings).

### 8. Optional: review Memento's switches

Nothing to do here unless you want to change something. Administration → Settings →
**Memento Features**. Every feature starts on. Here you switch each
one off or on for everyone (AI Edit, Adjust, Ask Photos, captions, memories, live albums, Reduce
noise), and set AI Edit's limits: 10 edits a day per person and 75 a month in all, to start
with.

Each person turns their own themed memories and creations on in Account settings → Themed
memories.

### 9. MANUAL, optional: music for recaps

[deploy/music/tracks.md](../deploy/music/tracks.md) lists the tracks, where to download each,
and what to name it. Put them in `.local/recap-music/tracks/` at the top of the repo (or in any
folder, named by `MUSIC_DIR` in `.env`), then run `./memento prod deploy`. It copies every `.mp3`
from there to the server. A track you remove from the folder stays on the server until you
delete it there (`/opt/memento-extras/music`). Without music, recap videos are silent.

### 10. MANUAL: back these up, in a password manager

| What | Why |
|---|---|
| `.env` (the whole file) | Every secret: the database password, Memento's secret, the backup keys and passwords. Save it again whenever you change it. |
| The two backup passwords | Shown once by setup. Without them, the backups can't be read. |
| `infra/terraform.tfstate` | Once setup has made anything with Terraform. It's Terraform's only record of the server, the DNS record and the bucket; without it, setup would make a new server. Save it again after each Terraform change. |
| The Android signing key | The file at `ANDROID_KEYSTORE_PATH` (default `~/.config/memento/android/memento.jks`). Every update of the app must be signed with it. |

### 11. Recommended: test the backup

Don't wait for a disaster. Upload one photo, then run the backup now:

```
ssh ubuntu@photos.example.com
sudo systemctl start --no-block deep-archive-backup
journalctl -u deep-archive-backup -f     # wait for "All copies done"; Ctrl-C stops watching, not the backup
```

Then, on your computer, make the [restore settings](#the-restore-settings-on-your-computer) with
the passwords **from your password manager**, set the two `export` lines there, and list the
backup:

```
rclone lsf -R glacier_crypt: | head
```

You should see real file names. Listing needs no thaw and costs almost nothing. If it lists
nothing or shows errors, the saved passwords don't match: fix that now.

### 12. Optional, recommended: caption the photos you already have

Memento describes every photo in words (a "caption" and a few tags). Ask Photos and "More memory
themes" search those words. The night run captions about 240 photos a night, newest first, so
about 20,000 photos take about 3 months. Until then, Ask Photos and topic memories miss most of
your photos. You can do it all at once on a big machine you rent for a day. **Skip this for a
small library:** the night run finishes it in a few weeks.

**The machine is your choice.** These are recommendations, not requirements:

- No graphics card is needed. Many CPU cores is what matters.
- Our run used 64 Arm cores: 8 copies of the model, 8 threads each. It did about 1,170 photos an
  hour and captioned 19,532 photos in about 17 hours.
- Each copy needs about 2.5 GB of memory. Docker must be installed.
- A new Oracle Cloud account's free trial credits can pay for a big Arm server for a day. Any
  provider works.

**Keep it safe.** The models must be reachable only from your Memento server. Never open the
model ports (8080 and up) to the internet. Pick one:

- **The provider's private network.** Put both machines on it. The models listen on the big
  machine's private address (`HOST=<model-private-address>` in step 1).
- **An SSH tunnel.** The models listen on `127.0.0.1` (the default). Open a tunnel from the
  Memento server to the big machine (the Memento server needs SSH access to it), one `-L` for
  each copy:

  ```
  ssh -f -N -L 8080:127.0.0.1:8080 -L 8081:127.0.0.1:8081 ubuntu@<model-host>   # on the Memento server; add -L for each copy
  ```

  Then the models are at `http://127.0.0.1:8080` and up, on the Memento server. The backlog
  container must share the server's network: add `--network host` to each `docker run` below.
  With a private network it needs nothing extra.

**MANUAL:** rent the machine, install Docker on it, then:

1. **Start the models.** Copy `scripts/caption-models.sh` to the big machine. Its header says
   how to download the F16 image file once: do that first. Then start 8 copies, 8 threads each,
   one photo at a time each (copies × threads should match the cores):

   ```
   sh caption-models.sh 8 8 1                               # with an SSH tunnel
   HOST=<model-private-address> sh caption-models.sh 8 8 1  # on a private network
   ```

   It waits until every copy is ready.

2. **List every photo and its preview**, on the Memento server:

   ```
   sudo install -d -o 10001 -g 10001 /opt/memento-extras/backlog
   sudo docker exec immich_postgres psql -U postgres -d immich -At -F "$(printf '\t')" -c "
     select distinct on (a.id) a.id, a.\"ownerId\", a.type, f.path
     from asset a join asset_file f on f.\"assetId\" = a.id and f.type = 'preview'
     where a.\"deletedAt\" is null and a.visibility in ('timeline', 'archive')
     order by a.id, f.\"isEdited\" desc" | sudo tee /opt/memento-extras/backlog/assets.tsv > /dev/null
   sudo chown 10001:10001 /opt/memento-extras/backlog/assets.tsv
   ```

3. **A timing test** with 64 photos. First make a shortcut. It uses the running service's own
   image and your Immich thumbnails folder (`/opt/immich/thumbs` unless you changed it).
   `llama` lists the models, one address for each copy. Add `--network host` after `docker run`
   if you use a tunnel.

   ```
   image=$(sudo docker inspect -f '{{.Config.Image}}' memento_extras)
   llama=http://<model-host>:8080,http://<model-host>:8081   # and so on for each copy
   backlog() { sudo docker run --name caption-backlog --user 10001:10001 -v /opt/immich/thumbs:/data/thumbs:ro -v /opt/memento-extras/backlog:/work "$image" node --disable-warning=ExperimentalWarning src/scripts/caption-backlog.ts --assets /work/assets.tsv "$@"; sudo docker rm caption-backlog > /dev/null; }
   backlog --out /work/timing.jsonl --llama $llama --concurrency 8 --limit 64
   ```

   Read `photosPerHour` in the last line. Divide your photo count by it to get the hours.

4. **The full run, in the background.** It's safe to stop and start again: it skips the photos
   already done.

   ```
   sudo docker run -d --name caption-backlog --user 10001:10001 -v /opt/immich/thumbs:/data/thumbs:ro -v /opt/memento-extras/backlog:/work "$image" node --disable-warning=ExperimentalWarning src/scripts/caption-backlog.ts --assets /work/assets.tsv --out /work/captions.jsonl --llama $llama --concurrency 8
   sudo docker logs -f caption-backlog     # Ctrl-C stops watching, not the run
   ```

   To stop it: `sudo docker stop caption-backlog`. To start it again: `sudo docker rm
   caption-backlog`, then the same `docker run`.

5. **Retry the failures.** Photos that failed are in `captions.jsonl.errors.jsonl`, not in
   `captions.jsonl`. When the run has finished, run step 4 again (after `sudo docker rm
   caption-backlog`). It tries only those photos.

6. **Import, then tidy up.** The import saves each caption the way the night run does, with its
   tags, so Ask Photos and topic memories find them. It's safe to run again. Its last line says
   how many captions were imported and skipped.

   ```
   sudo install -o 10001 -g 10001 -D /opt/memento-extras/backlog/captions.jsonl /opt/memento-extras/data/import/captions.jsonl
   sudo docker exec memento_extras node --disable-warning=ExperimentalWarning src/scripts/import-captions.ts /data/import/captions.jsonl
   sudo docker rm caption-backlog
   sudo rm -r /opt/memento-extras/backlog /opt/memento-extras/data/import
   ```

7. **Delete the big machine.** It's billed for as long as it exists. If you used a tunnel, close
   it on the Memento server (`pkill -f "ssh -f -N -L 8080"`).

## Memento's Immich settings

In Administration → Settings. Immich keeps them in its own database, so they stay yours to change.

| Section | Setting | Memento's value | Immich's default |
|---|---|---|---|
| Machine Learning Settings → Smart Search | CLIP model | `ViT-B-16-SigLIP2__webli` | the same since Immich v4; a server set up before it keeps `ViT-B-32__openai` |
| Video Transcoding Settings → Transcode Policy | Accepted video codecs | H.264, HEVC, VP9, AV1 | H.264 |
| Video Transcoding Settings → Encoding Options | Target resolution | 1080p | 720p |
| Video Transcoding Settings → Encoding Options | Preset (-preset) | slow | ultrafast |
| Storage Template | Enable storage template engine; template | on, `{{y}}/{{MM}}/{{dd}}/{{filename}}` | off |
| Database Dump Settings | Amount of previous dumps to keep | 7 | 14 |

- **Smart search:** after changing the model, run Administration → Job Queues → Smart Search →
  **All**. Search finds nothing until it's done; on a small server, a big library takes a while.
- **Video:** most phone videos then play as they are, without a second copy. Only videos a
  browser can't play (and 10-bit HDR ones) get a copy, made smaller by "slow". If you change
  these later, run Job Queues → Transcode videos → **All**.
- **Storage template:** set it before you upload, so files land in dated folders from the start.
- **Database dumps:** Immich's own copy of its database, every night at 02:00, in
  `/opt/immich/library/backups/`. The backup sends the newest one off the server once a week.
- Face recognition and the trash stay at Immich's defaults.

## The Android app

The iPhone app is built from source: [setup-iphone.md](setup-iphone.md). The Android app is
built on your computer (below), or downloaded from a [release](#releases)
(`memento-<version>.apk`, then step 4), and installed by hand.

1. **MANUAL, once: the build tools.** The build is set up for a Mac with Homebrew. From the top
   of the repo:
   ```
   brew install mise
   brew install --cask android-commandlinetools   # then accept its licences: sdkmanager --licenses
   cd immich && mise trust mise.toml mobile/mise.toml native/mise.toml
   cd mobile && mise install aqua:flutter/flutter java rust conda:nasm
   cd .. && mise install node pnpm npm:@openapitools/openapi-generator-cli
   cd native && mise install rust
   ```
   These are the versions Immich pins. The steps are also at the top of `apps/android/build.sh`.
2. `./memento android keystore` makes the app's signing key, if there's none: the file at
   `ANDROID_KEYSTORE_PATH`, with its password in `.env` (`ANDROID_KEYSTORE_PASSWORD`). It never
   replaces a key. **MANUAL: back up the key file** (step 10).
3. `./memento android` builds the app: `apps/android/dist/memento-<version>-<commit>.apk`, for
   64-bit ARM phones (nearly all phones today).
4. **MANUAL:** install it. Copy the APK to the phone and open it (Android asks you to allow
   installs from that app), or with a USB cable:
   `adb install -r apps/android/dist/memento-<version>-<commit>.apk`.
   It installs next to Immich's own app; it doesn't replace it.
5. **MANUAL:** open Memento, enter the server address `https://photos.example.com`, then your
   email and password. Turn on backup in the app to upload the phone's photos.

To update the app, build it again and install it over the old one. It must be signed with the
same key, or the phone refuses the update.

## Releases

Every push to `main` runs GitHub Actions (`.github/workflows/release.yml`). When the commits since
the last release include a feature or a fix, it makes a new release: it builds everything, for ARM64
and x86-64 servers, and puts it on the repo's Releases page; the app takes longest. Other pushes stop
after the first job (they wait while a release is building). Each fork builds its own, into its own
packages.

- **The Android app**, `memento-<version>.apk`, signed with your key (the secrets below).
- **The iPhone app**, `memento-<version>.ipa`, for SideStore or AltStore to sign with an Apple ID
  ([setup-iphone.md](setup-iphone.md)), and `sidestore.json`, a feed of it. The release doesn't wait
  for them: it starts the "iPhone release" workflow, which adds them when one of GitHub's Xcode 27
  Macs is free (it tries again for about 2 hours when none is), and until then the release carries
  the previous feed. If every try fails, run it again from the Actions tab with the release's
  version. Added once in SideStore
  (Sources → +), `https://github.com/<owner>/<repo>/releases/latest/download/sidestore.json` shows each
  new release there as an update. It needs the app ID below.
- **The website**, `memento-website-<version>.tar.gz`.
- **Four server images** at `ghcr.io/<owner>/<name>:<version>`: `memento-server` (Immich's server
  with Memento's website in it), `memento-extras`, `memento-reader` (with Ask's model) and
  `memento-creations`. There's no `latest`: a server always runs a version you chose.

**The commit messages decide the version** ([Conventional Commits](https://www.conventionalcommits.org)):

| Commit message starts with | Release |
|---|---|
| `fix:` or `perf:` | 1.0.0 → 1.0.1 |
| `feat:` | 1.0.0 → 1.1.0 |
| `feat!:`, or a `BREAKING CHANGE:` line in the message | 1.0.0 → 2.0.0 |
| `docs:`, `chore:`, `refactor:`, `test:`, `ci:`, `build:`, `style:` | none |

A scope is optional: `fix(web): …`. The words `BREAKING CHANGE` anywhere in a commit message make
a major release, so only write them when you mean it. The release notes list the features and fixes.
The first release is v1.0.0. If a run fails, use **Re-run failed jobs** on its page in Actions, and
only on the newest release run: an older one would push its images over a newer release's. If only
the app fails, the release is published without it, and says so.

**MANUAL, once, after the first release: make the four packages public.** A server pulls them
without logging in, and GitHub may make new packages private: github.com/<owner>?tab=packages → each
package → Package settings → Change visibility → Public. The run's summary warns while they aren't.

**MANUAL, once: the app's signing key, as secrets of the `release` environment.** Without them, a
release has no app (its summary says so). Only the app's job can read them. With GitHub's `gh`, from
the top of the repo (the first line makes the environment):

```
gh api -X PUT 'repos/{owner}/{repo}/environments/release' > /dev/null
base64 < ~/.config/memento/android/memento.jks | gh secret set ANDROID_KEYSTORE_BASE64 --env release
gh secret set ANDROID_KEYSTORE_PASSWORD --env release   # it asks: paste ANDROID_KEYSTORE_PASSWORD from .env
gh secret set ANDROID_KEYSTORE_ALIAS --env release      # it asks: memento, or your ANDROID_KEYSTORE_ALIAS
```

(The second line's file is `ANDROID_KEYSTORE_PATH` from `.env`, or the default `~/.config/memento/android/memento.jks`; if you set one in `.env`, use its path in the command.) The app from a release must be
signed with the same key as the app on the phones, or they refuse the update.

**MANUAL, once: the iPhone app's ID, as a repository variable.** Without it, a release has no iPhone
app. Use `MEMENTO_IOS_BUNDLE_ID` from `.env`, and never change it: a new ID is a new app.

```
gh variable set MEMENTO_IOS_BUNDLE_ID   # it asks: paste MEMENTO_IOS_BUNDLE_ID from .env
```

**Optional, once: only `main` may use the key.** Then a run from another branch never gets it:

```
gh api -X PUT 'repos/{owner}/{repo}/environments/release' \
  -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true' > /dev/null
gh api -X POST 'repos/{owner}/{repo}/environments/release/deployment-branch-policies' -f name=main -f type=branch
```

**Optional, once: release tags can't be moved or deleted**, so a version always means the same code:

```
gh api -X POST 'repos/{owner}/{repo}/rulesets' --input - <<'EOF'
{"name": "Release tags", "target": "tag", "enforcement": "active",
 "conditions": {"ref_name": {"include": ["refs/tags/v*"], "exclude": []}},
 "rules": [{"type": "update"}, {"type": "deletion"}]}
EOF
```

**Running a release on your server**, instead of building from your copy of the code:

```
git fetch --tags && git checkout v1.2.0    # the server setup (host/) comes from your copy: match the release
./memento prod update v1.2.0
```

`update` checks the release is on the same Immich version as your copy, that its images are there
for anyone to pull (for ARM64 and x86-64), shows what the deploy would change, and asks you to type
`yes`. Then it sets `MEMENTO_VERSION=v1.2.0` in `.env` and deploys: the server pulls the images, and
nothing is built, on your computer or on the server. The server stays on that version until you run
`update` again; it never follows a newer release by itself. Each deploy keeps this release's images
and the one before (for going back), and removes older ones. Images come from `MEMENTO_IMAGES`, or
else `ghcr.io/<the GitHub owner of your git remote>`. To build from your copy again: empty
`MEMENTO_VERSION` in `.env`, then `./memento prod deploy`.

## Day to day

### After a change

```
./memento prod dry-run    # what deploy (and Terraform) would change; changes nothing
./memento prod deploy     # applies only what changed
```

- Deploy builds the website when there's no build for this Immich version. After changing the
  website's code, use `./memento prod deploy --web` to build it again.
- Dry-run works once the server has been set up: on a new server, it can't preview steps that
  depend on earlier ones. It also needs the website built. On an unchanged server, a couple of
  steps (the package list refresh, the caption model's image check) always show as "changed".
- Other options go to Ansible, like `./memento prod deploy --tags memento_extras` for Memento's
  service only.

### What runs when

All times are the server's time zone (`TZ`).

| When | What |
|---|---|
| 22:30 | Security updates: Ubuntu's, and Docker's and Caddy's within their major versions |
| 00:30–07:00 | Night captions: a small model describes new photos, so Ask can find what's in them. Nothing new starts after 07:00. |
| 02:00 | Immich's database copy |
| 04:00 | The backup to Deep Archive (only if backups are on) |
| 07:05 | Themed memories for the day. On Sundays, each person's weekly creations are queued. |
| Each hour, 08:00–23:00 | Day captions, only when the server is quiet: up to 50 minutes, at the lowest priority, stopping when a collage, recap or Reduce noise starts. Nothing starts if every photo has a caption. |

Collages, recap videos and Reduce noise never start between 00:30 and 07:00. A kernel update
needs a reboot, which isn't automatic: `ls /var/run/reboot-required && sudo reboot` on the server.

### What costs money

- **AI Edit:** each edit is a paid Gemini call, about $0.05, or $0.11 for a 4K result. The limits
  (10 a day per person, 75 a month in all, to start with) are in Memento Features. Google's
  prepaid balance is the hard cap.
- **The Oracle server:** free while it stays within Oracle's Always Free allowance. The server
  setup makes fits in it. The spending alert (`OCI_BUDGET_AMOUNT`) emails you if anything costs.
- **Backups:** S3 Glacier Deep Archive is about $1 per TB a month (a tenth of a cent per GB),
  plus a small fee per file uploaded. New photos go up as encrypted bundles of about 1 GB, so that
  fee is paid about once per GB, not once per photo. Replaced copies are kept 180 days, which Deep Archive bills
  anyway. **A restore costs more:** a fee to thaw, and AWS's download fee, around $90 per TB at
  the time of writing. Check AWS's current prices.
- **The domain:** a yearly fee to your registrar.
- Everything else (Ask, captions, memories, creations, Adjust, Reduce noise, smart search, faces)
  runs on your server, for free.

### Change the Gemini key

1. **MANUAL:** make a new key in AI Studio.
2. Put it in `.env` as `GEMINI_API_KEY`, with a text editor. (Not on a command line: it would
   stay in your shell's history.)
3. `./memento prod deploy`.
4. **MANUAL:** delete the old key in AI Studio, and save `.env` in your password manager again.

Other secrets:

- `IMMICH_DB_PASSWORD`: don't change it in `.env` alone. The database keeps the password it was
  made with.
- `MEMENTO_SECRET`: changing it pauses everyone's live albums until each person saves theirs
  again.
- The two backup passwords: can't be changed. Every file in the bucket was encrypted with them.

### Is everything OK?

From anywhere:

```
curl -s https://photos.example.com/api/server/ping    # {"res":"pong"}: Immich answers
curl -s https://photos.example.com/extras/health      # {"ok":true}: Memento's service answers
```

On the server (`ssh ubuntu@photos.example.com`):

```
cd /opt/immich && sudo docker compose ps             # Immich's containers: healthy
cd /opt/memento-extras && sudo docker compose ps     # memento_extras, memento_reader, memento_creations: healthy
systemctl list-timers deep-archive-backup caption-night caption-day   # the last and next runs
journalctl -u deep-archive-backup --since yesterday | tail   # ends with "All copies done"
journalctl -u caption-night --since yesterday | tail -1     # last night's captions, in one line
journalctl -u caption-day --since today | tail -3          # today's day captions
df -h /                                              # free disk
```

### Never do these

| Don't | Why |
|---|---|
| `terraform destroy` | It would try to delete everything Terraform made. The server and the bucket are marked never to be destroyed, so Terraform refuses a plan that deletes them; don't lean on that. |
| Edit files on the server that the setup manages | The next deploy puts them back. Change `host/` instead. |
| Turn on the DNS proxy | Uploads over 100 MB (videos) fail. |
| `rclone sync` into the bucket | `sync` deletes. The backup only ever copies. |
| Lose `.env` or the backup passwords | The backups can't be read without them. |

## Backups and restores

### What's backed up

Every night at 04:00, rclone copies to your S3 bucket, encrypted on the way with the two backup
passwords (file and folder names too). AWS only ever sees scrambled files.

- **Your photos and videos:** everything in `/opt/immich/library`, the originals and uploads.
- **Immich's database:** once a week, on Sundays, the newest nightly copy, always as
  `backups/latest.sql.gz`. Each week replaces the last; the bucket keeps every replaced copy 180
  days, so about six months of weekly copies are there.
- **Memento's own database** (live-album rules and their keys, feature switches, the AI Edit log,
  captions): Memento copies it every hour; the backup sends that copy every night.

Not backed up, because Memento rebuilds them from the originals: thumbnails, the playback
copies of videos, and Immich's cache folder (`/opt/immich/cache`).

The backup only adds. A photo deleted in Memento stays in the backup. The server's backup user
can add and read files, but can't delete or thaw them.

**The limit:** photos go off the server every night, but Immich's database only once a week. If
the server is lost, every photo comes back, but changes from the last days (albums, people's
names, edits to dates) may not.

### The restore settings on your computer

Restores run on your computer with rclone (`brew install rclone`), and the AWS CLI for one file.
Thawing needs your admin AWS login (`AWS_PROFILE`): the server's backup user isn't allowed to.

Make `~/.config/memento/rclone.conf`, readable only by you
(`mkdir -p ~/.config/memento && touch ~/.config/memento/rclone.conf && chmod 600 ~/.config/memento/rclone.conf`):

```ini
[glacier]
type = s3
provider = AWS
env_auth = true
region = <AWS_REGION, like us-east-1>

[glacier_crypt]
type = crypt
remote = glacier:<BACKUP_BUCKET_NAME>/immich
password = <backup password 1, obscured>
password2 = <backup password 2, obscured>
filename_encryption = standard
directory_name_encryption = true
filename_encoding = base32

[glacier_memento]
type = crypt
remote = glacier:<BACKUP_BUCKET_NAME>/memento-extras
password = <backup password 1, obscured>
password2 = <backup password 2, obscured>
filename_encryption = standard
directory_name_encryption = true
filename_encoding = base32
```

"Obscured" is the form rclone keeps passwords in. Copy a password from your password manager, then
on a Mac: `pbpaste | rclone obscure -` (on Linux: `rclone obscure -`, then paste it). Every command
below assumes:

```
export RCLONE_CONFIG=~/.config/memento/rclone.conf
export AWS_PROFILE=<your admin profile>
```

### Restore one file

Files in Deep Archive must be thawed before they can be read: about 48 hours with "Bulk" (the
cheapest), about 12 with "Standard". Listing needs no thaw.

Photos are backed up in bundles of about 1 GB. A list of which file is in which bundle is kept in
normal S3 storage, so it can be read straight away:

```
rclone cat glacier_crypt:manifest/immich.tsv.gz | gunzip | grep '<part of its name>'
```

Each line is the file's path, size, time and where it is. If it says a bundle
(`bundles/….tar`), thaw that bundle and unpack the file from it:

```
rclone cryptdecode --reverse glacier_crypt: 'bundles/<bundle>.tar'  # its scrambled name in the bucket
aws s3api restore-object --bucket <bucket> --key 'immich/<scrambled name>' \
  --restore-request '{"Days":7,"GlacierJobParameters":{"Tier":"Bulk"}}'
aws s3api head-object --bucket <bucket> --key 'immich/<scrambled name>' --query Restore
                                                                 # wait until it says ongoing-request="false"
mkdir -p ~/Downloads/restore
rclone cat glacier_crypt:'bundles/<bundle>.tar' | tar -x -C ~/Downloads/restore '<path from the list>'
```

If it says `per-file`, the file was backed up on its own (backups made before bundles), so:

```
rclone lsf -R glacier_crypt: | grep '<part of its name>'        # find it, by its real name
rclone cryptdecode --reverse glacier_crypt: '<path it printed>'  # its scrambled name in the bucket
aws s3api restore-object --bucket <bucket> --key 'immich/<scrambled name>' \
  --restore-request '{"Days":7,"GlacierJobParameters":{"Tier":"Bulk"}}'
aws s3api head-object --bucket <bucket> --key 'immich/<scrambled name>' --query Restore
                                                                 # wait until it says ongoing-request="false"
rclone copy glacier_crypt:'<path it printed>' ~/Downloads/restore/   # decrypts on the way
```

Then upload the file again through the website (drag it onto the page).

### Restore everything (the server's disk is lost)

This hasn't been tried end to end. Read it through first.

1. **MANUAL, on your computer: thaw everything.** Then wait about 48 hours.
   ```
   rclone backend restore glacier:<bucket>/immich -o priority=Bulk -o lifetime=14
   rclone backend restore glacier:<bucket>/memento-extras -o priority=Bulk -o lifetime=14
   ```
2. **A server with Memento on it,** set up with this guide and **the same `.env`** (the same
   database password, Memento's secret and backup settings). Don't make an admin account on it:
   the restored database brings yours back. If the address is the same as before, forget the old
   server's SSH key first: `ssh-keygen -R photos.example.com`.
   - **If Oracle's server itself is gone,** setup stops: it refuses a plan that makes again
     something Terraform's state already has (that usually means a wrong setting). Replacing a
     lost Oracle server isn't handled by setup yet.
3. **Right after setup, before the next 04:00, stop the new server's backup.** Otherwise its
   nightly copy uploads the new, empty databases over the copies you're restoring (on Sundays,
   Immich's too). If a 04:00 has already passed, see
   [the next section](#if-the-new-servers-backup-already-ran). On the server:
   ```
   sudo systemctl stop deep-archive-backup.timer
   ```
   Don't run setup or deploy again until step 7: each one turns the backup back on.
4. **Copy the photos back,** decrypting on the way, with Immich stopped. Run it inside `tmux`, so
   a dropped connection doesn't stop it. It uses the server's own backup settings:
   ```
   cd /opt/immich && sudo docker compose down
   sudo bash -c 'set -a; . /etc/deep-archive-backup/glacier.env; exec rclone copy archive_immich: /opt/immich/library --exclude "/bundles/**" --exclude "/manifest/**" --transfers 4 -P'
   sudo bash -c 'set -a; . /etc/deep-archive-backup/glacier.env; for b in $(rclone lsf archive_immich:bundles/ | sort); do python3 /etc/deep-archive-backup/bundle.py extract --remote archive_immich: "bundles/$b" --to /opt/immich/library > /dev/null || echo "FAILED $b"; done'
   cd /opt/immich && sudo docker compose up -d
   ```
   The bundles are unpacked oldest first, so a file backed up again later ends up as its newest
   copy. The server's next backup starts from the saved list of what's where, so it doesn't upload
   the restored photos again.
5. **MANUAL, in the browser: restore Immich's database** with Immich's own restore page. The copy
   is now in `/opt/immich/library/backups/latest.sql.gz`.
   1. Open `https://photos.example.com`. On the welcome page, click the small **Restore From
      Backup** button (not Getting Started).
   2. **Restore Your Library** checks the folders. `upload` and `profile` should have files.
      Empty `thumbs` and `encoded-video` are fine ("You can regenerate these later"). Continue.
   3. Choose **`latest.sql.gz`**. If it offers another file, use Select another backup: files named
      `immich-db-backup-…` are the new server's own, empty copies. It may say it "Couldn't
      determine backup version": the name has no version in it.
   4. Restore. Immich first saves a copy of the current (empty) database, then restores, then
      updates the database to its own version. Then log in with your old account.

   If you already made an admin account on the new server: Administration → Maintenance →
   Restore database backup, then the same file. Immich's command-line way is in its guide
   (docs.immich.app → Administration → Backup and Restore); in Memento, Immich's folder is
   `/opt/immich` and its database folder (`DB_DATA_LOCATION`) is `/opt/immich/postgres`.
6. **Restore Memento's database,** on the server:
   ```
   cd /opt/memento-extras && sudo docker compose down
   sudo rm -f /opt/memento-extras/data/data.db-wal /opt/memento-extras/data/data.db-shm
   sudo bash -c 'set -a; . /etc/deep-archive-backup/glacier.env; exec rclone copyto archive_memento_extras:memento-extras.db /opt/memento-extras/data/data.db'
   sudo chown 10001:10001 /opt/memento-extras/data/data.db
   ```
7. **On your computer:** `./memento prod deploy`. It starts everything again, the backup too.
8. **MANUAL, in the browser:** Administration → Job Queues. Run **All** (not Missing: the
   restored database already lists the lost files) for: Extract metadata, Generate Thumbnails,
   then Transcode videos. The last one takes hours.

### If the new server's backup already ran

Then the bucket's current copies of the two databases are the new server's empty ones. The
old ones are still in the bucket, as older versions, for 180 days. Get them back from your
computer (not tried yet). For Memento's database:

```
rclone cryptdecode --reverse glacier_memento: memento-extras.db     # its scrambled name in the bucket
aws s3api list-object-versions --bucket <bucket> --prefix 'memento-extras/<scrambled name>' \
  --query 'Versions[].[LastModified,VersionId,IsLatest]' --output table
                          # pick the newest version from before the new server existed
aws s3api restore-object --bucket <bucket> --key 'memento-extras/<scrambled name>' --version-id <id> \
  --restore-request '{"Days":7,"GlacierJobParameters":{"Tier":"Bulk"}}'
aws s3api head-object --bucket <bucket> --key 'memento-extras/<scrambled name>' --version-id <id> --query Restore
                          # about 48 hours later: ongoing-request="false"
rclone copy glacier_memento:memento-extras.db ~/Downloads/restore/ --s3-version-at '<its LastModified>'
scp ~/Downloads/restore/memento-extras.db ubuntu@photos.example.com:/tmp/
```

`--s3-version-at` makes rclone read the bucket as it was at that time. In step 6, copy
`/tmp/memento-extras.db` to `/opt/memento-extras/data/data.db` (with `sudo cp`) instead of the
`rclone copyto` line.

Immich's database works the same way, with `glacier_crypt:` and `backups/latest.sql.gz` (its
folder in the bucket is `immich/`). In step 5, choose **Upload a backup** and pick the file you
downloaded.

## Limits

- **No iPhone app to download.** You build it yourself on a Mac ([setup-iphone.md](setup-iphone.md));
  the website works on an iPhone's browser.
- **One server.** Everything runs on it: no spare, no load sharing.
- **From your copy of the code, the website and the app are built on your computer,** which needs
  Docker for the website. A [release](#releases) has both ready.
- **On your computer, the Android app builds on a Mac only:** `apps/android/build.sh` finds
  Android's tools through Homebrew. A release builds it on Linux, on GitHub.
- **Immich's database goes off the server weekly,** the photos nightly (see "What's backed up").
- **Restores are slow and cost money:** about two days to thaw, and AWS's download fee.
- **Upgrades are yours to do:** [upgrades.md](upgrades.md).

## Troubleshooting

- **Check lists something "To fill in or fix".** Each line says where to get the value.
  `.env.example` has more.
- **"Out of host capacity" (Oracle).** Oracle has no free ARM server right now. Run setup again
  later; what's already made is kept.
- **`NotAuthorizedOrNotFound` on the first run (Oracle).** A new compartment takes a minute to
  work everywhere. Wait, then run setup again.
- **Setup refuses a plan** that deletes something or makes again what the state has. Check `.env`:
  a part turned off, or another region or account than before?
- **"Host key verification failed", or SSH warns the host's key has changed.** The server was
  rebuilt at the same address: `ssh-keygen -R <address>`, then run the command again.
- **The deploy says "No firewall to open on this server … MANUAL".** Not an error: the server
  has no firewall of its own, so allow ports 80 and 443 in your provider's firewall (or router).
- **The page doesn't open, or the certificate is wrong.** `dig +short photos.example.com` must
  print the server's address, and ports 80 and 443 must be open (the cloud provider's firewall,
  the server's own firewall, your router). Caddy's log: `sudo journalctl -u caddy --since "1 hour ago"`.
- **The page says 502.** Immich is still starting: `cd /opt/immich && sudo docker compose ps`.
- **"The web build is from …" (deploy stops).** The website was built for another Immich
  version: `./memento prod deploy --web`.
- **AI Edit says it's paused.** Google's prepaid balance is used up: add more in AI Studio.
- **Smart search finds nothing.** Its model is still downloading, or it's still working through
  your photos (Job Queues shows it).
- **The backup failed.** `journalctl -u deep-archive-backup --since yesterday` says which copy, and
  why. The next night tries again.

## For an AI agent

- **Never read or print `.env`.** It holds every secret. **Ask the person for the domain**
  (`MEMENTO_DOMAIN`) and the server's SSH address; `./memento prod check` says what's missing
  without showing values.
- **A person runs `./memento prod setup`.** It needs a terminal to type `yes` (or `new server`),
  and shows the two backup passwords once. Don't run it, and never capture its output.
  `./memento prod update <version>` asks for `yes` too: a person runs it.
- **A person** makes the accounts, fills in `.env`, adds the DNS record by hand, makes the admin
  account, and sets Immich's settings in the browser.
- **SSH keys:** the deploy trusts a new server's key by itself. If it stops because a key
  changed, stop and ask the person: they check it's really their rebuilt server, then run
  `ssh-keygen -R <address>`.
- **Stop at the first error** (a non-zero exit, `failed=` above 0, or a "Not ready" from check),
  and report it with its message. Don't change `.env`, the server or Terraform's state to get
  past it.

The first time:

| Step | Command | Check |
|---|---|---|
| 1 | `./memento prod check` | No "To fill in or fix" list: only the "setup fills in" list, ending "Not ready yet: ./memento prod setup fills in the rest." |
| 2 | (the person) `./memento prod setup` | It ends "Memento is at https://… Still by hand (MANUAL):" |
| 3 | `curl -s https://<domain>/api/server/ping` | `{"res":"pong"}` (once the DNS record is there) |
| 4 | `curl -s https://<domain>/extras/health` | `{"ok":true}` |

After a change, in this order:

| Step | Command | Check |
|---|---|---|
| 1 | `./memento prod check` | "Ready: …" |
| 2 | `./memento prod dry-run` | Only the changes you expect, plus the couple that always show "changed". Terraform: no changes, unless you meant one. |
| 3 | `./memento prod deploy` | Ansible's summary at the end: `failed=0` |
| 4 | The two `curl` checks above, and on the server the commands in "Is everything OK?" | All containers healthy; the last backup ended "All copies done" |

Logs on the server: `sudo docker logs --tail 50 memento_extras` (Memento's service: one line per
edit, switch change or error, never the prompts), `journalctl -u deep-archive-backup`,
`journalctl -u caption-night`.

## Not tried yet

- **Path b** (your own server) end to end, including the firewall step on a server that isn't
  Oracle's.
- **x86-64 servers.** The images build for both, but it was tested on an Oracle Ampere (ARM)
  server.
- **`./memento prod setup` making a new Oracle server from nothing.** The Terraform and Ansible
  underneath it were tested on an Oracle Ampere server.
- **Running setup from a Linux computer.**
- **Captioning a library on a machine with a graphics card** (step 12).
- **A full restore** ("Restore everything" above).
- **Releases:** the images and the website were built by a real release run. The Android app built
  on Linux, and a server running a release (`./memento prod update`), weren't checked end to end.
