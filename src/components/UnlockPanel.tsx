import {
  AlertCircle,
  Camera,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  ImageUp,
  KeyRound,
  Lock,
  LockOpen,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import {
  type LocQRSecret,
  decryptPayload,
  encryptSecret,
  getSafeHref,
  inspectLocQRPayload,
  isLocQRPayload,
  isSafeImageDataUrl,
} from '../lib/crypto'
import { getExtensionForMime } from '../lib/image'
import { decodeQrFromImageFile } from '../lib/qr'
import { CameraScanner } from './CameraScanner'

interface UnlockPanelProps {
  initialPayload: string | null
  autoStartCameraTrigger: number
  onScannerActiveChange: (active: boolean) => void
  onToast: (message: string) => void
}

type InputSource = 'camera' | 'image' | 'paste'

const AUTO_CLEAR_SECONDS = 60

export function UnlockPanel({
  initialPayload,
  autoStartCameraTrigger,
  onScannerActiveChange,
  onToast,
}: UnlockPanelProps) {
  const [inputSource, setInputSource] = useState<InputSource>(() =>
    initialPayload ? 'paste' : 'camera',
  )
  const [scannedRaw, setScannedRaw] = useState(() => initialPayload ?? '')
  const [pasteDraft, setPasteDraft] = useState(() => initialPayload ?? '')
  const [isDragging, setIsDragging] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  // Decryption state
  const [decryptKey, setDecryptKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [isDecrypting, setIsDecrypting] = useState(false)
  const [decryptError, setDecryptError] = useState<string | null>(null)
  const [shakeTick, setShakeTick] = useState(0)

  // Revealed secret state
  const [unlockedSecret, setUnlockedSecret] = useState<LocQRSecret | null>(null)
  const [showCredPassword, setShowCredPassword] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState<number>(AUTO_CLEAR_SECONDS)
  const [timerPaused, setTimerPaused] = useState(false)
  const [demoHint, setDemoHint] = useState<string | null>(null)

  const keyInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const resultCardRef = useRef<HTMLElement | null>(null)

  // Focus key input when opened directly with an encrypted payload from Lock mode
  useEffect(() => {
    if (initialPayload && isLocQRPayload(initialPayload)) {
      keyInputRef.current?.focus()
    }
  }, [initialPayload])

  // Auto-clear unlocked secret after 60s for on-screen privacy
  useEffect(() => {
    if (!unlockedSecret || timerPaused) return
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setUnlockedSecret(null)
          setDecryptKey('')
          setShowCredPassword(false)
          onToast('Decrypted secret cleared automatically')
          return AUTO_CLEAR_SECONDS
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [unlockedSecret, timerPaused, onToast])

  const handleDetectedRaw = (raw: string, sourceLabel: string) => {
    const trimmed = raw.trim()
    setScannedRaw(trimmed)
    setPasteDraft(trimmed)
    setUnlockedSecret(null)
    setDecryptError(null)
    setScanError(null)
    setDemoHint(null)

    if (isLocQRPayload(trimmed)) {
      onToast(`Encrypted LocQR detected via ${sourceLabel} — enter password`)
      setTimeout(() => {
        resultCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        keyInputRef.current?.focus()
      }, 80)
    } else {
      onToast(`Standard QR decoded via ${sourceLabel}`)
      setTimeout(() => {
        resultCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }, 80)
    }
  }

  const handleImageFile = async (file: File) => {
    setScanError(null)
    if (!file.type.startsWith('image/')) {
      setScanError('Please select a PNG, JPG, or WebP image containing a QR code.')
      return
    }
    try {
      const decoded = await decodeQrFromImageFile(file)
      if (!decoded) {
        setScanError(
          'No QR code could be detected in that image. Ensure the full QR code and white border are visible.',
        )
        return
      }
      handleDetectedRaw(decoded, 'image upload')
    } catch {
      setScanError('Failed to read image file.')
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) {
      void handleImageFile(file)
    }
  }

  const handleLoadDemo = async () => {
    try {
      const demoKey = 'vault-2026'
      const encrypted = await encryptSecret(
        {
          kind: 'credentials',
          credentials: {
            service: 'Studio Guest Wi-Fi & Door PIN',
            username: 'Studio-5GHz',
            password: 'cedar-amber-9421',
            notes: 'Side entrance keypad PIN: 8842#',
          },
        },
        demoKey,
      )
      setScannedRaw(encrypted.payload)
      setPasteDraft(encrypted.payload)
      setInputSource('paste')
      setUnlockedSecret(null)
      setDecryptKey('')
      setDecryptError(null)
      setScanError(null)
      setDemoHint(demoKey)
      onToast(`Sample LocQR loaded — try unlocking with key "${demoKey}"`)
      setTimeout(() => {
        resultCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        keyInputRef.current?.focus()
      }, 60)
    } catch {
      onToast('Could not create sample payload')
    }
  }

  const handleDecrypt = async (e: FormEvent) => {
    e.preventDefault()
    if (!scannedRaw) return
    setDecryptError(null)
    setIsDecrypting(true)

    try {
      const secret = await decryptPayload(scannedRaw, decryptKey)
      setUnlockedSecret(secret)
      setShowCredPassword(false)
      setSecondsLeft(AUTO_CLEAR_SECONDS)
      setTimerPaused(false)
      onToast('Payload verified and unlocked')
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Decryption failed — check your key.'
      setDecryptError(msg)
      setShakeTick((n) => n + 1)
    } finally {
      setIsDecrypting(false)
    }
  }

  const handleReset = () => {
    setScannedRaw('')
    setPasteDraft('')
    setDecryptKey('')
    setUnlockedSecret(null)
    setDecryptError(null)
    setScanError(null)
    setShowCredPassword(false)
    setDemoHint(null)
  }

  const handleCopyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      onToast(`${label} copied`)
    } catch {
      onToast('Copy failed')
    }
  }

  const handleDownloadDataUrlImage = (dataUrl: string, mime: string, nameHint?: string) => {
    const ext = getExtensionForMime(mime)
    const safeName = (nameHint?.trim() || 'locqr-image')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    const a = document.createElement('a')
    a.href = dataUrl
    a.download = `${safeName || 'locqr-image'}.${ext}`
    a.click()
    onToast('Image downloaded')
  }

  const inspection = scannedRaw ? inspectLocQRPayload(scannedRaw) : null
  const isEncryptedLocQR = Boolean(scannedRaw && isLocQRPayload(scannedRaw))
  const isPlainImageQr = Boolean(scannedRaw && !isEncryptedLocQR && isSafeImageDataUrl(scannedRaw))

  const plainImageMime = isPlainImageQr
    ? (scannedRaw.match(/^data:(image\/[a-z]+);base64,/)?.[1] ?? 'image/webp')
    : null

  return (
    <div className="workspace-grid">
      {/* Left Column: QR Acquisition (Camera / Image / Paste) */}
      <section className="surface-card" aria-label="Scan or Load QR Code">
        <div className="card-header">
          <h2 className="card-title">
            <Camera size={17} />
            <span>Acquire QR Payload</span>
          </h2>
          {scannedRaw && (
            <button
              id="btn-reset-unlock"
              type="button"
              className="inline-link-btn"
              onClick={handleReset}
            >
              <RotateCcw size={13} />
              <span>Scan Another</span>
            </button>
          )}
        </div>

        <div className="sub-tabs" role="tablist" aria-label="QR input method">
          <button
            id="tab-input-camera"
            type="button"
            role="tab"
            aria-selected={inputSource === 'camera'}
            className={`sub-tab${inputSource === 'camera' ? ' is-active' : ''}`}
            onClick={() => {
              setInputSource('camera')
              setScanError(null)
            }}
          >
            <Camera size={14} />
            <span>Camera</span>
          </button>

          <button
            id="tab-input-image"
            type="button"
            role="tab"
            aria-selected={inputSource === 'image'}
            className={`sub-tab${inputSource === 'image' ? ' is-active' : ''}`}
            onClick={() => {
              setInputSource('image')
              setScanError(null)
            }}
          >
            <ImageUp size={14} />
            <span>
              <span className="hide-xs">Upload </span>Image
            </span>
          </button>

          <button
            id="tab-input-paste"
            type="button"
            role="tab"
            aria-selected={inputSource === 'paste'}
            className={`sub-tab${inputSource === 'paste' ? ' is-active' : ''}`}
            onClick={() => {
              setInputSource('paste')
              setScanError(null)
            }}
          >
            <ClipboardPaste size={14} />
            <span>
              Paste<span className="hide-xs"> Ciphertext</span>
            </span>
          </button>
        </div>

        {inputSource === 'camera' && (
          <CameraScanner
            onDetect={(raw) => handleDetectedRaw(raw, 'camera')}
            autoStartTrigger={autoStartCameraTrigger}
            onActiveChange={onScannerActiveChange}
          />
        )}

        {inputSource === 'image' && (
          <div>
            <input
              ref={fileInputRef}
              id="input-qr-file"
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void handleImageFile(file)
                e.target.value = ''
              }}
            />

            <div
              role="button"
              tabIndex={0}
              className={`dropzone${isDragging ? ' is-dragging' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  fileInputRef.current?.click()
                }
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDragging(true)
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <ImageUp size={28} strokeWidth={1.7} />
              <span className="dropzone-title">Drop a QR image here or click to browse</span>
              <span className="dropzone-sub">
                Supports PNG, JPG, WebP screenshots or photos — decoded locally
              </span>
            </div>
          </div>
        )}

        {inputSource === 'paste' && (
          <div className="field-stack">
            <div className="field-group">
              <label htmlFor="input-paste-cipher" className="field-label">
                QR Payload or LOCQR1 Ciphertext
              </label>
              <textarea
                id="input-paste-cipher"
                className="text-area mono"
                rows={4}
                placeholder="Paste a LOCQR1:... ciphertext or standard QR string..."
                value={pasteDraft}
                onChange={(e) => {
                  const val = e.target.value
                  setPasteDraft(val)
                  setScannedRaw(val.trim())
                  setUnlockedSecret(null)
                  setDecryptError(null)
                }}
              />
            </div>
          </div>
        )}

        {scanError && (
          <div className="form-error" style={{ marginTop: 12 }} role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{scanError}</span>
          </div>
        )}

        <div className="demo-bar">
          <span>No QR handy? Try a real AES-256-GCM sample.</span>
          <button
            id="btn-load-demo"
            type="button"
            className="inline-link-btn"
            onClick={() => void handleLoadDemo()}
          >
            <Sparkles size={13} />
            <span>Load Sample LocQR</span>
          </button>
        </div>
      </section>

      {/* Right Column: Decrypt & Reveal Stage */}
      <section
        ref={resultCardRef}
        className="surface-card qr-stage-card"
        aria-label="Decrypt and Reveal Secret"
      >
        <div className="card-header">
          <h2 className="card-title">
            {unlockedSecret ? <LockOpen size={17} /> : <KeyRound size={17} />}
            <span>
              {unlockedSecret
                ? 'Unlocked Content'
                : scannedRaw && !isEncryptedLocQR
                  ? 'Decoded QR Content'
                  : 'Decrypt & Unlock'}
            </span>
          </h2>
          {unlockedSecret && (
            <button
              id="btn-clear-secret"
              type="button"
              className="inline-link-btn"
              onClick={() => {
                setUnlockedSecret(null)
                setDecryptKey('')
                setShowCredPassword(false)
                onToast('Secret locked and cleared from view')
              }}
            >
              <Lock size={13} />
              <span>Re-Lock Now</span>
            </button>
          )}
        </div>

        {!scannedRaw ? (
          <div className="qr-empty-state">
            <div className="qr-empty-icon">
              <KeyRound size={24} strokeWidth={1.7} />
            </div>
            <h3 className="qr-empty-title">Waiting for a QR Code</h3>
            <p className="qr-empty-desc">
              Scan with your camera, drop a saved QR image, or paste a payload. Encrypted codes
              will prompt for your password; standard codes display immediately.
            </p>
          </div>
        ) : !isEncryptedLocQR ? (
          <div className="field-stack">
            <div className="detected-chip is-plain">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldAlert size={15} />
                <span>
                  {isPlainImageQr ? 'Standard Image QR (Unencrypted)' : 'Standard QR (Unencrypted)'}
                </span>
              </span>
            </div>

            {isPlainImageQr && plainImageMime ? (
              <>
                <div className="unlocked-image-frame">
                  <img
                    src={scannedRaw}
                    alt="Decoded QR image"
                    className="unlocked-image"
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    id="btn-download-plain-image"
                    type="button"
                    className="btn-primary btn-accent"
                    style={{ width: 'auto', minHeight: 38 }}
                    onClick={() => handleDownloadDataUrlImage(scannedRaw, plainImageMime)}
                  >
                    <Download size={15} />
                    <span>Download Image</span>
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyText(scannedRaw, 'Base64 image')}
                  >
                    <Copy size={14} />
                    <span>Copy Base64</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="secret-box">
                  <pre className="secret-text-pre">{scannedRaw}</pre>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyText(scannedRaw, 'QR text')}
                  >
                    <Copy size={14} />
                    <span>Copy Text</span>
                  </button>

                  {getSafeHref(scannedRaw) && (
                    <a
                      href={getSafeHref(scannedRaw) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary"
                      style={{ textDecoration: 'none' }}
                    >
                      <ExternalLink size={14} />
                      <span>Open Link</span>
                    </a>
                  )}
                </div>
              </>
            )}
          </div>
        ) : !unlockedSecret ? (
          <form
            key={shakeTick}
            className={`field-stack${decryptError ? ' shake-error' : ''}`}
            onSubmit={handleDecrypt}
            noValidate
          >
            <div className="detected-chip">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={15} />
                <span>LocQR v{inspection?.version ?? 1} Encrypted Payload</span>
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem' }}>
                {inspection?.binaryBytes ?? 0} bytes
              </span>
            </div>

            {demoHint && (
              <div className="telemetry-bar" style={{ marginTop: 0 }}>
                <span>
                  Sample passphrase:{' '}
                  <strong style={{ color: 'var(--ink-primary)' }}>{demoHint}</strong>
                </span>
                <button
                  id="btn-fill-demo-key"
                  type="button"
                  className="inline-link-btn"
                  onClick={() => setDecryptKey(demoHint)}
                >
                  Fill key
                </button>
              </div>
            )}

            <div className="field-group">
              <label htmlFor="input-decrypt-key" className="field-label">
                Decryption Key / Passphrase
              </label>
              <div className="input-with-actions">
                <input
                  ref={keyInputRef}
                  id="input-decrypt-key"
                  type={showKey ? 'text' : 'password'}
                  className="text-input mono"
                  placeholder="Enter key to decrypt..."
                  value={decryptKey}
                  onChange={(e) => {
                    setDecryptKey(e.target.value)
                    if (decryptError) setDecryptError(null)
                  }}
                  autoComplete="off"
                  style={{ paddingRight: 42 }}
                />
                <div className="input-trailing">
                  <button
                    type="button"
                    className="inline-icon-btn"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide decryption key' : 'Show decryption key'}
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>

            {decryptError && (
              <div className="form-error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{decryptError}</span>
              </div>
            )}

            <button
              id="btn-decrypt-unlock"
              type="submit"
              className="btn-primary btn-accent"
              disabled={!decryptKey || isDecrypting}
            >
              <LockOpen size={16} />
              <span>{isDecrypting ? 'Verifying & Unlocking…' : 'Unlock Secret'}</span>
            </button>
          </form>
        ) : (
          <div className="unlocked-panel">
            <div className="unlocked-banner">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={15} />
                <span>Verified · AES-256-GCM Authentic</span>
              </span>

              <button
                type="button"
                className="inline-link-btn"
                onClick={() => setTimerPaused((p) => !p)}
                title="Toggle automatic 60-second screen clear"
              >
                <Timer size={13} />
                <span>{timerPaused ? 'Paused' : `${secondsLeft}s`}</span>
              </button>
            </div>

            {unlockedSecret.kind === 'text' && (
              <>
                <div className="secret-box">
                  <pre className="secret-text-pre">{unlockedSecret.text}</pre>
                </div>
                <button
                  id="btn-copy-unlocked-text"
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleCopyText(unlockedSecret.text, 'Decrypted text')}
                >
                  <Copy size={15} />
                  <span>Copy Secret Text</span>
                </button>
              </>
            )}

            {unlockedSecret.kind === 'url' && (
              <>
                <div className="secret-box">
                  {unlockedSecret.title && (
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontWeight: 700,
                        marginBottom: 6,
                      }}
                    >
                      {unlockedSecret.title}
                    </div>
                  )}
                  <pre className="secret-text-pre">{unlockedSecret.url}</pre>
                </div>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    id="btn-copy-unlocked-url"
                    type="button"
                    className="btn-secondary"
                    onClick={() => void handleCopyText(unlockedSecret.url, 'URL')}
                  >
                    <Copy size={15} />
                    <span>Copy URL</span>
                  </button>

                  {getSafeHref(unlockedSecret.url) && (
                    <a
                      id="link-open-unlocked-url"
                      href={getSafeHref(unlockedSecret.url) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary btn-accent"
                      style={{ width: 'auto', minHeight: 38, textDecoration: 'none' }}
                    >
                      <ExternalLink size={15} />
                      <span>Open Link</span>
                    </a>
                  )}
                </div>
              </>
            )}

            {unlockedSecret.kind === 'image' && (() => {
              const dataUrl = `data:${unlockedSecret.image.mimeType};base64,${unlockedSecret.image.base64}`
              return (
                <>
                  <div className="unlocked-image-frame">
                    <img
                      src={dataUrl}
                      alt={unlockedSecret.image.caption || 'Unlocked LocQR secret image'}
                      className="unlocked-image"
                    />
                    {unlockedSecret.image.caption && (
                      <div className="unlocked-image-caption">
                        {unlockedSecret.image.caption}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      id="btn-download-unlocked-image"
                      type="button"
                      className="btn-primary btn-accent"
                      style={{ width: 'auto', minHeight: 38 }}
                      onClick={() =>
                        handleDownloadDataUrlImage(
                          dataUrl,
                          unlockedSecret.image.mimeType,
                          unlockedSecret.image.caption,
                        )
                      }
                    >
                      <Download size={15} />
                      <span>Download Image</span>
                    </button>

                    <button
                      id="btn-copy-unlocked-image-b64"
                      type="button"
                      className="btn-secondary"
                      onClick={() => void handleCopyText(dataUrl, 'Base64 image')}
                    >
                      <Copy size={15} />
                      <span>Copy Base64</span>
                    </button>
                  </div>
                </>
              )
            })()}

            {unlockedSecret.kind === 'credentials' && (
              <div className="secret-box">
                <div className="cred-rows">
                  {unlockedSecret.credentials.service && (
                    <div className="cred-row">
                      <div>
                        <div className="cred-key">Service</div>
                        <div className="cred-val">{unlockedSecret.credentials.service}</div>
                      </div>
                    </div>
                  )}

                  {unlockedSecret.credentials.username && (
                    <div className="cred-row">
                      <div>
                        <div className="cred-key">Username</div>
                        <div className="cred-val">{unlockedSecret.credentials.username}</div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ minHeight: 32, padding: '4px 10px' }}
                        onClick={() =>
                          void handleCopyText(
                            unlockedSecret.credentials.username,
                            'Username',
                          )
                        }
                      >
                        <Copy size={13} />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}

                  {unlockedSecret.credentials.password && (
                    <div className="cred-row">
                      <div>
                        <div className="cred-key">Password / Secret</div>
                        <div className="cred-val">
                          {showCredPassword
                            ? unlockedSecret.credentials.password
                            : '•'.repeat(
                                Math.min(18, unlockedSecret.credentials.password.length),
                              )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ minHeight: 32, padding: '4px 9px' }}
                          onClick={() => setShowCredPassword((v) => !v)}
                          aria-label={showCredPassword ? 'Hide password' : 'Reveal password'}
                        >
                          {showCredPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ minHeight: 32, padding: '4px 10px' }}
                          onClick={() =>
                            void handleCopyText(
                              unlockedSecret.credentials.password,
                              'Password',
                            )
                          }
                        >
                          <Copy size={13} />
                          <span>Copy</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {unlockedSecret.credentials.notes && (
                    <div className="cred-row">
                      <div>
                        <div className="cred-key">Notes</div>
                        <div className="cred-val">{unlockedSecret.credentials.notes}</div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
