#!/usr/bin/env bash
# يجهّز مجلد android ويبني ملف APK جاهز للتثبيت
set -e
cp lib/main.dart /tmp/main.dart; cp pubspec.yaml /tmp/pubspec.yaml
[ -d android ] || flutter create --platforms=android --project-name council_app --org com.southfuture .
cp /tmp/main.dart lib/main.dart; cp /tmp/pubspec.yaml pubspec.yaml
M=android/app/src/main/AndroidManifest.xml
if ! grep -q USE_BIOMETRIC "$M"; then
  sed -i 's|<application|<uses-permission android:name="android.permission.USE_BIOMETRIC"/>\n    <uses-permission android:name="android.permission.CAMERA"/>\n    <uses-permission android:name="android.permission.INTERNET"/>\n    <application android:usesCleartextTraffic="true"|' "$M"
fi
K=$(find android/app/src/main -name MainActivity.kt)
sed -i 's/FlutterActivity/FlutterFragmentActivity/g' "$K"
flutter pub get
sed -i 's|android:label="[^"]*"|android:label="مجلس المستقبل"|' "$M"
dart run flutter_launcher_icons || echo "تم تخطي الأيقونة"
flutter build apk --release
echo "APK: build/app/outputs/flutter-apk/app-release.apk"
