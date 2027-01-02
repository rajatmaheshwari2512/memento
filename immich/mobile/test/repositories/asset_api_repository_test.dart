import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/repositories/asset_api.repository.dart';
import 'package:mocktail/mocktail.dart';
import 'package:openapi/api.dart';

class _MockAssetsApi extends Mock implements AssetsApi {}

class _MockStacksApi extends Mock implements StacksApi {}

class _MockTrashApi extends Mock implements TrashApi {}

void main() {
  late _MockAssetsApi api;
  late AssetApiRepository repo;

  setUpAll(() {
    registerFallbackValue(AssetBulkUpdateDto(ids: const []));
  });

  setUp(() {
    api = _MockAssetsApi();
    repo = AssetApiRepository(api, _MockStacksApi(), _MockTrashApi());
    when(() => api.updateAssets(any())).thenAnswer((_) async {});
  });

  Map<String, dynamic> sentJson() =>
      (verify(() => api.updateAssets(captureAny())).captured.single as AssetBulkUpdateDto).toJson();

  test('update sends the time zone with the ids', () async {
    await repo.update(['a1', 'a2'], timeZone: const .some('UTC+05:30'));

    final json = sentJson();
    expect(json['ids'], ['a1', 'a2']);
    expect(json['timeZone'], 'UTC+05:30');
  });

  test('update leaves the time zone out when none is given', () async {
    await repo.update(['a1'], isFavorite: const .some(true));

    expect(sentJson(), isNot(contains('timeZone')));
  });
}
