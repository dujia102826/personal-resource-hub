# PRH Android build

Baseline 105c4079fb5200aab793148ded349dd652af9db7, tree c6b1ef551d795aa0118b41af13bac42b703828bb.

Use Node 24.19.0, npm 11.17.0, JDK 21, SDK platform 35 and Build Tools 35.0.0. The Gradle wrapper pins 8.11.1 and verifies its distribution. Use the lockfile. In the build process set VITE_SUPABASE_URL to the project's HTTPS address and VITE_SUPABASE_ANON_KEY to its public publishable client key. The variable name is kept for compatibility. Then run BUILD-ANDROID.ps1 with -Jdk and -Sdk. APK output is android/app/build/outputs/apk/debug/app-debug.apk.

The native app bundles Vite assets and serves them inside Capacitor. There is no server.url. The Android build does not register Web service workers. The Web target still uses its baseline PWA update path. Android upgrades use the same app ID and signing certificate with a larger versionCode. Choose permanent release signing before distribution. Do not ship any signing key in this archive.
