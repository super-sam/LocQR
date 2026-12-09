import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Dices,
  Download,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  ImageUp,
  KeyRound,
  Link2,
  Lock,
  LockOpen,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useMemo, useRef, useState } from 'react'
import {
  type EncryptResult,
  type LocQRSecret,
  type SecretKind,
  encryptSecret,
} from '../lib/crypto'
import {
  type CompressedImageResult,
  type ImageFitPreset,
  compressImageForQr,
  formatBytes,
} from '../lib/image'
import { evaluateKeyStrength, generatePassphrase } from '../lib/passphrase'
import {
  type ErrorCorrectionLevel,
  type QrRenderMeta,
  buildPrintableCardBlob,
  formatPlaintextPayload,
  renderQrCode,
} from '../lib/qr'

interface LockPanelProps {
  onToast: (message: string) => void
  onTestUnlock: (payload: string) => void
}

interface GeneratedOutput {
  payload: string
  isEncrypted: boolean
  encResult: EncryptResult | null
  qrMeta: QrRenderMeta
  usedEcLevel: ErrorCorrectionLevel
}

const EC_OPTIONS: { level: ErrorCorrectionLevel; pct: string; hint: string }[] = [
  { level: 'L', pct: '7%', hint: 'Compact matrix' },
  { level: 'M', pct: '15%', hint: 'Balanced default' },
  { level: 'Q', pct: '25%', hint: 'Print & stickers' },
  { level: 'H', pct: '30%', hint: 'Max damage recovery' },
]

const EC_FALLBACK_ORDER: ErrorCorrectionLevel[] = ['H', 'Q', 'M', 'L']

export function LockPanel({ onToast, onTestUnlock }: LockPanelProps) {
  const [kind, setKind] = useState<SecretKind>('text')

  // Text state
  const [secretText, setSecretText] = useState('')

  // URL state
  const [secretUrl, setSecretUrl] = useState('')
  const [urlTitle, setUrlTitle] = useState('')

  // Credentials state
  const [credService, setCredService] = useState('')
  const [credUsername, setCredUsername] = useState('')
  const [credPassword, setCredPassword] = useState('')
  const [credNotes, setCredNotes] = useState('')
  const [showCredPassword, setShowCredPassword] = useState(false)

  // Image state
  const [sourceImageFile, setSourceImageFile] = useState<File | null>(null)
  const [imagePreset, setImagePreset] = useState<ImageFitPreset>('scannable')
  const [compressedImage, setCompressedImage] = useState<CompressedImageResult | null>(null)
  const [imageCaption, setImageCaption] = useState('')
  const [isCompressingImage, setIsCompressingImage] = useState(false)
  const [isDraggingImage, setIsDraggingImage] = useState(false)
  const imageFileInputRef = useRef<HTMLInputElement | null>(null)

  // Key & QR Options (Key is optional — empty creates a standard unencrypted QR)
  const [passphrase, setPassphrase] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [showOptions, setShowOptions] = useState(false)
  const [ecLevel, setEcLevel] = useState<ErrorCorrectionLevel>('M')
  const [publicLabel, setPublicLabel] = useState('')

  // Generated output state
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [output, setOutput] = useState<GeneratedOutput | null>(null)
  const [previewMode, setPreviewMode] = useState<'qr' | 'plain-sight'>('qr')

  const keyStrength = useMemo(() => evaluateKeyStrength(passphrase), [passphrase])
  const willEncrypt = passphrase.length > 0

  const runImageCompression = async (
    file: File,
    preset: ImageFitPreset,
    encrypted: boolean,
  ) => {
    setError(null)
    setIsCompressingImage(true)
    try {
      const result = await compressImageForQr(file, preset, encrypted)
      setSourceImageFile(file)
      setCompressedImage(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process image.')
    } finally {
      setIsCompressingImage(false)
    }
  }

  const handleSelectImageFile = (file: File) => {
    void runImageCompression(file, imagePreset, willEncrypt)
  }

  const handleImageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDraggingImage(false)
    const file = e.dataTransfer.files?.[0]
    if (file) {
      handleSelectImageFile(file)
    }
  }

  const handleChangeImagePreset = (nextPreset: ImageFitPreset) => {
    setImagePreset(nextPreset)
    if (sourceImageFile) {
      void runImageCompression(sourceImageFile, nextPreset, willEncrypt)
    }
  }

  const buildSecretObject = (imageOverride?: CompressedImageResult | null): LocQRSecret => {
    if (kind === 'text') {
      return { kind: 'text', text: secretText }
    }
    if (kind === 'url') {
      return { kind: 'url', url: secretUrl, title: urlTitle || undefined }
    }
    if (kind === 'image') {
      const img = imageOverride ?? compressedImage
      return {
        kind: 'image',
        image: {
          mimeType: img?.mimeType ?? 'image/webp',
          base64: img?.base64 ?? '',
          caption: imageCaption.trim() || undefined,
        },
      }
    }
    return {
      kind: 'credentials',
      credentials: {
        service: credService,
        username: credUsername,
        password: credPassword,
        notes: credNotes || undefined,
      },
    }
  }

  const hasContent = useMemo(() => {
    if (kind === 'text') return secretText.trim().length > 0
    if (kind === 'url') return secretUrl.trim().length > 0
    if (kind === 'image') return Boolean(compressedImage && !isCompressingImage)
    return (
      credService.trim().length > 0 ||
      credUsername.trim().length > 0 ||
      credPassword.length > 0
    )
  }, [
    kind,
    secretText,
    secretUrl,
    compressedImage,
    isCompressingImage,
    credService,
    credUsername,
    credPassword,
  ])

  const renderWithEcFallback = async (
    payload: string,
    preferred: ErrorCorrectionLevel,
  ): Promise<{ qrMeta: QrRenderMeta; usedEcLevel: ErrorCorrectionLevel }> => {
    const startIdx = EC_FALLBACK_ORDER.indexOf(preferred)
    const candidates = EC_FALLBACK_ORDER.slice(startIdx === -1 ? 2 : startIdx)
    let lastError: unknown = null
    for (const candidate of candidates) {
      try {
        const qrMeta = await renderQrCode(payload, candidate)
        return { qrMeta, usedEcLevel: candidate }
      } catch (err) {
        lastError = err
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Payload exceeds max QR capacity.')
  }

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsGenerating(true)

    try {
      // Ensure image fits the exact encrypted vs unencrypted budget if user toggled password after uploading
      let readyImage = compressedImage
      if (kind === 'image' && sourceImageFile && compressedImage) {
        const budgetMismatch =
          !willEncrypt && compressedImage.dataUrl.length > 2300
        if (budgetMismatch) {
          readyImage = await compressImageForQr(sourceImageFile, imagePreset, false)
          setCompressedImage(readyImage)
        }
      }

      const secret = buildSecretObject(readyImage)
      if (willEncrypt) {
        const encResult = await encryptSecret(secret, passphrase)
        const { qrMeta, usedEcLevel } = await renderWithEcFallback(encResult.payload, ecLevel)
        if (usedEcLevel !== ecLevel) {
          setEcLevel(usedEcLevel)
        }
        setOutput({
          payload: encResult.payload,
          isEncrypted: true,
          encResult,
          qrMeta,
          usedEcLevel,
        })
        setPreviewMode('qr')
        onToast(
          usedEcLevel !== ecLevel
            ? `Encrypted QR locked (auto-adjusted EC to ${usedEcLevel} to fit image)`
            : 'Encrypted QR locked with AES-256-GCM',
        )
      } else {
        const plainPayload = formatPlaintextPayload(secret)
        if (!plainPayload.trim()) {
          setError('Enter content before generating a QR code.')
          return
        }
        const { qrMeta, usedEcLevel } = await renderWithEcFallback(plainPayload, ecLevel)
        if (usedEcLevel !== ecLevel) {
          setEcLevel(usedEcLevel)
        }
        setOutput({
          payload: plainPayload,
          isEncrypted: false,
          encResult: null,
          qrMeta,
          usedEcLevel,
        })
        setPreviewMode('qr')
        onToast('Standard QR generated (no password)')
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to encode payload into QR matrix.'
      if (msg.toLowerCase().includes('amount of data is too big')) {
        setError(
          kind === 'image'
            ? 'Image is slightly too large for a single QR code. Switch to "Scannable" preset or pick a simpler image.'
            : 'Payload exceeds QR capacity at this error-correction level. Shorten the content or lower Error Correction to L.',
        )
      } else {
        setError(msg)
      }
    } finally {
      setIsGenerating(false)
    }
  }

  const handleGeneratePassphrase = () => {
    const generated = generatePassphrase()
    setPassphrase(generated)
    setShowKey(true)
    onToast('Generated strong passphrase — copy or save it safely')
  }

  const handleCopyKey = async () => {
    if (!passphrase) return
    try {
      await navigator.clipboard.writeText(passphrase)
      onToast('Encryption key copied to clipboard')
    } catch {
      onToast('Copy failed — select and copy manually')
    }
  }

  const handleCopyImageBase64 = async () => {
    if (!compressedImage) return
    try {
      await navigator.clipboard.writeText(compressedImage.dataUrl)
      onToast('Compressed image Base64 Data URL copied')
    } catch {
      onToast('Copy failed')
    }
  }

  const handleDownloadPng = async () => {
    if (!output) return
    try {
      const blob = await buildPrintableCardBlob(
        output.payload,
        output.usedEcLevel,
        publicLabel,
        output.isEncrypted,
      )
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const safeName = (
        publicLabel.trim() || (output.isEncrypted ? 'locqr-vault' : 'locqr-standard')
      )
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      a.href = url
      a.download = `${safeName || 'locqr'}.png`
      a.click()
      URL.revokeObjectURL(url)
      onToast('Saved printable PNG card')
    } catch {
      onToast('Could not generate PNG card')
    }
  }

  const handleDownloadSvg = () => {
    if (!output) return
    const blob = new Blob([output.qrMeta.svgString], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const safeName = (
      publicLabel.trim() || (output.isEncrypted ? 'locqr-vault' : 'locqr-standard')
    )
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    a.href = url
    a.download = `${safeName || 'locqr'}.svg`
    a.click()
    URL.revokeObjectURL(url)
    onToast('Saved vector SVG QR code')
  }

  const handleCopyQrImage = async () => {
    if (!output) return
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        onToast('Image clipboard copy is not supported in this browser — use Download PNG')
        return
      }
      const blob = await buildPrintableCardBlob(
        output.payload,
        output.usedEcLevel,
        publicLabel,
        output.isEncrypted,
      )
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      onToast('QR card image copied to clipboard')
    } catch {
      onToast('Could not copy image — try Download PNG')
    }
  }

  const handleCopyRawPayload = async () => {
    if (!output) return
    try {
      await navigator.clipboard.writeText(output.payload)
      onToast(output.isEncrypted ? 'Ciphertext string copied' : 'QR payload copied')
    } catch {
      onToast('Copy failed')
    }
  }

  const handleReRenderEc = async (nextLevel: ErrorCorrectionLevel) => {
    setEcLevel(nextLevel)
    if (output) {
      try {
        const qrMeta = await renderQrCode(output.payload, nextLevel)
        setOutput({ ...output, qrMeta, usedEcLevel: nextLevel })
        setError(null)
      } catch {
        setError(`Payload is too large for Error Correction ${nextLevel}. Try a lower level.`)
      }
    }
  }

  return (
    <div className="workspace-grid">
      {/* Left Column: Content & Optional Key Composer */}
      <form className="surface-card lock-form-card" onSubmit={handleGenerate} noValidate>
        <div className="card-header">
          <h2 className="card-title">
            {willEncrypt ? <Lock size={17} /> : <QrCode size={17} />}
            <span>{willEncrypt ? 'Lock Secret Payload' : 'Create QR Code'}</span>
          </h2>
          <span className="card-caption">{willEncrypt ? 'AES-256-GCM' : 'Standard QR'}</span>
        </div>

        <div className="sub-tabs has-four" role="tablist" aria-label="Content type">
          <button
            id="tab-kind-text"
            type="button"
            role="tab"
            aria-selected={kind === 'text'}
            className={`sub-tab${kind === 'text' ? ' is-active' : ''}`}
            onClick={() => setKind('text')}
          >
            <FileText size={14} />
            <span>
              Note<span className="hide-xs"> / Text</span>
            </span>
          </button>
          <button
            id="tab-kind-url"
            type="button"
            role="tab"
            aria-selected={kind === 'url'}
            className={`sub-tab${kind === 'url' ? ' is-active' : ''}`}
            onClick={() => setKind('url')}
          >
            <Link2 size={14} />
            <span>
              URL<span className="hide-xs"> / Link</span>
            </span>
          </button>
          <button
            id="tab-kind-creds"
            type="button"
            role="tab"
            aria-selected={kind === 'credentials'}
            className={`sub-tab${kind === 'credentials' ? ' is-active' : ''}`}
            onClick={() => setKind('credentials')}
          >
            <KeyRound size={14} />
            <span>
              <span className="hide-xs">Credentials</span>
              <span className="show-xs">Logins</span>
            </span>
          </button>
          <button
            id="tab-kind-image"
            type="button"
            role="tab"
            aria-selected={kind === 'image'}
            className={`sub-tab${kind === 'image' ? ' is-active' : ''}`}
            onClick={() => setKind('image')}
          >
            <ImageIcon size={14} />
            <span>Image</span>
          </button>
        </div>

        <div className="field-stack">
          {kind === 'text' && (
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor="input-secret-text" className="field-label">
                  Text or Note
                </label>
                <span className="field-hint">{secretText.length} chars</span>
              </div>
              <textarea
                id="input-secret-text"
                className="text-area"
                placeholder="Enter text, recovery codes, safe combinations, Wi-Fi password, or notes..."
                value={secretText}
                onChange={(e) => setSecretText(e.target.value)}
                rows={4}
              />
            </div>
          )}

          {kind === 'url' && (
            <>
              <div className="field-group">
                <label htmlFor="input-secret-url" className="field-label">
                  URL / Link
                </label>
                <input
                  id="input-secret-url"
                  type="url"
                  className="text-input mono"
                  placeholder="https://example.com/resource"
                  value={secretUrl}
                  onChange={(e) => setSecretUrl(e.target.value)}
                  autoComplete="off"
                />
              </div>
              {willEncrypt && (
                <div className="field-group">
                  <label htmlFor="input-url-title" className="field-label">
                    Encrypted Title{' '}
                    <span className="field-hint">(optional, hidden inside QR)</span>
                  </label>
                  <input
                    id="input-url-title"
                    type="text"
                    className="text-input"
                    placeholder="e.g., Family Emergency Document"
                    value={urlTitle}
                    onChange={(e) => setUrlTitle(e.target.value)}
                  />
                </div>
              )}
            </>
          )}

          {kind === 'credentials' && (
            <>
              <div className="field-group">
                <label htmlFor="input-cred-service" className="field-label">
                  Service / Label
                </label>
                <input
                  id="input-cred-service"
                  type="text"
                  className="text-input"
                  placeholder="e.g., Home NAS Admin or Office Wi-Fi"
                  value={credService}
                  onChange={(e) => setCredService(e.target.value)}
                  autoComplete="off"
                />
              </div>

              <div className="field-row">
                <div className="field-group">
                  <label htmlFor="input-cred-username" className="field-label">
                    Username / SSID
                  </label>
                  <input
                    id="input-cred-username"
                    type="text"
                    className="text-input mono"
                    placeholder="admin"
                    value={credUsername}
                    onChange={(e) => setCredUsername(e.target.value)}
                    autoComplete="off"
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="input-cred-password" className="field-label">
                    Password / Secret
                  </label>
                  <div className="input-with-actions">
                    <input
                      id="input-cred-password"
                      type={showCredPassword ? 'text' : 'password'}
                      className="text-input mono"
                      placeholder="••••••••••••"
                      value={credPassword}
                      onChange={(e) => setCredPassword(e.target.value)}
                      autoComplete="new-password"
                      style={{ paddingRight: 42 }}
                    />
                    <div className="input-trailing">
                      <button
                        type="button"
                        className="inline-icon-btn"
                        onClick={() => setShowCredPassword((v) => !v)}
                        aria-label={
                          showCredPassword ? 'Hide credential password' : 'Show credential password'
                        }
                      >
                        {showCredPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="input-cred-notes" className="field-label">
                  Notes <span className="field-hint">(optional)</span>
                </label>
                <input
                  id="input-cred-notes"
                  type="text"
                  className="text-input"
                  placeholder="2FA backup hint, PIN, or IP address"
                  value={credNotes}
                  onChange={(e) => setCredNotes(e.target.value)}
                />
              </div>
            </>
          )}

          {kind === 'image' && (
            <div className="field-stack">
              <input
                ref={imageFileInputRef}
                id="input-secret-image-file"
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) handleSelectImageFile(file)
                  e.target.value = ''
                }}
              />

              {!compressedImage ? (
                <div
                  role="button"
                  tabIndex={0}
                  className={`dropzone image-upload-zone${isDraggingImage ? ' is-dragging' : ''}`}
                  onClick={() => imageFileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      imageFileInputRef.current?.click()
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault()
                    setIsDraggingImage(true)
                  }}
                  onDragLeave={() => setIsDraggingImage(false)}
                  onDrop={handleImageDrop}
                >
                  <ImageUp size={26} strokeWidth={1.7} />
                  <span className="dropzone-title">
                    {isCompressingImage
                      ? 'Auto-fitting image for QR capacity…'
                      : 'Drop an image or tap to choose'}
                  </span>
                  <span className="dropzone-sub">
                    Auto-compressed locally to fit inside a single QR (best for icons, signatures,
                    or compact thumbnails)
                  </span>
                </div>
              ) : (
                <div className="image-preview-card">
                  <div className="image-preview-top">
                    <div className="image-thumb-wrap">
                      <img
                        src={compressedImage.dataUrl}
                        alt="Compressed QR image preview"
                        className="image-thumb"
                      />
                    </div>
                    <div className="image-meta-stack">
                      <div className="image-meta-title">
                        Auto-Fit Preview ({compressedImage.width}×{compressedImage.height} px)
                      </div>
                      <div className="image-meta-line">
                        {compressedImage.mimeType.replace('image/', '').toUpperCase()} ·{' '}
                        <strong>{formatBytes(compressedImage.compressedBytes)}</strong>{' '}
                        <span>(from {formatBytes(compressedImage.originalBytes)})</span>
                      </div>
                      <div className="image-meta-line">
                        Base64: {compressedImage.dataUrl.length} chars
                      </div>
                      <div className="image-meta-actions">
                        <button
                          id="btn-replace-image"
                          type="button"
                          className="inline-link-btn"
                          onClick={() => imageFileInputRef.current?.click()}
                        >
                          <RefreshCw size={12} />
                          <span>Replace</span>
                        </button>
                        <button
                          id="btn-copy-image-base64"
                          type="button"
                          className="inline-link-btn"
                          onClick={() => void handleCopyImageBase64()}
                        >
                          <Copy size={12} />
                          <span>Copy Base64</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="preset-row" role="radiogroup" aria-label="Image QR fit preset">
                    <button
                      id="btn-preset-scannable"
                      type="button"
                      role="radio"
                      aria-checked={imagePreset === 'scannable'}
                      className={`preset-pill${imagePreset === 'scannable' ? ' is-active' : ''}`}
                      onClick={() => handleChangeImagePreset('scannable')}
                      disabled={isCompressingImage}
                    >
                      <span>Scannable</span>
                      <small>Compact QR (~0.9 KB)</small>
                    </button>
                    <button
                      id="btn-preset-detail"
                      type="button"
                      role="radio"
                      aria-checked={imagePreset === 'detail'}
                      className={`preset-pill${imagePreset === 'detail' ? ' is-active' : ''}`}
                      onClick={() => handleChangeImagePreset('detail')}
                      disabled={isCompressingImage}
                    >
                      <span>Max Detail</span>
                      <small>Sharper, denser QR (~1.7 KB)</small>
                    </button>
                  </div>
                </div>
              )}

              {willEncrypt && compressedImage && (
                <div className="field-group">
                  <label htmlFor="input-image-caption" className="field-label">
                    Encrypted Caption{' '}
                    <span className="field-hint">(optional, hidden inside QR)</span>
                  </label>
                  <input
                    id="input-image-caption"
                    type="text"
                    className="text-input"
                    placeholder="e.g., Badge photo or key diagram"
                    value={imageCaption}
                    onChange={(e) => setImageCaption(e.target.value)}
                    maxLength={80}
                  />
                </div>
              )}
            </div>
          )}

          {/* Optional Encryption Passphrase */}
          <div className="field-group">
            <div className="field-label-row">
              <label htmlFor="input-encrypt-key" className="field-label">
                Password / Key <span className="field-hint">(optional)</span>
              </label>
              <button
                id="btn-generate-key"
                type="button"
                className="inline-link-btn"
                onClick={handleGeneratePassphrase}
              >
                <Dices size={13} />
                <span>Generate Key</span>
              </button>
            </div>

            <div className="input-with-actions">
              <input
                id="input-encrypt-key"
                type={showKey ? 'text' : 'password'}
                className="text-input mono"
                placeholder="Leave blank for standard QR, or set a key to encrypt..."
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoComplete="new-password"
              />
              <div className="input-trailing">
                {passphrase && (
                  <button
                    id="btn-copy-key"
                    type="button"
                    className="inline-icon-btn"
                    onClick={handleCopyKey}
                    title="Copy passphrase"
                    aria-label="Copy passphrase"
                  >
                    <Copy size={14} />
                  </button>
                )}
                <button
                  id="btn-toggle-key-visibility"
                  type="button"
                  className="inline-icon-btn"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide passphrase' : 'Show passphrase'}
                >
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {willEncrypt ? (
              <div className="strength-meter" aria-live="polite">
                <div className="strength-bars" aria-hidden="true">
                  {[1, 2, 3, 4].map((idx) => (
                    <span
                      key={idx}
                      className={`strength-bar${
                        keyStrength.score >= idx ? ` lvl-${keyStrength.score}` : ''
                      }`}
                    />
                  ))}
                </div>
                <div className="strength-meta">
                  <span>{keyStrength.hint}</span>
                  <span className={`strength-label lvl-${keyStrength.score}`}>
                    {keyStrength.label}
                  </span>
                </div>
              </div>
            ) : (
              <div className="unencrypted-hint">
                <LockOpen size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  No password set — generates a standard unencrypted QR readable by any camera.
                </span>
              </div>
            )}
          </div>

          {/* Collapsible QR Print & Error Correction Settings */}
          <div className="options-disclosure">
            <button
              id="btn-toggle-qr-options"
              type="button"
              className="disclosure-toggle"
              onClick={() => setShowOptions((v) => !v)}
              aria-expanded={showOptions}
            >
              {showOptions ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              <span>QR Card Label &amp; Error Correction ({ecLevel})</span>
            </button>

            {showOptions && (
              <div className="options-body">
                <div className="field-group">
                  <div className="field-label-row">
                    <label htmlFor="input-public-label" className="field-label">
                      Printed Card Label{' '}
                      <span className="field-hint">(visible plaintext on card)</span>
                    </label>
                  </div>
                  <input
                    id="input-public-label"
                    type="text"
                    className="text-input"
                    placeholder="e.g., Luggage Tag, Guest Wi-Fi"
                    value={publicLabel}
                    onChange={(e) => setPublicLabel(e.target.value)}
                    maxLength={48}
                  />
                </div>

                <div className="field-group">
                  <span className="field-label">Error Correction Level</span>
                  <div className="ec-selector" role="radiogroup" aria-label="QR error correction">
                    {EC_OPTIONS.map((opt) => (
                      <button
                        key={opt.level}
                        type="button"
                        role="radio"
                        aria-checked={ecLevel === opt.level}
                        className={`ec-pill${ecLevel === opt.level ? ' is-active' : ''}`}
                        onClick={() => void handleReRenderEc(opt.level)}
                        title={opt.hint}
                      >
                        <span className="ec-code">{opt.level}</span>
                        <span className="ec-pct">{opt.pct}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="form-error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          <button
            id="btn-encrypt-generate"
            type="submit"
            className="btn-primary"
            disabled={!hasContent || isGenerating}
          >
            {willEncrypt ? <Lock size={16} /> : <QrCode size={16} />}
            <span>
              {isGenerating
                ? willEncrypt
                  ? 'Deriving Key & Locking…'
                  : 'Encoding QR…'
                : willEncrypt
                  ? 'Encrypt & Generate QR'
                  : 'Generate Standard QR (No Password)'}
            </span>
          </button>
        </div>
      </form>

      {/* Right Column: Generated QR Stage */}
      <section className="surface-card qr-stage-card" aria-label="Generated QR Output">
        <div className="card-header">
          <h2 className="card-title">
            <QrCode size={17} />
            <span>{output?.isEncrypted === false ? 'Standard QR Output' : 'QR Output'}</span>
          </h2>

          {output && (
            <div className="qr-preview-toggle" role="tablist" aria-label="Output view mode">
              <button
                id="btn-view-qr"
                type="button"
                role="tab"
                aria-selected={previewMode === 'qr'}
                className={`qr-preview-tab${previewMode === 'qr' ? ' is-active' : ''}`}
                onClick={() => setPreviewMode('qr')}
              >
                QR Code
              </button>
              <button
                id="btn-view-plain-sight"
                type="button"
                role="tab"
                aria-selected={previewMode === 'plain-sight'}
                className={`qr-preview-tab${previewMode === 'plain-sight' ? ' is-active' : ''}`}
                onClick={() => setPreviewMode('plain-sight')}
              >
                What Cameras See
              </button>
            </div>
          )}
        </div>

        {!output ? (
          <div className="qr-empty-state">
            <div className="qr-empty-icon">
              <ShieldCheck size={26} strokeWidth={1.7} />
            </div>
            <h3 className="qr-empty-title">Ready to Generate Your QR</h3>
            <p className="qr-empty-desc">
              Enter text, a link, credentials, or an auto-fit image. Leave the password blank for
              a standard QR, or set a key to lock with AES-256-GCM.
            </p>
          </div>
        ) : (
          <>
            {previewMode === 'qr' ? (
              <div className="qr-physical-card">
                <img
                  src={output.qrMeta.dataUrl}
                  alt={output.isEncrypted ? 'Encrypted LocQR code' : 'Standard unencrypted QR code'}
                  className="qr-image"
                />
                <div className="qr-card-footer">
                  {publicLabel.trim() && (
                    <div className="qr-public-label">{publicLabel.trim()}</div>
                  )}
                  <div className="qr-card-stamp">
                    {output.isEncrypted
                      ? 'LOCQR · AES-256-GCM ENCRYPTED'
                      : 'LOCQR · STANDARD QR (UNENCRYPTED)'}
                  </div>
                </div>
              </div>
            ) : (
              <div className="plain-sight-box">
                <div className="plain-sight-header">
                  <span>STANDARD CAMERA READOUT</span>
                  <span>{output.payload.length} chars</span>
                </div>
                <pre className="cipher-code">{output.payload}</pre>
                <p className="plain-sight-note">
                  {output.isEncrypted
                    ? 'Anyone scanning this QR with an ordinary phone camera sees only this authenticated ciphertext. Plaintext, images, and content type stay unreadable without your key.'
                    : 'No password was set — any standard phone camera or QR reader can read this payload directly. Enter a password above to lock it with AES-256-GCM.'}
                </p>
              </div>
            )}

            <div className="telemetry-bar" aria-label="QR payload metadata">
              <span className={`telemetry-badge${output.isEncrypted ? '' : ' is-plain'}`}>
                {output.isEncrypted ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                <span>
                  {output.isEncrypted ? 'Encrypted' : 'Unencrypted'} · QR v{output.qrMeta.version}{' '}
                  (EC {output.usedEcLevel}) · {output.qrMeta.scannability}
                </span>
              </span>
              {output.encResult ? (
                <span>
                  {output.encResult.ciphertextBytes}B sealed
                  {output.encResult.compressed ? ' · deflated' : ''} · salt #
                  {output.encResult.saltHexPreview}
                </span>
              ) : (
                <span>{output.payload.length} chars plaintext</span>
              )}
            </div>

            <div className="qr-action-grid">
              <button
                id="btn-download-png"
                type="button"
                className="btn-secondary"
                onClick={() => void handleDownloadPng()}
              >
                <Download size={15} />
                <span>Download PNG</span>
              </button>

              <button
                id="btn-download-svg"
                type="button"
                className="btn-secondary"
                onClick={handleDownloadSvg}
              >
                <Download size={15} />
                <span>Download SVG</span>
              </button>

              <button
                id="btn-copy-image"
                type="button"
                className="btn-secondary"
                onClick={() => void handleCopyQrImage()}
              >
                <Copy size={15} />
                <span>Copy Image</span>
              </button>

              <button
                id="btn-print-card"
                type="button"
                className="btn-secondary"
                onClick={() => window.print()}
              >
                <Printer size={15} />
                <span>Print Card</span>
              </button>
            </div>

            <div className="qr-verify-bar">
              <button
                id="btn-copy-cipher"
                type="button"
                className="inline-link-btn"
                onClick={() => void handleCopyRawPayload()}
              >
                <Copy size={13} />
                <span>{output.isEncrypted ? 'Copy Ciphertext' : 'Copy QR Payload'}</span>
              </button>

              <button
                id="btn-test-unlock"
                type="button"
                className="inline-link-btn"
                onClick={() => onTestUnlock(output.payload)}
              >
                <span>Test in Scanner</span>
                <ArrowRight size={13} />
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
