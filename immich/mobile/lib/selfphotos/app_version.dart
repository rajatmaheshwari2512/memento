import 'package:package_info_plus/package_info_plus.dart';

// The iPhone app file for SideStore carries a version that rises with every Memento release, so SideStore offers
// each one as an update; comparisons with the server's version use the Immich version it was built from.
const _immichVersion = String.fromEnvironment('MEMENTO_IMMICH_VERSION');

Future<String> appImmichVersion() async =>
    _immichVersion.isNotEmpty ? _immichVersion : (await PackageInfo.fromPlatform()).version;
