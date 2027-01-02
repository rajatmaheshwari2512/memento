import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { freePort, Service } from "./helpers.ts";

const dataDir = mkdtempSync(join(tmpdir(), "memento-db-"));
process.env.DATA_DIR = dataDir;
process.env.GEMINI_API_KEY = "test";
process.env.MEMENTO_SECRET ??= "A".repeat(44);
const { BASELINE_VERSION, MIGRATIONS } = await import("../src/db/migrations.ts");
const { migrate } = await import("../src/db/database.ts");

const version = (db: DatabaseSync) => (db.prepare("PRAGMA user_version").get() as any).user_version;
const schema = (db: DatabaseSync) => db.prepare("SELECT type, name, sql FROM sqlite_master ORDER BY name").all().map((r) => ({ ...r }));

test("a fresh database is migrated to version 16", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  assert.equal(BASELINE_VERSION, 12);
  assert.equal(version(db), 16);
  assert.ok(schema(db).some((o) => o.name === "captions_fts"));
  assert.ok(schema(db).some((o) => o.name === "backup_settings"));
  assert.ok(schema(db).some((o) => o.name === "nudity_checks"));
  assert.ok(schema(db).some((o) => o.name === "nudity_switch"));
});

test("a database already at version 16 is left exactly as it is", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  db.exec("INSERT INTO flags VALUES ('a.b', 'true', 't', 'admin')");
  const before = schema(db);
  migrate(db, MIGRATIONS);
  assert.equal(version(db), 16);
  assert.deepEqual(schema(db), before);
  assert.equal((db.prepare("SELECT count(*) AS n FROM flags").get() as any).n, 1);
});

test("a version-12 database with data is updated, and every row stays", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS.slice(0, 1));
  assert.equal(version(db), 12);
  db.exec(`
    INSERT INTO flags VALUES ('gemini.enabled', 'false', 't', 'admin');
    INSERT INTO user_keys VALUES ('u1', 'k1', 'sealed', 't');
    INSERT INTO edits (id, user_id, asset_id, day, created_at, model, status, prompt_chars) VALUES ('e1', 'u1', 'a1', '2026-11-01', 't', 'm', 'done', 10);
    INSERT INTO live_albums (id, user_id, album_id, album_name, match, created_at, updated_at) VALUES ('l1', 'u1', 'al1', 'Family', 'all', 't', 't');
    INSERT INTO live_album_people VALUES ('l1', 'p1', 'include');
    INSERT INTO memory_users (user_id, created_at, updated_at) VALUES ('u1', 't', 't');
    INSERT INTO themed_memories (id, user_id, theme, theme_key, status, made_on, created_at) VALUES (1, 'u1', 'month', 'month:2026-10', 'created', '2026-11-01', 't');
    INSERT INTO creation_cards (id, user_id, themed_memory_id, week, status, memory_id, created_at, updated_at, attempts, next_at) VALUES (7, 'u1', 1, '2026-11-01', 'created', 'm1', 't1', 't2', 2, 't3');
    INSERT INTO creation_cards (id, user_id, themed_memory_id, week, status, created_at, updated_at) VALUES (8, 'u1', 1, '2026-11-08', 'waiting', 't', 't');
    INSERT INTO creation_cards (id, user_id, themed_memory_id, week, status, created_at, updated_at, extra) VALUES (9, 'u1', 1, '2026-11-01', 'created', 't', 't', 1);
    INSERT INTO creation_jobs (id, user_id, themed_memory_id, kind, inputs, state, rank, next_at, created_at, updated_at, card_id) VALUES (1, 'u1', 1, 'collage', '[]', 'done', 1.5, 't', 't', 't', 7);
    INSERT INTO creation_jobs (id, user_id, themed_memory_id, kind, inputs, state, rank, next_at, created_at, updated_at, card_id) VALUES (2, 'u1', 1, 'recap', '[]', 'proposed', 0.5, 't', 't', 't', NULL);
    INSERT INTO noise_jobs (id, user_id, asset_id, state, step, copy_id, video_ms, created_at) VALUES ('n1', 'u1', 'v1', 'running', 'cleaning', NULL, 5000, 't');
    INSERT INTO noise_jobs (id, user_id, asset_id, state, step, copy_id, created_at) VALUES ('n2', 'u1', 'v2', 'done', NULL, 'c2', 't');
  `);
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r }));
  const without = (table: string, column: string) => rows(table).map(({ [column]: _, ...rest }) => rest);
  const tables = ["flags", "user_keys", "edits", "live_albums", "live_album_people", "memory_users", "themed_memories", "creation_cards", "creation_jobs"];
  const before = Object.fromEntries(tables.map((t) => [t, rows(t)]));
  const noiseBefore = without("noise_jobs", "step");
  assert.equal(rows("noise_jobs")[0]!.step, "cleaning");
  migrate(db, MIGRATIONS);
  assert.equal(version(db), 16);
  assert.deepEqual(Object.fromEntries(tables.map((t) => [t, rows(t)])), before);
  assert.deepEqual(rows("noise_jobs"), noiseBefore);
  assert.equal(rows("creation_cards").length, 3);
  assert.deepEqual(rows("creation_jobs").map((j) => j.card_id), [7, null]);
  assert.ok(!("step" in rows("noise_jobs")[0]!));
  db.exec("INSERT INTO backup_settings VALUES ('u1', 'saver', 't')");
  assert.throws(() => db.exec("INSERT INTO backup_settings VALUES ('u2', 'low', 't')"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO backup_settings VALUES ('u1', 'original', 't')"), /UNIQUE|PRIMARY/);
  db.exec("INSERT INTO themed_memories (id, user_id, theme, theme_key, status, made_on, created_at) VALUES (2, 'u1', 'topic', 'topic:food:2026-11-29', 'created', '2026-11-29', 't')");
  assert.throws(() => db.exec("INSERT INTO themed_memories (id, user_id, theme, theme_key, status, made_on, created_at) VALUES (3, 'u1', 'cats', 'x', 'created', 't', 't')"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO themed_memories (id, user_id, theme, theme_key, status, made_on, created_at) VALUES (4, 'u1', 'month', 'month:2026-10', 'created', 't', 't')"), /UNIQUE/);
  assert.ok(schema(db).some((o) => o.name === "themed_memories_user_made"));
  assert.ok(!schema(db).some((o) => o.name === "themed_memories_new"));
  db.exec("PRAGMA foreign_keys = ON; DELETE FROM themed_memories WHERE id = 1;");
  assert.equal(rows("creation_cards").length, 0, "cards still follow their memory");
  assert.equal(rows("creation_jobs").length, 0, "creations still follow their memory");
});

test("a version-15 database with data is updated to 16, every row stays, and the nudity tables start empty", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS.slice(0, 4));
  assert.equal(version(db), 15);
  db.exec(`
    INSERT INTO flags VALUES ('captions.enabled', 'false', 't', 'admin');
    INSERT INTO captions (id, asset_id, owner_id, caption, model, created_at) VALUES (5, 'a1', 'u1', 'A dog.', 'm', 't');
    INSERT INTO caption_tags VALUES (5, 'Pet');
    INSERT INTO memory_users (user_id, created_at, updated_at) VALUES ('u1', 't', 't');
    INSERT INTO themed_memories (id, user_id, theme, theme_key, status, made_on, created_at) VALUES (1, 'u1', 'topic', 'topic:food:2026-11-29', 'created', '2026-11-29', 't');
    INSERT INTO themed_memory_assets VALUES (1, 'a1');
    INSERT INTO asset_quality VALUES ('a1', 20.5, 120, 3, 250, 't');
    INSERT INTO backup_settings VALUES ('u1', 'saver', 't');
  `);
  const rows = (table: string) => db.prepare(`SELECT * FROM ${table}`).all().map((r) => ({ ...r }));
  const tables = ["flags", "captions", "caption_tags", "memory_users", "themed_memories", "themed_memory_assets", "asset_quality", "backup_settings"];
  const before = Object.fromEntries(tables.map((t) => [t, rows(t)]));
  migrate(db, MIGRATIONS);
  assert.equal(version(db), 16);
  assert.deepEqual(Object.fromEntries(tables.map((t) => [t, rows(t)])), before);
  assert.deepEqual([rows("nudity_checks"), rows("nudity_switch")], [[], []]);
  const check = "INSERT INTO nudity_checks (asset_id, owner_id, state, models, source, checked_at) VALUES";
  db.exec(`${check} ('a1', 'u1', 'kept_out', 'm', 'trial', 't')`);
  assert.equal(rows("nudity_checks")[0]!.tries, 0);
  assert.throws(() => db.exec(`${check} ('a2', 'u1', 'maybe', 'm', 'scan', 't')`), /CHECK/);
  assert.throws(() => db.exec(`${check} ('a3', 'u1', 'clear', 'm', 'guess', 't')`), /CHECK/);
  assert.throws(() => db.exec(`${check} ('a1', 'u1', 'clear', 'm', 'scan', 't')`), /UNIQUE|PRIMARY/);
  db.exec("INSERT INTO nudity_switch VALUES (1, 't')");
  assert.throws(() => db.exec("INSERT INTO nudity_switch VALUES (2, 't')"), /CHECK/);
});

test("a database at versions 1 to 11 is refused, and left alone", () => {
  for (let v = 1; v <= 11; v++) {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE edits (id TEXT); PRAGMA user_version = ${v}`);
    assert.throws(() => migrate(db, MIGRATIONS), /too old.*fresh database/s, `version ${v}`);
    assert.equal(version(db), v);
    assert.deepEqual(schema(db).map((o) => o.name), ["edits"]);
  }
});

test("a database from a newer version is refused", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA user_version = 99");
  assert.throws(() => migrate(db, MIGRATIONS), /newer version/);
  assert.equal(version(db), 99);
});

test("steps after the baseline are numbered from 13 and applied in order, once", () => {
  assert.equal(MIGRATIONS[1]!.name, "13: backup quality");
  assert.equal(MIGRATIONS[2]!.name, "14: drop the unused noise step");
  assert.equal(MIGRATIONS[3]!.name, "15: more themed memory themes");
  assert.equal(MIGRATIONS[4]!.name, "16: nudity checks");
  const steps = [
    ...MIGRATIONS,
    { name: "17: a", run: (d: DatabaseSync) => d.exec("CREATE TABLE a (x)") },
    { name: "18: b", run: (d: DatabaseSync) => d.exec("CREATE TABLE b (x)") },
  ];
  const old = new DatabaseSync(":memory:");
  migrate(old, MIGRATIONS);
  migrate(old, steps);
  assert.equal(version(old), 18);
  migrate(old, steps);
  assert.equal(version(old), 18);
  const fresh = new DatabaseSync(":memory:");
  migrate(fresh, steps);
  assert.equal(version(fresh), 18);
  assert.deepEqual(schema(fresh), schema(old));
});

test("a failed step changes nothing", () => {
  const fresh = new DatabaseSync(":memory:");
  assert.throws(() => migrate(fresh, [{ name: "bad", run: (d) => d.exec("CREATE TABLE t (x); INSERT INTO nowhere VALUES (1);") }]), /bad/);
  assert.equal(version(fresh), 0);
  assert.equal((fresh.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 't'").get() as any).n, 0);
});

test("the rules are enforced: allowed values only, no links to nothing, deleting a live album deletes its people and photos", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db, MIGRATIONS);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("INSERT INTO live_albums (id, user_id, album_id, album_name, match, created_at, updated_at) VALUES ('l1', 'u1', 'a1', 'Family', 'all', 't', 't')");
  db.exec("INSERT INTO live_album_people VALUES ('l1', 'p1', 'include')");
  db.exec("INSERT INTO live_album_seen VALUES ('l1', 'x1', 'added', NULL, 't')");
  assert.throws(() => db.exec("UPDATE live_albums SET match = 'some'"), /CHECK/);
  assert.throws(() => db.exec("UPDATE live_albums SET since = 'last year'"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO live_album_people VALUES ('l1', 'p2', 'maybe')"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO live_album_people VALUES ('l1', 'p1', 'exclude')"), /UNIQUE|PRIMARY/);
  assert.throws(() => db.exec("INSERT INTO live_album_people VALUES ('nope', 'p2', 'include')"), /FOREIGN KEY/);
  db.exec("DELETE FROM live_albums WHERE id = 'l1'");
  assert.equal((db.prepare("SELECT count(*) AS n FROM live_album_people").get() as any).n, 0);
  assert.equal((db.prepare("SELECT count(*) AS n FROM live_album_seen").get() as any).n, 0);
});

test("the service starts on a brand-new data folder (it makes the folder and the database)", async () => {
  const fresh = join(dataDir, "new", "data");
  const service = new Service(await freePort(), { DATA_DIR: fresh, IMMICH_URL: "http://127.0.0.1:9", GEMINI_API_KEY: "test" });
  await service.start();
  try {
    assert.equal((await fetch(`${service.base}/health`)).status, 200);
    assert.ok(existsSync(join(fresh, "data.db")));
  } finally {
    await service.stop();
  }
});
