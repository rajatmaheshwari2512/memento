import 'package:drift/drift.dart';
import 'package:immich_mobile/data/db/main/database.steps.dart';

Future<Set<String>> _columns(GeneratedDatabase db, String table) async =>
    (await db.customSelect('PRAGMA table_info($table)').get()).map((row) => row.read<String>('name')).toSet();

/// True for a database at user_version 36 made by Memento's v3 app, whose step 36 added the
/// Storage saver schema instead of Immich's step 36.
Future<bool> hasMementoV36Schema(GeneratedDatabase db) async {
  final columns = await _columns(db, 'local_asset_entity');
  return columns.contains('device_checksum') && !columns.contains('unsupported');
}

/// Adds the Storage saver schema, skipping what is already there.
Future<void> addStorageSaverSchema(GeneratedDatabase db, Migrator m, Schema38 v38) async {
  await m.createTable(v38.remoteAssetStorageSaverEntity);
  await m.createIndex(v38.idxRemoteAssetStorageSaverOriginalChecksum);
  final checksumColumns = [
    (v38.localAssetEntity, v38.localAssetEntity.deviceChecksum),
    (v38.trashedLocalAssetEntity, v38.trashedLocalAssetEntity.deviceChecksum),
  ];
  for (final (table, column) in checksumColumns) {
    if (!(await _columns(db, table.actualTableName)).contains(column.name)) {
      await m.addColumn(table, column);
    }
  }
}
