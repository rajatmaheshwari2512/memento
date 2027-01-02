import 'package:immich_mobile/domain/models/asset/asset_metadata.model.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/extensions/duration_extensions.dart';

RemoteAssetMetadataItem timeZoneMetadataAt(DateTime createdAt) => RemoteAssetMetadataItem(
  key: RemoteAssetMetadataKey.timeZone,
  value: RemoteAssetTimeZoneMetadata(timeZone: 'UTC${createdAt.toLocal().timeZoneOffset.formatAsOffset()}'),
);

RemoteAssetMetadataItem? timeZoneMetadata(LocalAsset asset) =>
    asset.type == AssetType.video ? timeZoneMetadataAt(asset.createdAt) : null;
