const withProguardRules = require('../plugins/with-proguard-rules');
const withCustomNativeModules = require('../plugins/with-custom-native-modules');

describe('withProguardRules.enableOptimizedProguardFile', () => {
  it('rewrites double-quoted proguard-android.txt while preserving proguard-rules.pro', () => {
    const input =
      'proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"\n';
    const output = withProguardRules.enableOptimizedProguardFile(input);

    expect(output).toBe(
      'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"\n',
    );
  });

  it('rewrites single-quoted proguard-android.txt with whitespace and is idempotent', () => {
    const input =
      "proguardFiles getDefaultProguardFile( 'proguard-android.txt' ), 'proguard-rules.pro'\n";
    const once = withProguardRules.enableOptimizedProguardFile(input);
    const twice = withProguardRules.enableOptimizedProguardFile(once);

    expect(once).toBe(
      'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), \'proguard-rules.pro\'\n',
    );
    expect(twice).toBe(once);
  });

  it('appends @expo/ui, Pika, and parameter-name keep rules idempotently', () => {
    const base = '# base rules\n';
    const once = withProguardRules.appendProjectProguardRules(base, 'vega.app');
    const twice = withProguardRules.appendProjectProguardRules(once, 'vega.app');

    expect(once).toContain('-keepparameternames');
    expect(once).toContain('MethodParameters');
    expect(once).toContain('-keep class expo.modules.ui.** { *; }');
    expect(once).toContain('-keep class io.github.lukmccall.pika.** { *; }');
    expect(once).toContain('-keep class vega.app.** { *; }');
    expect(twice).toBe(once);
  });
});

describe('withCustomNativeModules.injectTrimMemoryFrescoClear', () => {
  const sampleMainAppLf = [
    'package com.vega',
    '',
    'import android.app.Application',
    'import android.content.res.Configuration',
    '',
    'class MainApplication : Application() {',
    '  override fun onConfigurationChanged(newConfig: Configuration) {',
    '    super.onConfigurationChanged(newConfig)',
    '  }',
    '}',
    '',
  ].join('\n');

  const sampleMainAppCrlf = sampleMainAppLf.replace(/\n/g, '\r\n');

  it('injects Fresco imports and onTrimMemory into LF MainApplication.kt idempotently', () => {
    const once = withCustomNativeModules.injectTrimMemoryFrescoClear(sampleMainAppLf);
    const twice = withCustomNativeModules.injectTrimMemoryFrescoClear(once);

    expect(once).toContain('import android.content.ComponentCallbacks2');
    expect(once).toContain('import com.facebook.drawee.backends.pipeline.Fresco');
    expect(once).toContain('override fun onTrimMemory(level: Int)');
    expect(once).toContain('ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN && Fresco.hasBeenInitialized()');
    expect(once).toContain('Fresco.getImagePipeline().clearMemoryCaches()');
    expect(twice).toBe(once);
  });

  it('preserves CRLF line endings when injecting into CRLF MainApplication.kt', () => {
    const output = withCustomNativeModules.injectTrimMemoryFrescoClear(sampleMainAppCrlf);

    expect(output).toContain('\r\n');
    expect(output.replace(/\r\n/g, '')).not.toContain('\n');
    expect(output).toContain('override fun onTrimMemory(level: Int)');
    expect(withCustomNativeModules.injectTrimMemoryFrescoClear(output)).toBe(output);
  });
});
