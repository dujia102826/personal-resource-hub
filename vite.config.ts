import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import { prhPwa } from './scripts/pwa/vite-pwa-plugin.mjs'
import { verifyAndroidAuthConfig } from './scripts/verify-android-auth-config.mjs'

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  let androidRecoveryUrl = ''
  if (mode === 'android' && command === 'build') {
    const env = loadEnv(mode, process.cwd(), ['VITE_', 'PRH_ANDROID_'])
    verifyAndroidAuthConfig({
      url: env.VITE_SUPABASE_URL,
      expectedUrl: env.PRH_ANDROID_EXPECTED_SUPABASE_URL,
      key: env.VITE_SUPABASE_ANON_KEY,
    })
    const { appId } = JSON.parse(readFileSync(new URL('./capacitor.config.json', import.meta.url), 'utf8'))
    const manifest = readFileSync(new URL('./android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8')
    const filter = manifest.match(/<intent-filter>[\s\S]*?<\/intent-filter>/g)?.find((entry) =>
      entry.includes('android.intent.action.VIEW') &&
      entry.includes('android.intent.category.BROWSABLE') &&
      entry.includes('android.intent.category.DEFAULT') &&
      entry.includes(`android:scheme="${appId}"`) &&
      entry.includes('android:host="auth"') &&
      entry.includes('android:path="/recovery"'),
    )
    if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)+$/.test(appId) || !filter) {
      throw new Error('Android recovery callback must match the PRH manifest and Capacitor app ID.')
    }
    androidRecoveryUrl = `${appId}://auth/recovery`
  }
  return {
    define: { __PRH_ANDROID_RECOVERY_URL__: JSON.stringify(androidRecoveryUrl) },
    // 3.2-B：构建结束后生成 Service Worker（仅本地构建产物，不涉网）
    plugins: [react(), tailwindcss(), ...(mode === 'android' ? [] : [prhPwa()])],
    build: mode === 'android' ? { outDir: 'dist-android' } : undefined,
  }
})

