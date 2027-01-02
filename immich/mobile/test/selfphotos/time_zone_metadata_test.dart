import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/selfphotos/time_zone_metadata.dart';

void main() {
  test('sends the time zone as a UTC offset the server can read', () {
    final item = jsonDecode(jsonEncode(timeZoneMetadataAt(DateTime.utc(2027, 1, 1, 19)))) as Map<String, dynamic>;

    expect(item['key'], 'memento-time-zone');
    expect((item['value'] as Map)['timeZone'], matches(r'^UTC[+-]\d{2}:\d{2}$'));
  });
}
