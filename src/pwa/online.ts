/**
 * 在线状态（3.2-B）：只读浏览器的 online/offline 事件，不做任何探测请求。
 */

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function subscribeOnline(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine
}

export function initOnlineWatcher() {
  if (typeof window === 'undefined') return
  window.addEventListener('online', emit)
  window.addEventListener('offline', emit)
}