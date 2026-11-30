import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:hooks_riverpod/hooks_riverpod.dart';
import 'package:immich_mobile/selfphotos/extras_client.dart';

final aiEditServiceProvider = Provider<AiEditService>((ref) => const AiEditService());

class AiEditUsage {
  final int todayUsed;
  final int todayLimit;
  final int monthUsed;
  final int monthLimit;

  const AiEditUsage({
    required this.todayUsed,
    required this.todayLimit,
    required this.monthUsed,
    required this.monthLimit,
  });

  static AiEditUsage? fromJson(Object? json) {
    if (json is! Map) {
      return null;
    }
    final today = json['today'];
    final month = json['thisMonth'];
    if (today is! Map || month is! Map) {
      return null;
    }
    return AiEditUsage(
      todayUsed: (today['used'] as num?)?.toInt() ?? 0,
      todayLimit: (today['limit'] as num?)?.toInt() ?? 0,
      monthUsed: (month['used'] as num?)?.toInt() ?? 0,
      monthLimit: (month['limit'] as num?)?.toInt() ?? 0,
    );
  }

  int get editsLeft => max(0, min(todayLimit - todayUsed, monthLimit - monthUsed));
}

const aiEditImageUnavailable = 'image_unavailable';

const aiEditPhotoTooLarge = 'photo_too_large';

class AiEditException implements Exception {
  final int status;
  final String message;
  final AiEditUsage? usage;

  final String? code;

  final bool fromService;

  const AiEditException(this.status, this.message, {this.usage, this.code, this.fromService = false});

  @override
  String toString() => message;
}

class AiEditService {
  final ExtrasClient _client;

  const AiEditService([this._client = const ExtrasClient()]);

  static AiEditException _refusal(ExtrasException e) {
    final data = e.data;
    final answer = data is Map ? data : const {};
    return AiEditException(
      e.status,
      e.message,
      usage: AiEditUsage.fromJson(answer['usage']),
      code: answer['code'] is String ? answer['code'] as String : null,
      fromService: answer['error'] is String,
    );
  }

  Future<Object?> _send(String method, String path, {Object? body}) async {
    try {
      return await _client.send(method, path, body: body);
    } on ExtrasException catch (e) {
      throw _refusal(e);
    }
  }

  Future<AiEditUsage?> usage() async => AiEditUsage.fromJson(await _send('GET', '/limits'));

  Future<({String editId, AiEditUsage? usage})> create(
    String assetId,
    String prompt, {
    String? fromEditId,
    List<String> tools = const [],
    Uint8List? mark,
    Uint8List? photo,
  }) async {
    final data = await _send(
      'POST',
      mark == null ? '/edits' : '/edits/area',
      body: {
        'assetId': assetId,
        'prompt': prompt,
        'fromEditId': ?fromEditId,
        if (tools.isNotEmpty) 'tools': tools,
        if (mark != null) 'mark': base64Encode(mark),
        if (photo != null) 'photo': base64Encode(photo),
      },
    );
    if (data is! Map || data['editId'] is! String) {
      throw const AiEditException(0, 'Memento\'s extras service sent an unexpected answer.');
    }
    return (editId: data['editId'] as String, usage: AiEditUsage.fromJson(data['usage']));
  }

  Future<Uint8List> image(String editId) async {
    try {
      return await _client.bytes('/edits/${Uri.encodeComponent(editId)}/image');
    } on ExtrasException catch (e) {
      throw AiEditException(e.status, "Couldn't load the edited photo (${e.status}).", code: aiEditImageUnavailable);
    }
  }

  Future<String> save(String editId, {bool whole = false}) async {
    final data = await _send(
      'POST',
      '/edits/${Uri.encodeComponent(editId)}/save',
      body: whole ? const {'whole': true} : const <String, Object>{},
    );
    if (data is! Map || data['assetId'] is! String) {
      throw const AiEditException(0, 'Memento\'s extras service sent an unexpected answer.');
    }
    return data['assetId'] as String;
  }

  Future<String> saveArea(String editId, Uint8List bytes, String mime) async {
    final Object? data;
    try {
      data = await _client.upload('/edits/${Uri.encodeComponent(editId)}/save-area', bytes, mime);
    } on ExtrasException catch (e) {
      throw _refusal(e);
    }
    if (data is! Map || data['assetId'] is! String) {
      throw const AiEditException(0, 'Memento\'s extras service sent an unexpected answer.');
    }
    return data['assetId'] as String;
  }

  Future<void> reportAlignment(String editId, Map<String, Object> report) async {
    try {
      await _send('POST', '/edits/${Uri.encodeComponent(editId)}/alignment', body: report);
    } catch (_) {
    }
  }

  Future<void> discard(String editId) =>
      _send('DELETE', '/edits/${Uri.encodeComponent(editId)}', body: const <String, Object>{});
}
