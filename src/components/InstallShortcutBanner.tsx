import {
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  X,
} from 'lucide-react'
import type { MobilePlatform } from '../lib/pwa'
import { BrandMark } from './BrandMark'

interface InstallShortcutBannerProps {
  visible: boolean
  canNativeInstall: boolean
  platform: MobilePlatform
  onInstallClick: () => void
  onDismiss: () => void
}

export function InstallShortcutBanner({
  visible,
  canNativeInstall,
  platform,
  onInstallClick,
  onDismiss,
}: InstallShortcutBannerProps) {
  if (!visible) return null

  const label = canNativeInstall
    ? 'Add LocQR icon to Home Screen'
    : platform === 'ios'
      ? 'Add LocQR to iPhone Home Screen'
      : 'Add LocQR shortcut icon'

  return (
    <aside
      id="install-shortcut-banner"
      className="md-install-bar"
      role="region"
      aria-label="Add LocQR shortcut to Home Screen"
    >
      <div className="md-install-bar-inner">
        <div className="md-install-bar-left">
          <BrandMark size={28} />
          <span className="md-install-bar-text">{label}</span>
        </div>

        <div className="md-install-bar-actions">
          <button
            id="btn-banner-add-shortcut"
            type="button"
            className="md-filled-btn md-compact-btn"
            onClick={onInstallClick}
          >
            {canNativeInstall ? 'Install' : 'Add'}
          </button>
          <button
            id="btn-banner-dismiss"
            type="button"
            className="md-icon-btn md-icon-btn-sm"
            onClick={onDismiss}
            aria-label="Dismiss shortcut prompt"
          >
            <X size={16} />
          </button>
        </div>
      </div>
    </aside>
  )
}

interface ShortcutGuideModalProps {
  open: boolean
  platform: MobilePlatform
  isIosSafari: boolean
  canNativeInstall: boolean
  onTriggerNativeInstall: () => void
  onClose: () => void
}

export function ShortcutGuideModal({
  open,
  platform,
  isIosSafari,
  canNativeInstall,
  onTriggerNativeInstall,
  onClose,
}: ShortcutGuideModalProps) {
  if (!open) return null

  return (
    <div
      className="md-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="md-dialog-sheet">
        <div className="md-dialog-head">
          <div className="md-dialog-title-row">
            <BrandMark size={32} />
            <div>
              <h2 id="shortcut-guide-title" className="md-dialog-title">
                Add LocQR Shortcut
              </h2>
              <p className="md-dialog-sub">Launch offline from your Home Screen</p>
            </div>
          </div>
          <button
            id="btn-close-shortcut-guide"
            type="button"
            className="md-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {canNativeInstall ? (
          <div className="md-stack">
            <p className="md-body-muted">
              Install LocQR directly to place its app icon on your Home Screen.
            </p>
            <button
              id="btn-modal-native-install"
              type="button"
              className="md-filled-btn"
              onClick={onTriggerNativeInstall}
            >
              <Download size={17} />
              <span>Install Shortcut</span>
            </button>
          </div>
        ) : platform === 'ios' ? (
          <div className="md-stack">
            {!isIosSafari && (
              <p className="md-info-note">
                Open this page in <strong>Safari</strong> for the best Home Screen icon experience.
              </p>
            )}
            <ol className="md-guide-list">
              <li className="md-guide-item">
                <span className="md-guide-badge">
                  <Share size={17} />
                </span>
                <div>
                  <strong>Tap Share</strong>
                  <p>At the bottom of Safari&apos;s toolbar.</p>
                </div>
              </li>
              <li className="md-guide-item">
                <span className="md-guide-badge">
                  <PlusSquare size={17} />
                </span>
                <div>
                  <strong>Tap &ldquo;Add to Home Screen&rdquo;</strong>
                  <p>Scroll down the menu, then tap Add.</p>
                </div>
              </li>
            </ol>
            <button type="button" className="md-tonal-btn" onClick={onClose}>
              Done
            </button>
          </div>
        ) : (
          <div className="md-stack">
            <ol className="md-guide-list">
              <li className="md-guide-item">
                <span className="md-guide-badge">
                  <MoreVertical size={17} />
                </span>
                <div>
                  <strong>Open browser menu</strong>
                  <p>Tap the three-dot menu in your mobile browser.</p>
                </div>
              </li>
              <li className="md-guide-item">
                <span className="md-guide-badge">
                  <PlusSquare size={17} />
                </span>
                <div>
                  <strong>Tap &ldquo;Add to Home screen&rdquo;</strong>
                  <p>Confirm to place the LocQR icon on your Home Screen.</p>
                </div>
              </li>
            </ol>
            <button type="button" className="md-tonal-btn" onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
