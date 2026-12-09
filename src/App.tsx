import { AlertTriangle, Lock, ScanLine } from 'lucide-react'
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
import { isWebCryptoAvailable } from './lib/crypto'
import { usePwaInstall } from './lib/pwa'

type AppMode = 'lock' | 'unlock'

function getInitialTheme(): 'light' | 'dark' {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme')
    if (attr === 'dark' || attr === 'light') return attr
  }
  return 'light'
}

function getInitialMode(): AppMode {
  if (typeof window === 'undefined') return 'lock'
  const params = new URLSearchParams(window.location.search)
  return params.get('mode') === 'unlock' ? 'unlock' : 'lock'
}

export function App() {
  const [mode, setMode] = useState<AppMode>(getInitialMode)
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [pendingUnlockPayload, setPendingUnlockPayload] = useState<string | null>(null)
  const [unlockSessionKey, setUnlockSessionKey] = useState(0)
  const [showShortcutGuide, setShowShortcutGuide] = useState(false)
  const toastTimerRef = useRef<number | null>(null)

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
    }, 2800)
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current)
      }
    }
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
        showToast('LocQR shortcut added to your Home Screen')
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
    }
    setMode(nextMode)
  }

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

      <main className="main-content">
        <div className="container">
          <div className="workspace-hero">
            <div className="hero-copy">
              <h1 className="hero-title">Hide sensitive data in plain sight.</h1>
              <p className="hero-subtitle">
                Encrypt notes, links, and credentials locally into standard QR codes. Regular
                scanners see only unreadable ciphertext.
              </p>
            </div>

            <div className="mode-switch" role="tablist" aria-label="LocQR workspace mode">
              <button
                id="tab-mode-lock"
                type="button"
                role="tab"
                aria-selected={mode === 'lock'}
                className="mode-tab"
                onClick={() => handleSwitchMode('lock')}
              >
                <Lock size={16} />
                <span>Lock QR</span>
              </button>
              <button
                id="tab-mode-unlock"
                type="button"
                role="tab"
                aria-selected={mode === 'unlock'}
                className="mode-tab"
                onClick={() => handleSwitchMode('unlock')}
              >
                <ScanLine size={16} />
                <span>Scan &amp; Unlock</span>
              </button>
            </div>
          </div>

          {!cryptoAvailable && (
            <div className="banner-warning" role="alert">
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>Secure Context Required:</strong> Web Crypto API is disabled on insecure
                HTTP origins. Open LocQR over <code>https://</code> (such as GitHub Pages) or{' '}
                <code>localhost</code> to encrypt and decrypt locally.
              </span>
            </div>
          )}

          {mode === 'lock' ? (
            <LockPanel onToast={showToast} onTestUnlock={handleTestUnlock} />
          ) : (
            <UnlockPanel
              key={unlockSessionKey}
              initialPayload={pendingUnlockPayload}
              onToast={showToast}
            />
          )}

          <HowItWorks />
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            LocQR · Zero-knowledge PWA · Keys &amp; secrets never leave your device.
          </span>
          <a
            href="https://github.com/super-sam/LocQR"
            target="_blank"
            rel="noopener noreferrer"
          >
            GitHub Repository
          </a>
        </div>
      </footer>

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
