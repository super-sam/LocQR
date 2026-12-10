import { AlertTriangle, QrCode, ScanLine, ShieldCheck, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Header } from './components/Header'
import { HowItWorks } from './components/HowItWorks'
import {
  InstallShortcutBanner,
  ShortcutGuideModal,
} from './components/InstallShortcutBanner'
import { LockPanel } from './components/LockPanel'
import { Toast } from './components/Toast'
import { UnlockPanel } from './components/UnlockPanel'
import { extractLocQRPayload, isWebCryptoAvailable } from './lib/crypto'
import { trackEvent } from './lib/analytics'
import { usePwaInstall } from './lib/pwa'

type AppMode = 'lock' | 'unlock'

declare global {
  interface Window {
    __LOCQR_INITIAL_HASH__?: string
  }
}

function getInitialTheme(): 'light' | 'dark' {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme')
    if (attr === 'dark' || attr === 'light') return attr
  }
  return 'light'
}

function consumeInitialHashPayload(): string | null {
  if (typeof window === 'undefined') return null
  if (window.__LOCQR_INITIAL_HASH__) {
    const found = extractLocQRPayload(window.__LOCQR_INITIAL_HASH__)
    delete window.__LOCQR_INITIAL_HASH__
    if (found) return found
  }
  if (window.location.hash) {
    const found = extractLocQRPayload(window.location.hash)
    if (found) {
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      } catch {
        // Ignore history restrictions
      }
      return found
    }
  }
  return null
}

function getInitialMode(hasHashPayload: boolean): AppMode {
  if (hasHashPayload) return 'unlock'
  if (typeof window === 'undefined') return 'lock'
  const params = new URLSearchParams(window.location.search)
  return params.get('mode') === 'unlock' ? 'unlock' : 'lock'
}

export function App() {
  const [initialHashPayload] = useState<string | null>(consumeInitialHashPayload)
  const [mode, setMode] = useState<AppMode>(() => getInitialMode(Boolean(initialHashPayload)))
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [pendingUnlockPayload, setPendingUnlockPayload] = useState<string | null>(
    () => initialHashPayload,
  )
  const [unlockSessionKey, setUnlockSessionKey] = useState(0)
  const [autoStartCameraTrigger, setAutoStartCameraTrigger] = useState(0)
  const [isScannerActive, setIsScannerActive] = useState(false)
  const [showShortcutGuide, setShowShortcutGuide] = useState(false)
  const toastTimerRef = useRef<number | null>(null)
  const workspaceRef = useRef<HTMLDivElement | null>(null)

  const {
    canNativeInstall,
    isOffline,
    platform,
    isIosSafari,
    shouldShowBanner,
    showHeaderShortcutAction,
    triggerNativeInstall,
    dismissBanner,
  } = usePwaInstall()

  const cryptoAvailable = isWebCryptoAvailable()

  const showToast = useCallback((message: string) => {
    setToastMessage(message)
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current)
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null)
    }, 2600)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  // Handle opening another #LOCQR1:... link while app is already open
  useEffect(() => {
    const handleHashChange = () => {
      const found = extractLocQRPayload(window.location.hash)
      if (!found) return
      try {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
      } catch {
        // Ignore history restrictions
      }
      setPendingUnlockPayload(found)
      setUnlockSessionKey((k) => k + 1)
      setMode('unlock')
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  useEffect(() => {
    if (!showShortcutGuide) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowShortcutGuide(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showShortcutGuide])

  const handleToggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark'
      document.documentElement.setAttribute('data-theme', next)
      try {
        localStorage.setItem('locqr-theme', next)
      } catch {
        // Ignore storage restrictions
      }
      return next
    })
  }

  const handleShortcutInstall = async () => {
    if (canNativeInstall) {
      const outcome = await triggerNativeInstall()
      if (outcome === 'accepted') {
        setShowShortcutGuide(false)
        trackEvent({ event: 'locqr_pwa_installed' })
        showToast('LocQR shortcut added')
      }
      return
    }
    setShowShortcutGuide(true)
  }

  const handleTestUnlock = (payload: string) => {
    setPendingUnlockPayload(payload)
    setUnlockSessionKey((k) => k + 1)
    setMode('unlock')
  }

  const handleSwitchMode = (nextMode: AppMode) => {
    if (nextMode === 'lock') {
      setPendingUnlockPayload(null)
      setIsScannerActive(false)
    }
    setMode(nextMode)
    trackEvent({
      event: 'locqr_mode_changed',
      mode: nextMode === 'lock' ? 'create' : 'scan',
    })
  }

  const handleMobileQuickScan = () => {
    setPendingUnlockPayload(null)
    setUnlockSessionKey((k) => k + 1)
    setAutoStartCameraTrigger((t) => t + 1)
    setMode('unlock')
    trackEvent({ event: 'locqr_mode_changed', mode: 'scan' })
    window.setTimeout(() => {
      workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 40)
  }

  const showFloatingScanFab = !isScannerActive && !showShortcutGuide

  return (
    <div id="top" className={`app-shell${shouldShowBanner ? ' has-install-banner' : ''}`}>
      <Header
        theme={theme}
        onToggleTheme={handleToggleTheme}
        showShortcutAction={showHeaderShortcutAction}
        canNativeInstall={canNativeInstall}
        isOffline={isOffline}
        onShortcutAction={() => void handleShortcutInstall()}
      />

      <main className="md-main">
        <div className="container">
          <div className="md-focused-column">
            <header className="md-hero">
              <h1 className="md-hero-title">Hide sensitive data in plain sight.</h1>
              <p className="md-hero-sub">
                Create and unlock QR codes locally — your data and passwords never leave your
                device.
              </p>
              <div className="md-trust-row" aria-label="Security and offline guarantees">
                <span className="md-trust-pill">
                  <WifiOff size={14} />
                  <span>Works 100% Offline</span>
                </span>
                <span className="md-trust-pill">
                  <ShieldCheck size={14} />
                  <span>Safe · On-Device AES-256</span>
                </span>
              </div>
            </header>

            <div className="md-segmented" role="tablist" aria-label="Workspace mode">
              <button
                id="tab-mode-lock"
                type="button"
                role="tab"
                aria-selected={mode === 'lock'}
                className="md-seg-btn"
                onClick={() => handleSwitchMode('lock')}
              >
                <QrCode size={17} />
                <span>Create</span>
              </button>
              <button
                id="tab-mode-unlock"
                type="button"
                role="tab"
                aria-selected={mode === 'unlock'}
                className="md-seg-btn"
                onClick={() => handleSwitchMode('unlock')}
              >
                <ScanLine size={17} />
                <span>Scan</span>
              </button>
            </div>

            {!cryptoAvailable && (
              <div className="md-error-box" style={{ marginBottom: 16 }} role="alert">
                <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                <span>
                  Open over <code>https://</code> or <code>localhost</code> to enable local
                  encryption.
                </span>
              </div>
            )}

            <div ref={workspaceRef}>
              {mode === 'lock' ? (
                <LockPanel onToast={showToast} onTestUnlock={handleTestUnlock} />
              ) : (
                <UnlockPanel
                  key={unlockSessionKey}
                  initialPayload={pendingUnlockPayload}
                  autoStartCameraTrigger={autoStartCameraTrigger}
                  onScannerActiveChange={setIsScannerActive}
                  onToast={showToast}
                />
              )}
            </div>
          </div>

          <HowItWorks />
        </div>
      </main>

      <footer className="md-footer">
        <div className="container md-footer-inner">
          <span>LocQR · Works Offline · 100% On-Device Encryption</span>
          <a
            href="https://github.com/super-sam/LocQR"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub
          </a>
        </div>
      </footer>

      {showFloatingScanFab && (
        <button
          id="btn-mobile-quick-scan"
          type="button"
          className="md-fab"
          onClick={handleMobileQuickScan}
          aria-label="Quick scan QR code"
        >
          <ScanLine size={20} strokeWidth={2.2} />
          <span>Scan</span>
        </button>
      )}

      <InstallShortcutBanner
        visible={shouldShowBanner}
        canNativeInstall={canNativeInstall}
        platform={platform}
        onInstallClick={() => void handleShortcutInstall()}
        onDismiss={dismissBanner}
      />

      <ShortcutGuideModal
        open={showShortcutGuide}
        platform={platform}
        isIosSafari={isIosSafari}
        canNativeInstall={canNativeInstall}
        onTriggerNativeInstall={() => void handleShortcutInstall()}
        onClose={() => setShowShortcutGuide(false)}
      />

      <Toast message={toastMessage} />
    </div>
  )
}

export default App
