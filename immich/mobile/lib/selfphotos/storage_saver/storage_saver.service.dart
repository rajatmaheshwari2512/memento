import 'package:immich_mobile/selfphotos/extras_client.dart';

enum BackupQuality {
  original,
  saverHigh,
  saver;

  factory BackupQuality.fromJson(Object? json) {
    final quality = json is Map ? json['quality'] : null;
    return values.firstWhere((value) => value.name == quality, orElse: () => original);
  }

  int? get videoBitrate => switch (this) {
    original => null,
    saverHigh => 8000000,
    saver => 4000000,
  };

  int? get videoShortSide => switch (this) {
    original => null,
    saverHigh => 1440,
    saver => 1080,
  };
}

class StorageSaverService {
  final ExtrasClient _client;

  const StorageSaverService([this._client = const ExtrasClient()]);

  Future<BackupQuality> quality() async => BackupQuality.fromJson(await _client.send('GET', '/backup/settings'));

  Future<BackupQuality> change(BackupQuality quality) async =>
      BackupQuality.fromJson(await _client.send('PUT', '/backup/settings', body: {'quality': quality.name}));

  Future<BackupQuality> backupQuality() async {
    final flags = MementoFlags.fromJson(await _client.send('GET', '/flags'));
    return flags.storageSaver ? quality() : BackupQuality.original;
  }
}
