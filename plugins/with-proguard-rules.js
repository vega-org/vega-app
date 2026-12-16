const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const RULES = `
# Add any project specific keep options here:

# libtorrent4j (Required for JNI to find the classes and methods)
-keep class org.libtorrent4j.** { *; }
-keep interface org.libtorrent4j.** { *; }
-keep enum org.libtorrent4j.** { *; }

# Keep custom native modules (both com.vega and dynamic package)
-keep class com.vega.** { *; }
`;
// org.jitsi:webrtc:155.0.1 omits Dav1dDecoder and its Natives interface,
// but includes a leftover Dav1dDecoderJni stub. No decoder factory uses it.
const WEBRTC_RULES = `
# Optional AV1 JNI stub in the WebRTC data-channel dependency
-dontwarn org.webrtc.Dav1dDecoder$Natives
`;

// expo-modules-core updates @expo/ui Compose props via Kotlin reflection on
// data-class copy() parameter names and Pika introspection; keep these intact
// when proguard-android-optimize.txt enables R8 optimization.
const EXPO_UI_RULES = `
# Preserve @expo/ui Jetpack Compose props, records, and parameter names under R8 optimization
-keepparameternames
-keepattributes Signature,InnerClasses,EnclosingMethod,MethodParameters,*Annotation*
-keep class expo.modules.kotlin.views.ComposeProps { *; }
-keep class * implements expo.modules.kotlin.views.ComposeProps { *; }
-keep class expo.modules.kotlin.records.Record { *; }
-keep class * implements expo.modules.kotlin.records.Record { *; }
-keep @interface expo.modules.kotlin.records.Field
-keep class expo.modules.ui.** { *; }
-keep class io.github.lukmccall.pika.** { *; }
`;

function enableOptimizedProguardFile(contents) {
  return contents.replace(
    /getDefaultProguardFile\(\s*(['"])proguard-android\.txt\1\s*\)/g,
    'getDefaultProguardFile("proguard-android-optimize.txt")'
  );
}

function appendProjectProguardRules(content, packageName = 'com.vega') {
  let next = content;
  if (!next.includes('org.libtorrent4j')) {
    next += RULES;
  }
  if (
    packageName !== 'com.vega' &&
    !next.includes(`-keep class ${packageName}.**`)
  ) {
    next += `-keep class ${packageName}.** { *; }\n`;
  }
  if (!next.includes('-dontwarn org.webrtc.Dav1dDecoder$Natives')) {
    next += WEBRTC_RULES;
  }
  if (!next.includes('-keep class expo.modules.ui.** { *; }')) {
    next += EXPO_UI_RULES;
  }
  return next;
}

function withProguardRules(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = enableOptimizedProguardFile(
      cfg.modResults.contents
    );
    return cfg;
  });

  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const proguardRulesFile = path.join(
        cfg.modRequest.projectRoot,
        'android',
        'app',
        'proguard-rules.pro'
      );

      const packageName = cfg.android?.package || 'com.vega';

      if (fs.existsSync(proguardRulesFile)) {
        const content = fs.readFileSync(proguardRulesFile, 'utf8');
        const next = appendProjectProguardRules(content, packageName);
        fs.writeFileSync(proguardRulesFile, next, 'utf8');
      }
      return cfg;
    },
  ]);
}

withProguardRules.enableOptimizedProguardFile = enableOptimizedProguardFile;
withProguardRules.appendProjectProguardRules = appendProjectProguardRules;
module.exports = withProguardRules;
