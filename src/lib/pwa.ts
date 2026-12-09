import { useEffect, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

export type MobilePlatform = 'ios' | 'android' | 'other'

const DISMISS_STORAGE_KEY = 'locqr-install-banner-dismissed-at'
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

let swRegistered = false

export function initServiceWorker(onNeedRefresh?: () => void) {
  if (swRegistered || typeof window === 'undefined') return
  swRegistered = true
  try {
    registerSW({
      immediate: true,
      onNeedRefresh() {
        onNeedRefresh?.()
      },
    })
  } catch {
    // Ignore registration issues in non-SW environments
  }
}

function detectEnvironment(): {
  platform: MobilePlatform
  isMobileViewport: boolean
  isIosSafari: boolean
} {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { platform: 'other', isMobileViewport: false, isIosSafari: false }
  }

  const ua = navigator.userAgent || ''
  const isTouchMac =
    navigator.platform === 'MacIntel' && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1
  const isIos = /iPad|iPhone|iPod/.test(ua) || isTouchMac
  const isAndroid = /Android/i.test(ua)
  const isMobileUa = isIos || isAndroid || /Mobile|IEMobile|Opera Mini/i.test(ua)
  const isNarrow = window.matchMedia('(max-width: 768px)').matches
  const isIosSafari = isIos && /Safari/i.test(ua) && !/CriOS|FxiOS|OPiOS|EdgiOS/i.test(ua)

  const platform: MobilePlatform = isIos ? 'ios' : isAndroid ? 'android' : 'other'
  return {
    platform,
    isMobileViewport: isMobileUa || isNarrow,
    isIosSafari,
  }
}

function isDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY)
    if (!raw) return false
    const ts = Number(raw)
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_COOLDOWN_MS
  } catch {
    return false
  }
}

function checkIsStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState<boolean>(checkIsStandalone)
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  )
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(isDismissedRecently)
  const [env, setEnv] = useState(detectEnvironment)

  useEffect(() => {
    const handleBeforeInstall = (event: Event) => {
      event.preventDefault()
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }

    const handleInstalled = () => {
      setIsInstalled(true)
      setDeferredPrompt(null)
    }

    const handleOnline = () => setIsOffline(false)
    const handleOffline = () => setIsOffline(true)
    const handleResize = () => setEnv(detectEnvironment())

    window.addEventListener('beforeinstallprompt', handleBeforeInstall)
    window.addEventListener('appinstalled', handleInstalled)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('resize', handleResize)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall)
      window.removeEventListener('appinstalled', handleInstalled)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  const triggerNativeInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable'
    await deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice
    setDeferredPrompt(null)
    if (choice.outcome === 'accepted') {
      setIsInstalled(true)
    }
    return choice.outcome
  }

  const dismissBanner = () => {
    setBannerDismissed(true)
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()))
    } catch {
      // Ignore storage restrictions
    }
  }

  const canNativeInstall = Boolean(deferredPrompt) && !isInstalled
  // Show proactive shortcut prompt on mobile devices (iOS/Android/narrow viewports) or whenever native install is ready
  const shouldShowBanner = !isInstalled && !bannerDismissed && (canNativeInstall || env.isMobileViewport)
  // Show header shortcut action whenever not yet installed as standalone
  const showHeaderShortcutAction = !isInstalled && (canNativeInstall || env.isMobileViewport)

  return {
    canNativeInstall,
    isInstalled,
    isOffline,
    platform: env.platform,
    isIosSafari: env.isIosSafari,
    isMobileViewport: env.isMobileViewport,
    shouldShowBanner,
    showHeaderShortcutAction,
    triggerNativeInstall,
    dismissBanner,
  }
}
