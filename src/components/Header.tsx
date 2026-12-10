import { Download, Moon, Smartphone, Sun, WifiOff } from 'lucide-react'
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
    <header className="md-top-bar">
      <div className="container md-top-bar-inner">
        <a href="#top" className="md-brand" aria-label="LocQR Home">
          <BrandMark size={30} />
          <span className="md-brand-title">LocQR</span>
        </a>

        <div className="md-top-actions">
          {isOffline && (
            <span className="md-offline-pill" title="Working offline from local cache">
              <WifiOff size={14} />
              <span>Offline</span>
            </span>
          )}

          {showShortcutAction && (
            <button
              id="btn-install-pwa"
              type="button"
              className="md-tonal-btn md-compact-btn"
              onClick={onShortcutAction}
              title="Add LocQR shortcut icon to Home Screen"
            >
              {canNativeInstall ? <Download size={16} /> : <Smartphone size={16} />}
              <span className="install-btn-label">Install</span>
            </button>
          )}

          <button
            id="btn-toggle-theme"
            type="button"
            className="md-icon-btn"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </div>
      </div>
    </header>
  )
}
