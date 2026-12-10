import {
  AlertCircle,
  ArrowLeft,
  Camera,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  ImageUp,
  Lock,
  LockOpen,
  ShieldCheck,
  Sparkles,
  Timer,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { trackEvent } from '../lib/analytics'
import {
  type LocQRSecret,
  decryptPayload,
  encryptSecret,
  extractLocQRLabel,
  getSafeHref,
  isLocQRPayload,
  isSafeImageDataUrl,
} from '../lib/crypto'
import {
  dataUrlToBlob,
  getExtensionForMime,
  imageElementToPngBlob,
  isIosDevice,
  saveImageBlob,
} from '../lib/image'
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
  const [inputSource, setInputSource] = useState<InputSource>('camera')
  const [scannedRaw, setScannedRaw] = useState(() => initialPayload ?? '')
  const [pasteDraft, setPasteDraft] = useState('')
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
  // Pre-converted PNG blob for instant synchronous navigator.share on iOS (WebP -> PNG)
  const readyPngBlobRef = useRef<Blob | null>(null)
  const onIos = isIosDevice()

  useEffect(() => {
    if (initialPayload && isLocQRPayload(initialPayload)) {
      keyInputRef.current?.focus()
    }
  }, [initialPayload])

  // Auto-clear decrypted secret after 60s
  useEffect(() => {
    if (!unlockedSecret || timerPaused) return
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          readyPngBlobRef.current = null
          setUnlockedSecret(null)
          setDecryptKey('')
          setShowCredPassword(false)
          onToast('Secret cleared automatically')
          return AUTO_CLEAR_SECONDS
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [unlockedSecret, timerPaused, onToast])

  const handleDetectedRaw = (
    raw: string,
    source: 'camera' | 'image' | 'paste' | 'demo',
  ) => {
    const trimmed = raw.trim()
    const encrypted = isLocQRPayload(trimmed)
    readyPngBlobRef.current = null
    setScannedRaw(trimmed)
    setUnlockedSecret(null)
    setDecryptError(null)
    setScanError(null)
    setDemoHint(null)
    trackEvent({ event: 'locqr_qr_scanned', source, encrypted })

    if (encrypted) {
      setTimeout(() => keyInputRef.current?.focus(), 60)
    }
  }

  const handleImageFile = async (file: File) => {
    setScanError(null)
    if (!file.type.startsWith('image/')) {
      setScanError('Please select a PNG, JPG, or WebP image.')
      return
    }
    try {
      const decoded = await decodeQrFromImageFile(file)
      if (!decoded) {
        setScanError('No QR code found in that image.')
        return
      }
      handleDetectedRaw(decoded, 'image')
    } catch {
      setScanError('Could not read image file.')
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleImageFile(file)
  }

  const handleLoadDemo = async () => {
    try {
      const demoKey = 'vault-2026'
      const encrypted = await encryptSecret(
        {
          kind: 'credentials',
          credentials: {
            service: 'Studio Guest Wi-Fi',
            username: 'Studio-5GHz',
            password: 'cedar-amber-9421',
          },
        },
        demoKey,
      )
      readyPngBlobRef.current = null
      setScannedRaw(encrypted.payload)
      setUnlockedSecret(null)
      setDecryptKey('')
      setDecryptError(null)
      setScanError(null)
      setDemoHint(demoKey)
      trackEvent({ event: 'locqr_qr_scanned', source: 'demo', encrypted: true })
      setTimeout(() => keyInputRef.current?.focus(), 60)
    } catch {
      onToast('Could not load sample')
    }
  }

  const handleDecrypt = async (e: FormEvent) => {
    e.preventDefault()
    if (!scannedRaw) return
    setDecryptError(null)
    setIsDecrypting(true)

    try {
      const secret = await decryptPayload(scannedRaw, decryptKey)
      readyPngBlobRef.current = null
      setUnlockedSecret(secret)
      setShowCredPassword(false)
      setSecondsLeft(AUTO_CLEAR_SECONDS)
      setTimerPaused(false)
      trackEvent({ event: 'locqr_qr_unlocked', content_type: secret.kind })
      onToast('Unlocked')
    } catch (err) {
      setDecryptError(
        err instanceof Error ? err.message : 'Incorrect password or invalid QR.',
      )
      setShakeTick((n) => n + 1)
    } finally {
      setIsDecrypting(false)
    }
  }

  const handleReset = () => {
    readyPngBlobRef.current = null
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

  const handleUnlockedImgLoad = (img: HTMLImageElement) => {
    void imageElementToPngBlob(img).then((pngBlob) => {
      if (pngBlob) readyPngBlobRef.current = pngBlob
    })
  }

  const handleDownloadDataUrlImage = async (
    dataUrl: string,
    mime: string,
    nameHint?: string,
  ) => {
    try {
      const safeName = (nameHint?.trim() || 'locqr-image')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')

      // On iOS, prefer pre-converted PNG so Photos always shows "Save Image" reliably
      const usePng = onIos && readyPngBlobRef.current !== null
      const blob = usePng ? readyPngBlobRef.current! : dataUrlToBlob(dataUrl)
      const ext = usePng ? 'png' : getExtensionForMime(mime)
      const filename = `${safeName || 'locqr-image'}.${ext}`

      const result = await saveImageBlob(blob, filename, nameHint || 'LocQR Image')
      if (result === 'downloaded') {
        onToast('Image saved')
      } else if (result === 'shared') {
        onToast('Image saved / shared')
      }
    } catch {
      onToast('Long-press the image to save to Photos')
    }
  }

  const isEncryptedLocQR = Boolean(scannedRaw && isLocQRPayload(scannedRaw))
  const qrLabel = isEncryptedLocQR ? extractLocQRLabel(scannedRaw) : null
  const isPlainImageQr = Boolean(scannedRaw && !isEncryptedLocQR && isSafeImageDataUrl(scannedRaw))
  const plainImageMime = isPlainImageQr
    ? (scannedRaw.match(/^data:(image\/[a-z]+);base64,/)?.[1] ?? 'image/webp')
    : null

  // Focused Unlock / Decoded View once a QR payload has been captured
  if (scannedRaw) {
    return (
      <section className="md-card" aria-label="Scanned QR Result">
        <div className="md-card-top">
          <button
            id="btn-reset-unlock"
            type="button"
            className="md-text-btn"
            onClick={handleReset}
          >
            <ArrowLeft size={16} />
            <span>Scan another</span>
          </button>

          {unlockedSecret && (
            <button
              type="button"
              className="md-status-chip is-locked"
              onClick={() => setTimerPaused((p) => !p)}
              title="Tap to pause auto-clear timer"
            >
              <Timer size={13} />
              <span>{timerPaused ? 'Paused' : `${secondsLeft}s`}</span>
            </button>
          )}

          {unlockedSecret && (
            <button
              id="btn-clear-secret"
              type="button"
              className="md-text-btn"
              onClick={() => {
                setUnlockedSecret(null)
                setDecryptKey('')
                setShowCredPassword(false)
                onToast('Re-locked')
              }}
            >
              <Lock size={14} />
              <span>Lock</span>
            </button>
          )}
        </div>

        {/* Unencrypted standard QR */}
        {!isEncryptedLocQR && (
          <div className="md-stack">
            <span className="md-status-chip is-plain">
              {isPlainImageQr ? 'Standard Image QR' : 'Standard QR (Unencrypted)'}
            </span>

            {isPlainImageQr && plainImageMime ? (
              <>
                <div className="md-unlocked-img-box">
                  <img
                    src={scannedRaw}
                    alt="Decoded QR image"
                    className="md-unlocked-img"
                    onLoad={(e) => handleUnlockedImgLoad(e.currentTarget)}
                  />
                  {onIos && (
                    <span className="md-helper">
                      Tap Save Image or press &amp; hold the image to save to Photos.
                    </span>
                  )}
                </div>
                <div className="md-row-actions">
                  <button
                    id="btn-download-plain-image"
                    type="button"
                    className="md-filled-btn"
                    onClick={() => void handleDownloadDataUrlImage(scannedRaw, plainImageMime)}
                  >
                    <Download size={16} />
                    <span>{onIos ? 'Save Image' : 'Download Image'}</span>
                  </button>
                  <button
                    type="button"
                    className="md-tonal-btn"
                    onClick={() => void handleCopyText(scannedRaw, 'Base64')}
                  >
                    <Copy size={15} />
                    <span>Base64</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="md-secret-surface">
                  <pre className="md-mono-block">{scannedRaw}</pre>
                </div>
                <div className="md-row-actions">
                  <button
                    type="button"
                    className="md-tonal-btn"
                    onClick={() => void handleCopyText(scannedRaw, 'Text')}
                  >
                    <Copy size={15} />
                    <span>Copy</span>
                  </button>
                  {getSafeHref(scannedRaw) && (
                    <a
                      href={getSafeHref(scannedRaw) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="md-filled-btn"
                      style={{ textDecoration: 'none' }}
                    >
                      <ExternalLink size={15} />
                      <span>Open Link</span>
                    </a>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* Encrypted QR awaiting password */}
        {isEncryptedLocQR && !unlockedSecret && (
          <form
            key={shakeTick}
            className={`md-stack${decryptError ? ' shake-error' : ''}`}
            onSubmit={handleDecrypt}
            noValidate
          >
            <div className="md-lock-header">
              <div className="md-lock-circle">
                <Lock size={22} />
              </div>
              <div>
                <h2 className="md-card-heading">{qrLabel || 'Encrypted QR Detected'}</h2>
                <p className="md-body-muted">
                  {qrLabel
                    ? 'Encrypted QR · Enter password to unlock locally.'
                    : 'Enter the password to unlock locally.'}
                </p>
              </div>
            </div>

            {demoHint && (
              <div className="md-demo-chip-bar">
                <span>
                  Sample password: <strong>{demoHint}</strong>
                </span>
                <button
                  id="btn-fill-demo-key"
                  type="button"
                  className="md-inline-btn"
                  onClick={() => setDecryptKey(demoHint)}
                >
                  Fill
                </button>
              </div>
            )}

            <div className="md-field">
              <label htmlFor="input-decrypt-key" className="md-label">
                Password
              </label>
              <div className="md-input-wrap">
                <input
                  ref={keyInputRef}
                  id="input-decrypt-key"
                  type={showKey ? 'text' : 'password'}
                  className="md-input mono has-one-icon"
                  placeholder="Enter decryption password"
                  value={decryptKey}
                  onChange={(e) => {
                    setDecryptKey(e.target.value)
                    if (decryptError) setDecryptError(null)
                  }}
                  autoComplete="off"
                />
                <div className="md-input-end">
                  <button
                    type="button"
                    className="md-icon-btn md-icon-btn-sm"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide password' : 'Show password'}
                  >
                    {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>

            {decryptError && (
              <div className="md-error-box" role="alert">
                <AlertCircle size={16} />
                <span>{decryptError}</span>
              </div>
            )}

            <button
              id="btn-decrypt-unlock"
              type="submit"
              className="md-filled-btn"
              disabled={!decryptKey || isDecrypting}
            >
              <LockOpen size={17} />
              <span>{isDecrypting ? 'Unlocking…' : 'Unlock'}</span>
            </button>
          </form>
        )}

        {/* Unlocked secret reveal */}
        {unlockedSecret && (
          <div className="md-stack">
            {qrLabel && <h2 className="md-card-heading">{qrLabel}</h2>}
            <div className="md-verified-row">
              <ShieldCheck size={16} />
              <span>Verified · Decrypted locally</span>
            </div>

            {unlockedSecret.kind === 'text' && (
              <>
                <div className="md-secret-surface">
                  <pre className="md-mono-block">{unlockedSecret.text}</pre>
                </div>
                <button
                  id="btn-copy-unlocked-text"
                  type="button"
                  className="md-tonal-btn"
                  onClick={() => void handleCopyText(unlockedSecret.text, 'Text')}
                >
                  <Copy size={16} />
                  <span>Copy Text</span>
                </button>
              </>
            )}

            {unlockedSecret.kind === 'url' && (
              <>
                <div className="md-secret-surface">
                  {unlockedSecret.title && (
                    <div className="md-secret-title">{unlockedSecret.title}</div>
                  )}
                  <pre className="md-mono-block">{unlockedSecret.url}</pre>
                </div>
                <div className="md-row-actions">
                  <button
                    id="btn-copy-unlocked-url"
                    type="button"
                    className="md-tonal-btn"
                    onClick={() => void handleCopyText(unlockedSecret.url, 'Link')}
                  >
                    <Copy size={15} />
                    <span>Copy</span>
                  </button>
                  {getSafeHref(unlockedSecret.url) && (
                    <a
                      id="link-open-unlocked-url"
                      href={getSafeHref(unlockedSecret.url) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="md-filled-btn"
                      style={{ textDecoration: 'none' }}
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
                  <div className="md-unlocked-img-box">
                    <img
                      src={dataUrl}
                      alt={unlockedSecret.image.caption || 'Unlocked secret image'}
                      className="md-unlocked-img"
                      onLoad={(e) => handleUnlockedImgLoad(e.currentTarget)}
                    />
                    {unlockedSecret.image.caption && (
                      <div className="md-img-caption">{unlockedSecret.image.caption}</div>
                    )}
                    {onIos && (
                      <span className="md-helper">
                        Tap Save Image or press &amp; hold the image to save to Photos.
                      </span>
                    )}
                  </div>
                  <div className="md-row-actions">
                    <button
                      id="btn-download-unlocked-image"
                      type="button"
                      className="md-filled-btn"
                      onClick={() =>
                        void handleDownloadDataUrlImage(
                          dataUrl,
                          unlockedSecret.image.mimeType,
                          unlockedSecret.image.caption,
                        )
                      }
                    >
                      <Download size={16} />
                      <span>{onIos ? 'Save Image' : 'Download Image'}</span>
                    </button>
                    <button
                      id="btn-copy-unlocked-image-b64"
                      type="button"
                      className="md-tonal-btn"
                      onClick={() => void handleCopyText(dataUrl, 'Base64')}
                    >
                      <Copy size={15} />
                      <span>Base64</span>
                    </button>
                  </div>
                </>
              )
            })()}

            {unlockedSecret.kind === 'credentials' && (
              <div className="md-secret-surface">
                <div className="md-cred-list">
                  {unlockedSecret.credentials.service && (
                    <div className="md-cred-item">
                      <div>
                        <span className="md-cred-label">Service</span>
                        <div className="md-cred-value">{unlockedSecret.credentials.service}</div>
                      </div>
                    </div>
                  )}

                  {unlockedSecret.credentials.username && (
                    <div className="md-cred-item">
                      <div>
                        <span className="md-cred-label">Username</span>
                        <div className="md-cred-value">{unlockedSecret.credentials.username}</div>
                      </div>
                      <button
                        type="button"
                        className="md-icon-btn"
                        onClick={() =>
                          void handleCopyText(unlockedSecret.credentials.username, 'Username')
                        }
                        aria-label="Copy username"
                      >
                        <Copy size={16} />
                      </button>
                    </div>
                  )}

                  {unlockedSecret.credentials.password && (
                    <div className="md-cred-item">
                      <div>
                        <span className="md-cred-label">Password</span>
                        <div className="md-cred-value">
                          {showCredPassword
                            ? unlockedSecret.credentials.password
                            : '•'.repeat(
                                Math.min(18, unlockedSecret.credentials.password.length),
                              )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="md-icon-btn"
                          onClick={() => setShowCredPassword((v) => !v)}
                          aria-label={showCredPassword ? 'Hide password' : 'Show password'}
                        >
                          {showCredPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                        <button
                          type="button"
                          className="md-icon-btn"
                          onClick={() =>
                            void handleCopyText(unlockedSecret.credentials.password, 'Password')
                          }
                          aria-label="Copy password"
                        >
                          <Copy size={16} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    )
  }

  // Acquire QR View
  return (
    <section className="md-card" aria-label="Scan or Open QR Code">
      <div className="md-chip-row md-chip-row-three" role="tablist" aria-label="QR input method">
        <button
          id="tab-input-camera"
          type="button"
          role="tab"
          aria-selected={inputSource === 'camera'}
          className={`md-chip${inputSource === 'camera' ? ' is-selected' : ''}`}
          onClick={() => {
            setInputSource('camera')
            setScanError(null)
          }}
        >
          {inputSource === 'camera' ? <Check size={14} /> : <Camera size={14} />}
          <span>Camera</span>
        </button>

        <button
          id="tab-input-image"
          type="button"
          role="tab"
          aria-selected={inputSource === 'image'}
          className={`md-chip${inputSource === 'image' ? ' is-selected' : ''}`}
          onClick={() => {
            setInputSource('image')
            setScanError(null)
          }}
        >
          {inputSource === 'image' ? <Check size={14} /> : <ImageUp size={14} />}
          <span>Image</span>
        </button>

        <button
          id="tab-input-paste"
          type="button"
          role="tab"
          aria-selected={inputSource === 'paste'}
          className={`md-chip${inputSource === 'paste' ? ' is-selected' : ''}`}
          onClick={() => {
            setInputSource('paste')
            setScanError(null)
          }}
        >
          {inputSource === 'paste' ? <Check size={14} /> : <ClipboardPaste size={14} />}
          <span>Paste</span>
        </button>
      </div>

      <div className="md-stack">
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
              className={`md-dropzone${isDragging ? ' is-dragging' : ''}`}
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
              <ImageUp size={26} strokeWidth={1.8} />
              <span className="md-dropzone-title">Drop or select a QR image</span>
              <span className="md-dropzone-sub">Decoded offline in your browser</span>
            </div>
          </div>
        )}

        {inputSource === 'paste' && (
          <div className="md-stack-sm">
            <div className="md-field">
              <label htmlFor="input-paste-cipher" className="md-label">
                Ciphertext or QR text
              </label>
              <textarea
                id="input-paste-cipher"
                className="md-textarea mono"
                rows={3}
                placeholder="Paste LOCQR1:... or any QR text"
                value={pasteDraft}
                onChange={(e) => setPasteDraft(e.target.value)}
              />
            </div>
            <button
              id="btn-load-pasted"
              type="button"
              className="md-filled-btn"
              disabled={!pasteDraft.trim()}
              onClick={() => handleDetectedRaw(pasteDraft, 'paste')}
            >
              Continue
            </button>
          </div>
        )}

        {scanError && (
          <div className="md-error-box" role="alert">
            <AlertCircle size={16} />
            <span>{scanError}</span>
          </div>
        )}

        <div className="md-center-link">
          <button
            id="btn-load-demo"
            type="button"
            className="md-text-btn"
            onClick={() => void handleLoadDemo()}
          >
            <Sparkles size={14} />
            <span>Try a sample encrypted QR</span>
          </button>
        </div>
      </div>
    </section>
  )
}
