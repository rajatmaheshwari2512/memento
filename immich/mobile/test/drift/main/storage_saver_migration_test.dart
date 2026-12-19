import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:drift_dev/api/migrations_native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/data/db/main/database.dart';

import 'generated/schema.dart';
import 'memento/schema_v36.dart' as memento_v36;

const _rows = '''
  INSERT INTO user_entity (id, name, email) VALUES ('user-1', 'User', 'user@example.com');
  INSERT INTO remote_asset_entity (id, name, type, checksum, owner_id, visibility) VALUES ('remote-1', 'copy.jpg', 1, 'copy', 'user-1', 0);
  INSERT INTO remote_album_entity (id, name, "order") VALUES ('album-1', 'Album', 0);
  INSERT INTO local_asset_entity (id, name, type, checksum) VALUES ('local-1', 'photo.jpg', 1, 'copy');
  INSERT INTO trashed_local_asset_entity (id, name, type, album_id, source, checksum) VALUES ('trashed-1', 'old.jpg', 1, 'camera', 0, 'old-copy');
''';

const _mementoRows = '''
  UPDATE local_asset_entity SET device_checksum = 'original' WHERE id = 'local-1';
  UPDATE trashed_local_asset_entity SET device_checksum = 'old-original' WHERE id = 'trashed-1';
  INSERT INTO remote_asset_storage_saver_entity (asset_id, original_checksum) VALUES ('remote-1', 'original');
''';

Future<Map<String, Object?>> _row(Drift db, String sql) async => (await db.customSelect(sql).getSingle()).data;

void main() {
  driftRuntimeOptions.dontWarnAboutMultipleDatabases = true;
  late SchemaVerifier verifier;

  setUpAll(() => verifier = SchemaVerifier(GeneratedHelper()));

  Future<void> expectKeptRows(Drift db, {String? deviceChecksum, String? trashedDeviceChecksum}) async {
    expect(
      await _row(db, "SELECT checksum, device_checksum, unsupported FROM local_asset_entity WHERE id = 'local-1'"),
      {'checksum': 'copy', 'device_checksum': deviceChecksum, 'unsupported': 0},
    );
    expect(await _row(db, "SELECT checksum, device_checksum FROM trashed_local_asset_entity WHERE id = 'trashed-1'"), {
      'checksum': 'old-copy',
      'device_checksum': trashedDeviceChecksum,
    });
    expect(await _row(db, "SELECT name, is_pinned FROM remote_album_entity WHERE id = 'album-1'"), {
      'name': 'Album',
      'is_pinned': 0,
    });
  }

  Future<void> expectMementoDataKept(Drift db) async {
    await verifier.migrateAndValidate(db, 38);
    await expectKeptRows(db, deviceChecksum: 'original', trashedDeviceChecksum: 'old-original');
    final storageSaver = await db
        .customSelect('SELECT asset_id, original_checksum FROM remote_asset_storage_saver_entity')
        .get();
    expect(storageSaver.map((row) => row.data), [
      {'asset_id': 'remote-1', 'original_checksum': 'original'},
    ]);
  }

  test("Memento's v36 from a fresh install gets Immich's 36 and 37 and keeps its Storage saver data", () async {
    final dir = await Directory.systemTemp.createTemp('memento_v36');
    addTearDown(() => dir.delete(recursive: true));
    final file = File('${dir.path}/db.sqlite');

    final old = memento_v36.DatabaseAtV36(NativeDatabase(file));
    for (final statement in '$_rows$_mementoRows'.split(';').map((s) => s.trim()).where((s) => s.isNotEmpty)) {
      await old.customStatement(statement);
    }
    expect((await old.customSelect('PRAGMA user_version').getSingle()).read<int>('user_version'), 36);
    await old.close();

    final db = Drift(NativeDatabase(file));
    addTearDown(db.close);
    await expectMementoDataKept(db);
  });

  test("Memento's v36 reached from v35 gets Immich's 36 and 37 and keeps its Storage saver data", () async {
    final schema = await verifier.schemaAt(35);
    schema.rawDatabase.execute('''
      ALTER TABLE local_asset_entity ADD COLUMN device_checksum TEXT NULL;
      ALTER TABLE trashed_local_asset_entity ADD COLUMN device_checksum TEXT NULL;
      CREATE TABLE IF NOT EXISTS "remote_asset_storage_saver_entity" ("asset_id" TEXT NOT NULL REFERENCES remote_asset_entity (id) ON DELETE CASCADE, "original_checksum" TEXT NOT NULL, PRIMARY KEY ("asset_id")) WITHOUT ROWID, STRICT;
      CREATE INDEX IF NOT EXISTS idx_remote_asset_storage_saver_original_checksum ON remote_asset_storage_saver_entity (original_checksum);
      PRAGMA user_version = 36;
      $_rows
      $_mementoRows
    ''');

    final db = Drift(schema.newConnection());
    addTearDown(db.close);
    await expectMementoDataKept(db);
  });

  for (final from in const [35, 36]) {
    test("Immich's v$from gets the Storage saver schema and keeps its rows", () async {
      final schema = await verifier.schemaAt(from);
      schema.rawDatabase.execute(_rows);

      final db = Drift(schema.newConnection());
      addTearDown(db.close);
      await verifier.migrateAndValidate(db, 38);

      await expectKeptRows(db);
      expect(await db.customSelect('SELECT * FROM remote_asset_storage_saver_entity').get(), isEmpty);
    });
  }
}
