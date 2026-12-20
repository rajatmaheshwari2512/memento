# Upgrades

**Upgrades are your job.** Nothing updates Memento or Immich on your server by itself, and nobody
else updates your copy. Only Ubuntu's security updates, and Docker's and Caddy's within their
major versions, install on their own (every night at 22:30). Read what changed, try it in dev
first, and keep your backups working.

There are two kinds of upgrade:

- **Memento:** new changes to this repo (its service, the website, the app, the server setup).
- **Immich:** a new Immich release, brought into `immich/`.

## Before any upgrade

1. **The backups work.** On the server, the last backup ended with "All copies done":
   `journalctl -u deep-archive-backup --since yesterday | tail`.
2. **A fresh copy of Immich's database, put aside.** **MANUAL:** Administration → Job Queues →
   Create job → Create Database Dump. It's saved on the server in `/opt/immich/library/backups/`.
   Immich keeps only the last 7 there and deletes older ones, and Deep Archive gets only
   Sunday's, so copy it to a folder of its own:
   ```
   sudo ls -t /opt/immich/library/backups | head -n 1     # the newest: the one you just made
   sudo mkdir -p /opt/before-upgrade
   sudo cp -p /opt/immich/library/backups/<that file> /opt/before-upgrade/
   ```
3. **A copy of Memento's database.** Memento makes one every hour; put the latest aside too:
   ```
   sudo cp -p /opt/memento-extras/data/backup/memento-extras.db /opt/before-upgrade/
   ```

`/opt/before-upgrade/` isn't backed up and nothing deletes it. Remove it yourself once the
upgrade has been fine for a while.

Why: Immich and Memento both update their database when a new version starts, and an older
version can't use the updated one (Memento refuses it, and stops). Going back means putting the
old code **and** the old database back, and losing what changed since. See
[Going back](#going-back).

## Update Memento

If you cloned Memento's repository and want its new changes:

```
git pull
git log --oneline ORIG_HEAD..HEAD     # what came in
./memento prod check                  # new settings in .env.example?
./memento prod dry-run                # what deploy would change on the server; changes nothing
./memento prod deploy
```

- **New settings:** `.env.example` may have new lines. To see which names `.env` doesn't have
  yet (names only, never values):
  `comm -23 <(grep -o '^[A-Z_0-9]*=' .env.example | sort) <(grep -o '^[A-Z_0-9]*=' .env | sort)`.
- **The website:** deploy builds it only when there's no build for this Immich version. If the
  pull changed the website (`git diff --stat ORIG_HEAD HEAD -- immich/web` shows files), use
  `./memento prod deploy --web` to build it again.
- **The app:** if the pull changed it (`git diff --stat ORIG_HEAD HEAD -- immich/mobile`), run
  `./memento android` and install the new APK on each phone.
- **A new Immich version** may come with the pull (`immich_version` in
  `host/roles/immich/defaults/main.yml` changed). Then read Immich's release notes and follow
  [5. Deploy, then check](#5-deploy-then-check) below.
- **Try it in dev first** if the change is big: `./memento dev up`.

If you have your own changes, merge as you would in any git repository; conflicts are yours to
fix.

### If your server runs a release

With `MEMENTO_VERSION` in `.env` ([releases](setup-prod.md#releases)), update to a newer Memento
release instead. Read its notes on the repo's Releases page first.

```
git fetch --tags && git checkout v1.3.0    # your copy must match the release: host/ and immich_version come from it
./memento prod check                       # new settings in .env.example?
./memento prod update v1.3.0               # checks its images, shows what changes, asks for yes, deploys
```

Then install the release's `memento-<version>.apk` on each phone. Going back to an older release
is the same command with its version, but the databases may not allow it: see
[Going back](#going-back).

## Upgrade Immich

Immich's code is in `immich/` as a plain folder: one Immich release, with Memento's changes to
its website and app. It isn't a git submodule. To move to a new release, you take what Immich
changed between your release and the new one, and apply it to that folder. Memento's changes
stay where they are.

The server image is Immich's own, at the version in `immich_version`; Memento's website is
mounted into it (a release's `memento-server` image has it built in). The app is built from
`immich/mobile`. A Memento release tagged after the upgrade's commit has the new Immich version.

### 1. Read the release notes

github.com/immich-app/immich/releases: every release between yours and the new one. Look for
breaking changes, and for changes to `docker-compose.yml`. A patch release (v3.4.1 → v3.4.2) is
usually small. A new major version (v4) can mean real work.

### 2. Bring the new release into `immich/`

Start from a clean working tree (`git status` shows nothing to commit), on a new branch.

```
OLD=v4.0.0 NEW=v4.1.0     # yours (immich_version in host/roles/immich/defaults/main.yml), and the new one
git switch -c upgrade-immich-$NEW
git fetch --depth 1 --no-tags https://github.com/immich-app/immich.git \
  "refs/tags/$OLD:refs/tags/immich-$OLD" "refs/tags/$NEW:refs/tags/immich-$NEW"
git diff --binary --ignore-submodules "immich-$OLD" "immich-$NEW" > /tmp/immich-upgrade.patch
git apply --3way --directory=immich /tmp/immich-upgrade.patch
```

What each line does:

- `git fetch` downloads only the two releases (not Immich's whole history), as the tags
  `immich-<version>`.
- `git diff` writes everything Immich changed between them into one file, pictures included.
- `git apply --directory=immich` applies it inside `immich/`. With `--3way`, a file that Memento
  changed too is merged, not refused.

What you'll see:

- **"Applied patch to '…' cleanly."** for each file that merged by itself.
- **"Applied patch to '…' with conflicts."** where Immich changed lines that Memento changed too.
  Those files have conflict markers (`<<<<<<<`, `=======`, `>>>>>>>`); `git status` lists them
  under "Unmerged paths". Edit each to keep both Immich's change and Memento's, then `git add` it.
  Memento's own code is mostly in `immich/web/src/lib/ai-edit/` and `immich/mobile/lib/selfphotos/`;
  in Immich's own files, most of Memento's lines carry a `SelfPhotos` comment.
- **"error: immich/… : does not exist in index"**, and nothing is applied. Immich changed a file
  that Memento's copy leaves out (`.vscode/settings.json`, for example). Make the patch again
  without it, by adding its path inside Immich's code to the end of the `git diff` line, like
  `-- . ':!.vscode/settings.json'`, then run `git apply` again.

To see everything Memento changes in Immich's code: `git diff --stat "immich-$OLD" HEAD:immich`.

This was tried from v3.4.1 to v3.4.2, where nothing conflicted, and from v3.4.3 to v4.0.0, where
10 website files had conflicts to fix by hand.

### The app's database: Memento's step

The Immich app keeps a small database on the phone. Memento adds one upgrade step to it, always
**the last one**: the `device_checksum` column on the phone-photo and trashed-photo tables, and the
`remote_asset_storage_saver_entity` table with its index. Storage saver needs them to count a phone
photo as backed up by its smaller copy. The step lives in
`immich/mobile/lib/selfphotos/storage_saver/storage_saver_migration.dart`.

| Memento built on | Immich's app ends at | Memento's step |
|---|---|---|
| Immich v3.4.x | 35 | 36 |
| Immich v4.0.x | 37 | 38 |

When a new Immich release raises the app's database version (`schemaVersion` in
`immich/mobile/lib/data/db/main/database.dart`), it clashes with Memento's step: a phone that ran
Memento's step would skip Immich's step of the same number. Before testing:

1. Keep Immich's steps exactly as they are. Move Memento's step to come after Immich's last one,
   and set `schemaVersion` to it.
2. Detect phones that ran Memento's old step. In `database.dart` (marked `SelfPhotos`), a phone at
   Memento's old number whose `local_asset_entity` has `device_checksum` but not the column
   Immich's step of that number adds is treated as if it were one step earlier, so it gets
   Immich's steps first. Update both the number and the column for the new release.
3. Memento's step must be safe to run again: it adds each column only if it's missing, and the
   table and index use `IF NOT EXISTS`.
4. Regenerate the schema files from `immich/mobile`: `mise run codegen:drift:migration` and
   `mise run codegen:drift:schema` (if `mise run` fails, run their commands from
   `immich/mobile/mise.toml` directly). They write `drift_schemas/main/drift_schema_vN.json`; the
   generated `database.steps.dart` and test schemas aren't in git.
5. Run the app's database tests, including `test/drift/main/storage_saver_migration_test.dart`
   (Memento's old step, and Immich's previous steps, up to the new one). Then install the new app
   over the old one on a test phone or emulator, and check its photos still count as backed up.

### 3. Set the new version

1. See whether Immich's compose file changed: `git diff "immich-$OLD" "immich-$NEW" -- docker/docker-compose.yml`.
   If services or folders were renamed, check that Memento's changes on top of it still fit:
   `host/roles/immich/templates/docker-compose.override.yml.j2` (prod) and `deploy/dev/immich.yml`
   (dev).
2. In `host/roles/immich/defaults/main.yml`:
   - `immich_version`: the new version, like `v4.1.0`.
   - `immich_compose_sha256`: the fingerprint of Immich's compose file. These two must print the
     same; dev checks the first, prod the file it downloads:
     ```
     shasum -a 256 immich/docker/docker-compose.yml
     curl -sL https://github.com/immich-app/immich/releases/download/$NEW/docker-compose.yml | shasum -a 256
     ```
     If they differ, the release's file isn't the one in Immich's code (in v4.0.0 the release's
     file has no `@sha256:` pin on the database image). Prod downloads the release's file, so
     copy that one into `immich/docker/docker-compose.yml`.
3. Check `immich/` really is the new release. This must print the new version without its `v`
   (`4.1.0`); the website and app builds stop otherwise:
   `sed -n 's/^  "version": "\(.*\)",$/\1/p' immich/server/package.json | head -n 1`
4. Delete the two tags; they were only for the patch: `git tag -d "immich-$OLD" "immich-$NEW"`.

### Postgres 19 (Immich v4)

Immich v4 keeps its database in Postgres 19; before, it was Postgres 14. Memento's server moved on
2026-12-20 and now runs Immich's own `postgres:19-vectorchord1.5.0` image, from Immich's compose
file.

A server or dev setup still on Postgres 14 must move first: Immich's
`postgres:19-vectorchord1.5.0-upgrade` image moves the database to 19 by itself on its first start.
Memento v1.13.0 and v1.13.1 set it for you, so update to one of those first. That first start takes
longer (`cd /opt/immich && sudo docker compose logs -f database` shows it), and Immich restarts until
the database is ready, which can make the update stop once: run it again. The move keeps the old
files in `/opt/immich/postgres/14.bak`; once everything works, update to the current release and
delete it (`sudo rm -rf /opt/immich/postgres/14.bak`). An older Immich can't use the moved database,
so the copy from [Before any upgrade](#before-any-upgrade) is the way back.

### 4. Test in dev

```
./memento dev up                              # your dev data: tests Immich's database update
./memento dev reset && ./memento dev up       # and from nothing
```

- Try what Memento adds: AI Edit (the free fake), Adjust, Ask, live albums,
  `./memento dev sample-memories`, and Administration → Settings → Memento Features.
- Try the website as prod serves it: `apps/web/build.sh`, then `DEV_WEB=dist ./memento dev up`.
- Memento's service talks to Immich's API (`memento-extras/src/clients/immich.client.ts`). If the
  release notes change any of the calls it makes, check those features closely.

Then commit: `git add immich host/roles/immich/defaults/main.yml` (and any file you fixed), and
`git commit`.

### 5. Deploy, then check

```
apps/web/build.sh             # the website for the new version (dry-run needs it)
./memento prod dry-run        # Immich's new version should show up as a change
./memento prod deploy         # Immich pulls its new images and restarts; deploy waits until it's healthy
./memento android             # then install the new app on each phone
```

Update the phones soon: Immich's app warns when the server is a different version.

After it:

- The site opens, you can log in, the timeline, search and videos work.
- `curl -s https://photos.example.com/api/server/ping` answers `{"res":"pong"}`, and
  `curl -s https://photos.example.com/extras/health` answers `{"ok":true}`.
- Memento's features work: the AI Edit and Adjust buttons, Ask, live albums, and Administration →
  Settings → Memento Features.
- Administration → Job Queues: nothing piling up or failing.
- The app logs in, and its backup uploads new photos.
- The next morning: the backup ended "All copies done", and the night captions ran
  (`journalctl -u caption-night --since yesterday | tail -1`).

## Going back

Fixing forward is usually easier. Going back loses everything that changed since the upgrade.
It hasn't been tried. If you must:

- **Immich:** an older version can't use a database a newer one has updated, so it goes back
  with the copy in `/opt/before-upgrade/`.
  1. On your computer, put the old code back (`git revert`, or check out the commit before; with
     a release, check out the older release and set its version in `MEMENTO_VERSION`).
  2. On the server, check the copy is there (`sudo ls -l /opt/before-upgrade`), then remove
     Immich's database and put the copy where Immich looks for backups:
     ```
     cd /opt/immich && sudo docker compose down
     sudo rm -rf /opt/immich/postgres
     sudo cp -p /opt/before-upgrade/<the dump> /opt/immich/library/backups/
     ```
  3. On your computer: `./memento prod deploy`. The old Immich starts with an empty database.
  4. **MANUAL, in the browser:** on the welcome page, click **Restore From Backup** and choose
     that dump, as in setup-prod.md's [restore steps](setup-prod.md#restore-everything-the-servers-disk-is-lost)
     (step 5).
- **Memento:** an older version refuses a database a newer one has updated. Put the old code back,
  then on the server put the copy you set aside back, and deploy:
  ```
  cd /opt/memento-extras && sudo docker compose down
  sudo rm -f /opt/memento-extras/data/data.db-wal /opt/memento-extras/data/data.db-shm
  sudo cp /opt/before-upgrade/memento-extras.db /opt/memento-extras/data/data.db
  sudo chown 10001:10001 /opt/memento-extras/data/data.db
  ```
  Then `./memento prod deploy` on your computer.

## Everything else

- **Ubuntu, Docker and Caddy** update themselves every night at 22:30, but Docker and Caddy only
  within their major versions. A new major version waits until you change
  `docker_major_versions` (`host/roles/docker/defaults/main.yml`) or Caddy's pin
  (`host/roles/caddy/tasks/main.yml`), then deploy, in the daytime.
- **A new Linux kernel** needs a reboot, by hand: `ls /var/run/reboot-required && sudo reboot`.
- **The models** (the night captions' and Ask's) and **rclone** are pinned to exact versions and
  checked by fingerprint: `host/roles/memento_extras/defaults/main.yml` and
  `host/roles/backup/defaults/main.yml`. They change only when you change them.
