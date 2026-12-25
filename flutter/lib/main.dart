import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:marionette_flutter/marionette_flutter.dart';
import 'package:marionette_material/marionette_material.dart';

import 'app.dart';

void main() {
  if (kDebugMode) {
    MarionetteBinding.ensureInitialized(
      const MarionetteConfiguration().withMaterialUi(),
    );
  } else {
    WidgetsFlutterBinding.ensureInitialized();
  }
  runApp(const ProviderScope(child: GitPulseApp()));
}
