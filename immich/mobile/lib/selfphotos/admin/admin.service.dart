import 'dart:math';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/providers/api.provider.dart';
import 'package:immich_mobile/selfphotos/extras_client.dart';
import 'package:immich_mobile/services/api.service.dart';
import 'package:immich_mobile/utils/bytes_units.dart';
import 'package:openapi/api.dart';

class PersonAiEdits {
  final int today;
  final int thisMonth;
  final double costUsd;
  final int dailyLimit;
  final int? ownDailyLimit;

  const PersonAiEdits({
    required this.today,
    required this.thisMonth,
    required this.costUsd,
    required this.dailyLimit,
    required this.ownDailyLimit,
  });

  factory PersonAiEdits.fromJson(Map json) => PersonAiEdits(
    today: (json['today'] as num?)?.toInt() ?? 0,
    thisMonth: (json['thisMonth'] as num?)?.toInt() ?? 0,
    costUsd: (json['costUsd'] as num?)?.toDouble() ?? 0,
    dailyLimit: (json['dailyLimit'] as num?)?.toInt() ?? 0,
    ownDailyLimit: (json['ownDailyLimit'] as num?)?.toInt(),
  );
}

class AiEditMonth {
  final int used;
  final int limit;
  final double costUsd;
  final int defaultDailyLimit;

  const AiEditMonth({required this.used, required this.limit, required this.costUsd, required this.defaultDailyLimit});
}

String usd(double amount) => '\$${amount.toStringAsFixed(2)}';

const gib = 1024 * 1024 * 1024;

String newPassword() {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  final random = Random.secure();
  return List.generate(16, (_) => letters[random.nextInt(letters.length)]).join();
}

class AdminUser {
  final UserAdminResponseDto user;
  final PersonAiEdits? aiEdits;

  const AdminUser({required this.user, required this.aiEdits});

  bool get removed => user.deletedAt != null;

  int get used => user.quotaUsageInBytes ?? 0;

  double? get quotaShare {
    final quota = user.quotaSizeInBytes;
    return quota == null || quota == 0 ? null : (used / quota).clamp(0, 1).toDouble();
  }

  String get usedText => formatBytes(used);
  String? get quotaText => user.quotaSizeInBytes == null ? null : formatBytes(user.quotaSizeInBytes!);
}

class AdminOverview {
  final List<AdminUser> users;
  final AiEditMonth? month;

  const AdminOverview({required this.users, required this.month});
}

class MementoSetting {
  final String key;
  final String section;
  final String title;
  final String subtitle;
  final bool isSwitch;
  final int min;
  final int max;

  const MementoSetting({
    required this.key,
    required this.section,
    required this.title,
    required this.subtitle,
    required this.isSwitch,
    required this.min,
    required this.max,
  });

  factory MementoSetting.fromJson(Map json) => MementoSetting(
    key: json['key'] as String,
    section: json['section'] as String,
    title: json['title'] as String,
    subtitle: (json['subtitle'] as String?) ?? '',
    isSwitch: json['kind'] == 'boolean',
    min: (json['min'] as num?)?.toInt() ?? 0,
    max: (json['max'] as num?)?.toInt() ?? 0,
  );
}

class MementoSettings {
  final List<MementoSetting> settings;
  final Map<String, Object?> values;

  const MementoSettings({required this.settings, required this.values});

  factory MementoSettings.fromJson(Object? json) {
    final body = json is Map ? json : const {};
    final flags = body['flags'] is Map ? body['flags'] as Map : const {};
    return MementoSettings(
      settings: [
        for (final s in (body['settings'] as List? ?? const []))
          if (s is Map) MementoSetting.fromJson(s),
      ],
      values: {
        for (final group in flags.entries)
          if (group.value is Map)
            for (final entry in (group.value as Map).entries) '${group.key}.${entry.key}': entry.value,
      },
    );
  }
}

class AdminService {
  static const _client = ExtrasClient();
  final Ref _ref;

  AdminService(this._ref);

  ApiService get _api => _ref.read(apiServiceProvider);
  UsersAdminApi get _users => UsersAdminApi(_api.apiClient);

  Future<AdminOverview> overview() async {
    final users = await _users.searchUsersAdmin(withDeleted: true) ?? const <UserAdminResponseDto>[];
    Map? usage;
    try {
      final body = await _client.send('GET', '/admin/usage');
      usage = body is Map ? body : null;
    } catch (_) {
      usage = null;
    }
    final byUser = {
      for (final u in (usage?['users'] as List? ?? const []))
        if (u is Map && u['userId'] is String) u['userId'] as String: PersonAiEdits.fromJson(u),
    };
    final month = usage?['month'] is Map ? usage!['month'] as Map : null;
    final defaultDailyLimit = (usage?['defaultDailyLimit'] as num?)?.toInt() ?? 0;
    return AdminOverview(
      users: [
        for (final u in users)
          AdminUser(
            user: u,
            aiEdits: usage == null
                ? null
                : byUser[u.id] ??
                      PersonAiEdits(
                        today: 0,
                        thisMonth: 0,
                        costUsd: 0,
                        dailyLimit: defaultDailyLimit,
                        ownDailyLimit: null,
                      ),
          ),
      ]..sort((a, b) => (a.removed ? 1 : 0) - (b.removed ? 1 : 0)),
      month: month == null
          ? null
          : AiEditMonth(
              used: (month['used'] as num?)?.toInt() ?? 0,
              limit: (month['limit'] as num?)?.toInt() ?? 0,
              costUsd: (month['costUsd'] as num?)?.toDouble() ?? 0,
              defaultDailyLimit: defaultDailyLimit,
            ),
    );
  }

  Future<AssetStatsResponseDto?> statistics(String userId) => _users.getUserStatisticsAdmin(userId);

  Future<List<SessionResponseDto>> sessions(String userId) async =>
      await _users.getUserSessionsAdmin(userId) ?? const [];

  Future<MementoSettings> settings() async => MementoSettings.fromJson(await _client.send('GET', '/admin/settings'));

  Future<void> changeSetting(String key, Object value) async {
    final [group, name] = key.split('.');
    await _client.send(
      'PUT',
      '/flags',
      body: {
        group: {name: value},
      },
    );
    _ref
      ..invalidate(adminSettingsProvider)
      ..invalidate(adminOverviewProvider)
      ..invalidate(mementoFlagsProvider);
  }

  Future<void> createUser({
    required String name,
    required String email,
    required String password,
    required int? quotaBytes,
  }) async {
    await _users.createUserAdmin(
      UserAdminCreateDto(
        name: name,
        email: email,
        password: Optional.present(password),
        quotaSizeInBytes: Optional.present(quotaBytes),
        isAdmin: const Optional.present(false),
        shouldChangePassword: const Optional.present(true),
        notify: const Optional.present(false),
      ),
    );
    _ref.invalidate(adminOverviewProvider);
  }

  Future<void> _update(String userId, UserAdminUpdateDto change) async {
    await _users.updateUserAdmin(userId, change);
    _ref.invalidate(adminOverviewProvider);
  }

  Future<void> setQuota(String userId, int? bytes) =>
      _update(userId, UserAdminUpdateDto(quotaSizeInBytes: Optional.present(bytes)));

  Future<void> setAdmin(String userId, bool isAdmin) =>
      _update(userId, UserAdminUpdateDto(isAdmin: Optional.present(isAdmin)));

  Future<void> resetPassword(String userId, String password) => _update(
    userId,
    UserAdminUpdateDto(password: Optional.present(password), shouldChangePassword: const Optional.present(true)),
  );

  Future<void> remove(String userId) async {
    await _users.deleteUserAdmin(userId, UserAdminDeleteDto(force: const Optional.present(false)));
    _ref.invalidate(adminOverviewProvider);
  }

  Future<void> restore(String userId) async {
    await _users.restoreUserAdmin(userId);
    _ref.invalidate(adminOverviewProvider);
  }

  Future<int> deleteDelayDays() async => (await _api.serverInfoApi.getServerConfig())?.userDeleteDelay ?? 7;

  Future<void> setDailyLimit(String userId, int? dailyEdits) async {
    await _client.send('PUT', '/admin/users/$userId/limits', body: {'dailyEdits': dailyEdits});
    _ref.invalidate(adminOverviewProvider);
  }
}

final adminServiceProvider = Provider((ref) => AdminService(ref));

final adminOverviewProvider = FutureProvider.autoDispose((ref) => ref.watch(adminServiceProvider).overview());

final adminSettingsProvider = FutureProvider.autoDispose((ref) => ref.watch(adminServiceProvider).settings());

final adminStatisticsProvider = FutureProvider.autoDispose.family<AssetStatsResponseDto?, String>(
  (ref, userId) => ref.watch(adminServiceProvider).statistics(userId),
);

final adminDeleteDelayProvider = FutureProvider.autoDispose((ref) => ref.watch(adminServiceProvider).deleteDelayDays());

final adminSessionsProvider = FutureProvider.autoDispose.family<List<SessionResponseDto>, String>(
  (ref, userId) => ref.watch(adminServiceProvider).sessions(userId),
);
