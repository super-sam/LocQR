import { Download, Moon, ShieldCheck, Smartphone, Sun, WifiOff } from 'lucide-react'
import { BrandMark } from './BrandMark'

interface HeaderProps {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  showShortcutAction: boolean
  canNativeInstall: boolean
  isOffline: boolean
  onShortcutAction: () => void
}

export function Header({
  theme,
  onToggleTheme,
  showShortcutAction,
  canNativeInstall,
  isOffline,
  onShortcutAction,
}: HeaderProps) {
  return (
    <header className="site-header">
      <div className="container header-inner">
        <a href="#top" className="brand-link" aria-label="LocQR Home">
          <BrandMark size={34} />
          <span className="brand-wordmark">
            <span className="brand-name">LocQR</span>
            <span className="brand-tag">Zero-Knowledge QR</span>
          </span>
        </a>

        <div className="header-actions">
          <span
            className={`status-chip${isOffline ? ' is-offline' : ''}`}
            title={
              isOffline
                ? 'Running completely offline from local PWA cache'
                : 'All encryption and decryption run strictly in your browser'
            }
          >
            {isOffline ? <WifiOff size={13} /> : <ShieldCheck size={13} />}
            <span className="status-chip-text">
              {isOffline ? 'Offline Ready' : '100% Local Crypto'}
            </span>
          </span>

          {showShortcutAction && (
            <button
              id="btn-install-pwa"
              type="button"
              className="icon-btn install-btn"
              onClick={onShortcutAction}
              title="Add LocQR shortcut icon to your Home Screen"
            >
              {canNativeInstall ? <Download size={15} /> : <Smartphone size={15} />}
              <span className="install-btn-label">Add Shortcut</span>
            </button>
          )}

          <button
            id="btn-toggle-theme"
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </div>
    </header>
  )
}
