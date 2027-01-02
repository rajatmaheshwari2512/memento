import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:immich_mobile/domain/models/asset/base_asset.model.dart';
import 'package:immich_mobile/domain/models/user.model.dart';
import 'package:immich_mobile/extensions/duration_extensions.dart';
import 'package:immich_mobile/infrastructure/repositories/remote_asset.repository.dart';
import 'package:immich_mobile/selfphotos/video_time_zone.service.dart';
import 'package:immich_mobile/utils/option.dart';
import 'package:mocktail/mocktail.dart';

import '../fixtures/user.stub.dart';
import '../medium/repository_context.dart';
import '../repository.mocks.dart';
import '../service.mocks.dart';

const _phoneOffset = Duration(hours: 2);

void main() {
  late MediumRepositoryContext ctx;
  late MockUserService userService;
  late MockAssetApiRepository assetApiRepository;
  late UserDto user;
  final takenAt = DateTime.utc(2027, 1, 1, 19, 3, 1);

  setUpAll(() {
    registerFallbackValue(const Option<String>.none());
  });

  setUp(() async {
    ctx = MediumRepositoryContext();
    userService = MockUserService();
    assetApiRepository = MockAssetApiRepository();
    user = UserStub.admin;
    await ctx.newUser(id: user.id);
    when(() => userService.tryGetMyUser()).thenReturn(user);
    when(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone'))).thenAnswer((_) => Future.value());
  });

  tearDown(() async {
    await ctx.dispose();
  });

  VideoTimeZoneService sut({Duration Function(DateTime time)? offsetAt, int chunkSize = 500}) => VideoTimeZoneService(
    userService,
    RemoteAssetRepository(ctx.db),
    assetApiRepository,
    offsetAt: offsetAt ?? (_) => _phoneOffset,
    chunkSize: chunkSize,
  );

  Future<String> newVideo({
    String? ownerId,
    String name = 'PXL_20270101_190301.mp4',
    AssetType type = AssetType.video,
    AssetVisibility visibility = AssetVisibility.timeline,
    DateTime? deletedAt,
    Option<DateTime>? dateTimeOriginal,
    String timeZone = 'UTC',
    double? latitude,
    double? longitude,
  }) async {
    final asset = await ctx.newRemoteAsset(
      ownerId: ownerId ?? user.id,
      name: name,
      type: type,
      visibility: visibility,
      deletedAt: deletedAt,
    );
    await ctx.newRemoteExif(
      assetId: asset.id,
      dateTimeOriginal: (dateTimeOriginal ?? Option.some(takenAt)).unwrapOrNull,
      timeZone: timeZone,
      latitude: latitude,
      longitude: longitude,
    );
    return asset.id;
  }

  List<(List<String>, String)> sentUpdates() {
    final captured = verify(
      () => assetApiRepository.update(captureAny(), timeZone: captureAny(named: 'timeZone')),
    ).captured;
    return [
      for (var i = 0; i < captured.length; i += 2)
        (captured[i] as List<String>, (captured[i + 1] as Option<String>).unwrapOrNull!),
    ];
  }

  test('sends a UTC video without a location with the phone\'s zone at its capture time', () async {
    final id = await newVideo();

    await VideoTimeZoneService(userService, RemoteAssetRepository(ctx.db), assetApiRepository).fixVideosStoredAsUtc();

    final [(ids, timeZone)] = sentUpdates();
    expect(ids, [id]);
    expect(timeZone, matches(r'^UTC[+-]\d{2}:\d{2}$'));
    expect(timeZone, 'UTC${takenAt.toLocal().timeZoneOffset.formatAsOffset()}');
  }, skip: takenAt.toLocal().timeZoneOffset == Duration.zero ? 'needs a machine zone that is not UTC' : false);

  test('picks only the user\'s own zone-less videos in the timeline or archive', () async {
    final timeline = await newVideo();
    final archived = await newVideo(visibility: AssetVisibility.archive);
    await newVideo(latitude: 48.85, longitude: 2.35);
    await newVideo(timeZone: 'Europe/Paris');
    await newVideo(dateTimeOriginal: const Option.none());
    await newVideo(name: 'MOV00001.AVI');
    await newVideo(name: 'VID_0001.3gp');
    await newVideo(ownerId: (await ctx.newUser()).id);
    await newVideo(type: AssetType.image, name: 'PXL_20270101_190301.jpg');
    await newVideo(deletedAt: DateTime.now());
    await newVideo(visibility: AssetVisibility.hidden);

    await sut().fixVideosStoredAsUtc();

    final [(ids, timeZone)] = sentUpdates();
    expect(ids, unorderedEquals([timeline, archived]));
    expect(timeZone, 'UTC+02:00');
  });

  test('groups videos by zone and sends them in chunks', () async {
    final summer = DateTime.utc(2026, 7, 1);
    final winter = DateTime.utc(2026, 12, 1);
    final summerIds = [for (var i = 0; i < 3; i++) await newVideo(dateTimeOriginal: Option.some(summer))];
    final winterId = await newVideo(dateTimeOriginal: Option.some(winter));

    await sut(
      offsetAt: (time) => time == summer ? const Duration(hours: 1) : const Duration(hours: -5),
      chunkSize: 2,
    ).fixVideosStoredAsUtc();

    final updates = sentUpdates();
    expect(updates.map((update) => update.$1.length), everyElement(lessThanOrEqualTo(2)));
    expect(
      updates.where((update) => update.$2 == 'UTC+01:00').expand((update) => update.$1),
      unorderedEquals(summerIds),
    );
    expect(updates.where((update) => update.$2 == 'UTC-05:00').expand((update) => update.$1), [winterId]);
    expect(updates, hasLength(3));
  });

  test('skips videos whose zone would stay UTC', () async {
    await newVideo();

    await sut(offsetAt: (_) => Duration.zero).fixVideosStoredAsUtc();

    verifyNever(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone')));
  });

  test('does not resend videos already sent in this session', () async {
    await newVideo();
    final service = sut();

    await service.fixVideosStoredAsUtc();
    await service.fixVideosStoredAsUtc();

    expect(sentUpdates(), hasLength(1));
  });

  test('does not run twice at once', () async {
    await newVideo();
    final service = sut();
    final response = Completer<void>();
    when(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone'))).thenAnswer((_) => response.future);

    final first = service.fixVideosStoredAsUtc();
    await Future<void>.delayed(Duration.zero);
    await service.fixVideosStoredAsUtc();
    response.complete();
    await first;

    expect(sentUpdates(), hasLength(1));
  });

  test('swallows an API failure and tries again on the next run', () async {
    await newVideo();
    final service = sut();
    when(
      () => assetApiRepository.update(any(), timeZone: any(named: 'timeZone')),
    ).thenThrow(Exception('server unreachable'));

    await expectLater(service.fixVideosStoredAsUtc(), completes);

    when(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone'))).thenAnswer((_) => Future.value());
    await service.fixVideosStoredAsUtc();

    verify(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone'))).called(2);
  });

  test('sends the other chunks when one fails and retries only the failed one', () async {
    final ids = [await newVideo(), await newVideo()];
    final service = sut(chunkSize: 1);
    var calls = 0;
    when(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone'))).thenAnswer((_) async {
      if (calls++ == 0) {
        throw Exception('server unreachable');
      }
    });

    await service.fixVideosStoredAsUtc();
    final firstRun = sentUpdates().map((update) => update.$1.single).toList();
    await service.fixVideosStoredAsUtc();

    expect(firstRun, unorderedEquals(ids));
    expect(sentUpdates().map((update) => update.$1), [
      [firstRun.first],
    ]);
  });

  test('does nothing when no user is logged in', () async {
    await newVideo();
    when(() => userService.tryGetMyUser()).thenReturn(null);

    await sut().fixVideosStoredAsUtc();

    verifyNever(() => assetApiRepository.update(any(), timeZone: any(named: 'timeZone')));
  });
}
