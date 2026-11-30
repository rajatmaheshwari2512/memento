import 'dart:io';

import 'package:path_provider/path_provider.dart';

Future<Directory> workFolderRoot() => getApplicationCacheDirectory();

Future<Directory> createWorkFolder(String prefix) async => (await workFolderRoot()).createTemp(prefix);
