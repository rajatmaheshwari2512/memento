// Types are used for direct JSON serialization
// ignore_for_file: unused-code

import 'package:freezed_annotation/freezed_annotation.dart';

part 'asset_metadata.model.freezed.dart';

enum RemoteAssetMetadataKey {
  mobileApp("mobile-app"),
  storageSaver("memento-storage-saver"),
  timeZone("memento-time-zone");

  final String key;

  const RemoteAssetMetadataKey(this.key);
}

abstract class RemoteAssetMetadataValue {
  const RemoteAssetMetadataValue();

  Map<String, dynamic> toJson();
}

class RemoteAssetMetadataItem {
  final RemoteAssetMetadataKey key;
  final RemoteAssetMetadataValue value;

  const RemoteAssetMetadataItem({required this.key, required this.value});

  Map<String, Object?> toJson() {
    return {'key': key.key, 'value': value};
  }
}

@freezed
abstract class RemoteAssetMobileAppMetadata extends RemoteAssetMetadataValue with _$RemoteAssetMobileAppMetadata {
  const factory RemoteAssetMobileAppMetadata({
    String? cloudId,
    String? createdAt,
    String? adjustmentTime,
    String? latitude,
    String? longitude,
  }) = _RemoteAssetMobileAppMetadata;

  const RemoteAssetMobileAppMetadata._();

  @override
  Map<String, dynamic> toJson() => {
    'iCloudId': ?cloudId,
    'createdAt': ?createdAt,
    'adjustmentTime': ?adjustmentTime,
    'latitude': ?latitude,
    'longitude': ?longitude,
  };
}

@freezed
abstract class RemoteAssetStorageSaverMetadata extends RemoteAssetMetadataValue with _$RemoteAssetStorageSaverMetadata {
  const factory RemoteAssetStorageSaverMetadata({required String originalChecksum, required String quality}) =
      _RemoteAssetStorageSaverMetadata;

  const RemoteAssetStorageSaverMetadata._();

  @override
  Map<String, dynamic> toJson() => {'originalChecksum': originalChecksum, 'quality': quality};
}

@freezed
abstract class RemoteAssetTimeZoneMetadata extends RemoteAssetMetadataValue with _$RemoteAssetTimeZoneMetadata {
  const factory RemoteAssetTimeZoneMetadata({required String timeZone}) = _RemoteAssetTimeZoneMetadata;

  const RemoteAssetTimeZoneMetadata._();

  @override
  Map<String, dynamic> toJson() => {'timeZone': timeZone};
}
