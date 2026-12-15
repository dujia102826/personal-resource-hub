/**
 * PWA 更新管理（3.2-B）
 * 原则：新版本只通知、不强制刷新。用户点击「立即更新」且当前没有未完成的表单/请求时才生效。
 * 安全：这里只处理 Service Worker 生命周期，不接触任何业务数据、Token 或请求载荷。
 */

import { initInstallPrompt } from './install'
import { initOnlineWatcher } from './online'

export type PwaUpdateStatus = 'unsupported' | 'idle' | 'ready' | 'applying' | 'dismissed'

const listeners = new Set<() => void>()
let registration: ServiceWorkerRegistration | null = null
let status: PwaUpdateStatus = 'idle'
let applying = false
let bootstrapAttached = false
let reloadScheduled = false
let reloadTimer: number | null = null

function emit() {
  for (const listener of listeners) listener()
}

function setStatus(next: PwaUpdateStatus) {
  if (status === next) return
  status = next
  emit()
}

export function subscribeUpdate(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getUpdateStatus(): PwaUpdateStatus {
  return status
}

/** 有未完成的表单（任一弹窗打开）时，禁止自动/被动刷新 */
export function isInteractionBusy(): boolean {
  if (typeof document === 'undefined') return false
  if (document.querySelector('[role="dialog"]')) return true
  return document.documentElement.dataset.prhPending === '1'
}

/**
 * 更新后的刷新闸门：只要还有打开的表单或待确认请求，就绝不刷新，
 * 轮询等到用户操作结束再安全刷新，避免静默丢弃未完成的内容。
 */
function reloadWhenIdle() {
  if (reloadScheduled) return
  reloadScheduled = true
  const attempt = () => {
    if (isInteractionBusy()) {
      reloadTimer = window.setTimeout(attempt, 400)
      return
    }
    reloadTimer = null
    window.location.reload()
  }
  attempt()
}

/** 供界面与测试观察：更新已就绪但正在等待用户完成当前操作 */
export function isReloadDeferred(): boolean {
  return reloadScheduled && reloadTimer !== null
}

export function initPwa() {
  initOnlineWatcher()
  if (import.meta.env.MODE === 'android') {
    setStatus('unsupported')
    return
  }
  initInstallPrompt()
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    setStatus('unsupported')
    return
  }
  // 开发态不注册：避免 Vite 的模块热更新与缓存互相干扰
  if (!import.meta.env.PROD) return
  if (bootstrapAttached) return
  bootstrapAttached = true
  if (document.readyState === 'complete') void bootstrapServiceWorker()
  else window.addEventListener('load', () => void bootstrapServiceWorker(), { once: true })
}

async function bootstrapServiceWorker() {
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    setStatus('unsupported')
    return
  }
  if (!registration) return
  setStatus('idle')

  if (registration.waiting && navigator.serviceWorker.controller) setStatus('ready')

  registration.addEventListener('updatefound', () => {
    const installing = registration?.installing
    if (!installing) return
    installing.addEventListener('statechange', () => {
      // 仅在已有旧版本接管页面时，才提示「有新版本」（首次安装不打扰）
      if (installing.state === 'installed' && navigator.serviceWorker.controller) setStatus('ready')
    })
  })

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!applying) return
    applying = false
    // 不无条件刷新：若此刻仍有未完成表单或待确认请求，等操作结束后再刷新
    reloadWhenIdle()
  })

  void registration.update()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void registration?.update()
  })
}

/** 用户主动确认更新；返回 false 表示当前不允许（无新版本或正在编辑） */
export async function applyUpdate(): Promise<boolean> {
  const waiting = registration?.waiting
  if (!waiting) return false
  if (isInteractionBusy()) return false
  setStatus('applying')
  applying = true
  waiting.postMessage({ type: 'PRH_SKIP_WAITING' })
  // 兜底：极端情况下 controllerchange 未触发，也走同一道刷新闸门（同样受交互保护约束）
  window.setTimeout(() => {
    if (!applying) return
    applying = false
    reloadWhenIdle()
  }, 3000)
  return true
}

/** 用户选择「稍后」：本次会话内不再打扰，直到下次打开或下次检测到更新 */
export function dismissUpdate() {
  setStatus('dismissed')
}

/** 供测试与调试读取当前注册状态 */
export function getRegistration() {
  return registration
}
