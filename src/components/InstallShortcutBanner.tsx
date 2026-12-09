import {
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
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

  const subtitle = canNativeInstall
    ? 'Install the shortcut icon for 1-tap offline QR locking & scanning.'
    : platform === 'ios'
      ? 'Add the LocQR icon to your iPhone Home Screen for offline access.'
      : 'Pin LocQR to your Home Screen like a native offline app.'

  return (
    <aside
      id="install-shortcut-banner"
      className="install-banner"
      role="region"
      aria-label="Add LocQR shortcut to Home Screen"
    >
      <div className="install-banner-inner">
        <div className="install-banner-brand">
          <BrandMark size={38} />
          <div className="install-banner-copy">
            <div className="install-banner-title">Add LocQR Shortcut Icon</div>
            <div className="install-banner-sub">{subtitle}</div>
          </div>
        </div>

        <div className="install-banner-actions">
          <button
            id="btn-banner-add-shortcut"
            type="button"
            className="btn-primary btn-accent install-banner-cta"
            onClick={onInstallClick}
          >
            {canNativeInstall ? <Download size={15} /> : <Smartphone size={15} />}
            <span>{canNativeInstall ? 'Add Shortcut' : 'Add to Home'}</span>
          </button>

          <button
            id="btn-banner-dismiss"
            type="button"
            className="inline-icon-btn install-banner-close"
            onClick={onDismiss}
            aria-label="Dismiss Add to Home Screen prompt"
          >
            <X size={17} />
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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcut-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal-sheet">
        <div className="modal-head">
          <div className="modal-title-group">
            <BrandMark size={36} />
            <div>
              <h2 id="shortcut-guide-title" className="modal-title">
                Add LocQR to Home Screen
              </h2>
              <p className="modal-subtitle">
                Creates an app shortcut icon &amp; works completely offline.
              </p>
            </div>
          </div>
          <button
            id="btn-close-shortcut-guide"
            type="button"
            className="inline-icon-btn"
            onClick={onClose}
            aria-label="Close instructions"
          >
            <X size={18} />
          </button>
        </div>

        {canNativeInstall ? (
          <div className="field-stack">
            <p className="modal-note">
              Your browser supports direct one-tap installation. Tap below to add the{' '}
              <strong>LocQR</strong> shortcut icon straight to your Home Screen.
            </p>
            <button
              id="btn-modal-native-install"
              type="button"
              className="btn-primary btn-accent"
              onClick={onTriggerNativeInstall}
            >
              <Download size={16} />
              <span>Install LocQR Shortcut Now</span>
            </button>
          </div>
        ) : platform === 'ios' ? (
          <div className="field-stack">
            {!isIosSafari && (
              <div className="modal-tip">
                For the cleanest iOS app icon, open this link in <strong>Safari</strong> (or use
                the Share button in Chrome on iOS 16.4+).
              </div>
            )}

            <ol className="guide-steps">
              <li className="guide-step">
                <span className="guide-icon">
                  <Share size={17} />
                </span>
                <div>
                  <strong>1. Tap the Share button</strong>
                  <p>Located at the bottom toolbar in Safari (square with an upward arrow).</p>
                </div>
              </li>
              <li className="guide-step">
                <span className="guide-icon">
                  <PlusSquare size={17} />
                </span>
                <div>
                  <strong>2. Tap &ldquo;Add to Home Screen&rdquo;</strong>
                  <p>Scroll down the Share sheet, tap Add to Home Screen, then confirm &ldquo;Add&rdquo;.</p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={onClose}
            >
              Got it
            </button>
          </div>
        ) : (
          <div className="field-stack">
            <ol className="guide-steps">
              <li className="guide-step">
                <span className="guide-icon">
                  <MoreVertical size={17} />
                </span>
                <div>
                  <strong>1. Open your browser menu</strong>
                  <p>Tap the three-dot menu icon in Chrome, Edge, or Firefox on your phone.</p>
                </div>
              </li>
              <li className="guide-step">
                <span className="guide-icon">
                  <PlusSquare size={17} />
                </span>
                <div>
                  <strong>2. Select &ldquo;Add to Home screen&rdquo; or &ldquo;Install app&rdquo;</strong>
                  <p>Confirm to place the LocQR vault icon directly on your Home Screen.</p>
                </div>
              </li>
            </ol>

            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%' }}
              onClick={onClose}
            >
              Got it
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
