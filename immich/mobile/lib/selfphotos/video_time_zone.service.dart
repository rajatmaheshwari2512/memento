import 'package:collection/collection.dart';
import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/domain/services/user.service.dart';
import 'package:immich_mobile/extensions/duration_extensions.dart';
import 'package:immich_mobile/infrastructure/repositories/remote_asset.repository.dart';
import 'package:immich_mobile/providers/infrastructure/db.provider.dart';
import 'package:immich_mobile/providers/infrastructure/user.provider.dart';
import 'package:immich_mobile/repositories/asset_api.repository.dart';
import 'package:logging/logging.dart';

final videoTimeZoneServiceProvider = Provider(
  (ref) => VideoTimeZoneService(
    ref.watch(userServiceProvider),
    ref.watch(driftProvider).remoteAssetRepository,
    ref.watch(assetApiRepositoryProvider),
  ),
);

Duration _phoneOffsetAt(DateTime time) => time.toLocal().timeZoneOffset;

class VideoTimeZoneService {
  final UserService _userService;
  final RemoteAssetRepository _remoteAssetRepository;
  final AssetApiRepository _assetApiRepository;
  final Duration Function(DateTime time) _offsetAt;
  final int _chunkSize;
  final _log = Logger('VideoTimeZoneService');
  final _sent = <String>{};
  bool _running = false;

  VideoTimeZoneService(
    this._userService,
    this._remoteAssetRepository,
    this._assetApiRepository, {
    this._offsetAt = _phoneOffsetAt,
    this._chunkSize = 500,
  });

  Future<void> fixVideosStoredAsUtc() async {
    if (_running) {
      return;
    }
    _running = true;
    try {
      final user = _userService.tryGetMyUser();
      if (user == null) {
        return;
      }

      final idsByTimeZone = <String, List<String>>{};
      for (final (id, dateTimeOriginal) in await _remoteAssetRepository.getVideosStoredAsUtc(user.id)) {
        final offset = _offsetAt(dateTimeOriginal);
        if (offset != Duration.zero && !_sent.contains(id)) {
          idsByTimeZone.putIfAbsent('UTC${offset.formatAsOffset()}', () => []).add(id);
        }
      }

      for (final MapEntry(key: timeZone, value: ids) in idsByTimeZone.entries) {
        for (final chunk in ids.slices(_chunkSize)) {
          try {
            await _assetApiRepository.update(chunk, timeZone: .some(timeZone));
            _sent.addAll(chunk);
          } catch (error, stackTrace) {
            _log.warning('Could not set the time zone of a batch of videos stored as UTC', error, stackTrace);
          }
        }
      }
    } catch (error, stackTrace) {
      _log.warning('Could not set the time zone of videos stored as UTC', error, stackTrace);
    } finally {
      _running = false;
    }
  }
}
