/**
 * PWA 安装能力检测（3.2-B）
 * 只用浏览器标准事件，不注入任何第三方脚本。
 */

export type InstallState = 'standalone' | 'available' | 'unavailable'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const listeners = new Set<() => void>()
let deferredPrompt: BeforeInstallPromptEvent | null = null

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeInstall(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia('(display-mode: standalone)').matches) return true
  } catch {
    // 忽略不支持 matchMedia 的环境
  }
  const legacy = window.navigator as Navigator & { standalone?: boolean }
  return legacy.standalone === true
}

export function getInstallState(): InstallState {
  if (isStandaloneDisplay()) return 'standalone'
  return deferredPrompt ? 'available' : 'unavailable'
}

export function initInstallPrompt() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (event) => {
    // 阻止 Chrome 自动弹条，改为应用内「我的 → 关于 PRH → 安装到桌面」
    event.preventDefault()
    deferredPrompt = event as BeforeInstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    emit()
  })
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt
  if (!event) return 'unavailable'
  deferredPrompt = null
  emit()
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice.outcome
  } catch {
    return 'unavailable'
  }
}