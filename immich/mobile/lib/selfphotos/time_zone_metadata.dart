import 'package:immich_mobile/domain/models/asset/asset_metadata.model.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/extensions/duration_extensions.dart';

RemoteAssetMetadataItem? timeZoneMetadata(LocalAsset asset) {
  if (asset.type != AssetType.video) {
    return null;
  }
  return RemoteAssetMetadataItem(
    key: RemoteAssetMetadataKey.timeZone,
    value: RemoteAssetTimeZoneMetadata(timeZone: 'UTC${asset.createdAt.toLocal().timeZoneOffset.formatAsOffset()}'),
  );
}
