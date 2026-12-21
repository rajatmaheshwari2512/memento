import 'package:flutter/services.dart';

class StorageSaverNativeException implements Exception {
  final String code;
  final String? message;

  const StorageSaverNativeException(this.code, this.message);

  @override
  String toString() => message ?? code;
}

enum StorageSaverKind { video, photo }

class StorageSaverResult {
  final bool shrunk;

  final String? reason;

  const StorageSaverResult({required this.shrunk, this.reason});

  bool get isCancelled => reason == 'cancelled';

  factory StorageSaverResult.fromMap(Map<Object?, Object?> map) =>
      StorageSaverResult(shrunk: map['shrunk'] == true, reason: map['reason'] as String?);
}

class StorageSaverNative {
  const StorageSaverNative();

  static const _channel = MethodChannel('selfphotos/storage_saver');

  Future<StorageSaverResult> shrink(
    String inputPath,
    String outputPath, {
    required StorageSaverKind kind,
    required int runId,
    int? videoBitrate,
    int? videoShortSide,
    List<int>? videoBitrates,
    double? videoMinScore,
  }) async {
    try {
      final result = await _channel.invokeMethod<Map<Object?, Object?>>('shrink', {
        'inputPath': inputPath,
        'outputPath': outputPath,
        'kind': kind.name,
        'runId': runId,
        'videoBitrate': videoBitrate,
        'videoShortSide': videoShortSide,
        'videoBitrates': videoBitrates,
        'videoMinScore': videoMinScore,
      });
      return StorageSaverResult.fromMap(result!);
    } on PlatformException catch (e) {
      throw StorageSaverNativeException(e.code, e.message);
    }
  }

  Future<Map<String, int>> sizes(List<String> localIds) async {
    try {
      final result = await _channel.invokeMethod<Map<Object?, Object?>>('sizes', {'localIds': localIds});
      return {for (final MapEntry(:key, :value) in result!.entries) key! as String: (value! as num).toInt()};
    } on PlatformException catch (e) {
      throw StorageSaverNativeException(e.code, e.message);
    }
  }

  Future<void> cancel(int runId) => _channel.invokeMethod<void>('cancel', {'runId': runId});
}
