import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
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
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useMemo, useRef, useState } from 'react'
import { trackEvent } from '../lib/analytics'
import {
  type EncryptResult,
  type LocQRSecret,
  type SecretKind,
  encryptSecret,
  formatLocQRUrl,
} from '../lib/crypto'
import {
  type CompressedImageResult,
  type ImageFitPreset,
  compressImageForQr,
  formatBytes,
  saveImageBlob,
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

const EC_LEVELS: ErrorCorrectionLevel[] = ['L', 'M', 'Q', 'H']
const EC_FALLBACK_ORDER: ErrorCorrectionLevel[] = ['H', 'Q', 'M', 'L']

export function LockPanel({ onToast, onTestUnlock }: LockPanelProps) {
  const [kind, setKind] = useState<SecretKind>('text')

  // Text / URL / Credentials state
  const [secretText, setSecretText] = useState('')
  const [secretUrl, setSecretUrl] = useState('')
  const [credService, setCredService] = useState('')
  const [credUsername, setCredUsername] = useState('')
  const [credPassword, setCredPassword] = useState('')
  const [showCredPassword, setShowCredPassword] = useState(false)

  // Image state (defaults to 'detail' for maximum clarity in a single QR)
  const [sourceImageFile, setSourceImageFile] = useState<File | null>(null)
  const [imagePreset, setImagePreset] = useState<ImageFitPreset>('detail')
  const [imageGrayscale, setImageGrayscale] = useState(false)
  const [compressedImage, setCompressedImage] = useState<CompressedImageResult | null>(null)
  const [imageCaption, setImageCaption] = useState('')
  const [isCompressingImage, setIsCompressingImage] = useState(false)
  const [isDraggingImage, setIsDraggingImage] = useState(false)
  const imageFileInputRef = useRef<HTMLInputElement | null>(null)

  // Optional password & advanced card options
  const [passphrase, setPassphrase] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [showOptions, setShowOptions] = useState(false)
  const [ecLevel, setEcLevel] = useState<ErrorCorrectionLevel>('M')
  const [publicLabel, setPublicLabel] = useState('')

  // Result state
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
    grayscale: boolean,
  ) => {
    setError(null)
    setIsCompressingImage(true)
    try {
      const result = await compressImageForQr(file, preset, encrypted, grayscale)
      setSourceImageFile(file)
      setCompressedImage(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process image.')
    } finally {
      setIsCompressingImage(false)
    }
  }

  const handleSelectImageFile = (file: File) => {
    void runImageCompression(file, imagePreset, willEncrypt, imageGrayscale)
  }

  const handleImageDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDraggingImage(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleSelectImageFile(file)
  }

  const handleChangeImagePreset = (nextPreset: ImageFitPreset) => {
    setImagePreset(nextPreset)
    if (sourceImageFile) {
      void runImageCompression(sourceImageFile, nextPreset, willEncrypt, imageGrayscale)
    }
  }

  const handleToggleGrayscale = () => {
    const nextGray = !imageGrayscale
    setImageGrayscale(nextGray)
    if (sourceImageFile) {
      void runImageCompression(sourceImageFile, imagePreset, willEncrypt, nextGray)
    }
  }

  const buildSecretObject = (imageOverride?: CompressedImageResult | null): LocQRSecret => {
    if (kind === 'text') return { kind: 'text', text: secretText }
    if (kind === 'url') return { kind: 'url', url: secretUrl }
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
    throw lastError instanceof Error ? lastError : new Error('Payload exceeds QR capacity.')
  }

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsGenerating(true)

    try {
      let readyImage = compressedImage
      if (kind === 'image' && sourceImageFile && compressedImage) {
        if (!willEncrypt && compressedImage.dataUrl.length > 2900) {
          readyImage = await compressImageForQr(
            sourceImageFile,
            imagePreset,
            false,
            imageGrayscale,
          )
          setCompressedImage(readyImage)
        }
      }

      const secret = buildSecretObject(readyImage)
      if (willEncrypt) {
        const encResult = await encryptSecret(secret, passphrase)
        const qrPayload = formatLocQRUrl(encResult.payload, publicLabel)
        const { qrMeta, usedEcLevel } = await renderWithEcFallback(qrPayload, ecLevel)
        if (usedEcLevel !== ecLevel) setEcLevel(usedEcLevel)
        setOutput({
          payload: qrPayload,
          isEncrypted: true,
          encResult,
          qrMeta,
          usedEcLevel,
        })
        setPreviewMode('qr')
        trackEvent({ event: 'locqr_qr_created', content_type: kind, encrypted: true })
        onToast('Encrypted QR created')
      } else {
        const plainPayload = formatPlaintextPayload(secret)
        if (!plainPayload.trim()) {
          setError('Enter content before creating a QR code.')
          return
        }
        const { qrMeta, usedEcLevel } = await renderWithEcFallback(plainPayload, ecLevel)
        if (usedEcLevel !== ecLevel) setEcLevel(usedEcLevel)
        setOutput({
          payload: plainPayload,
          isEncrypted: false,
          encResult: null,
          qrMeta,
          usedEcLevel,
        })
        setPreviewMode('qr')
        trackEvent({ event: 'locqr_qr_created', content_type: kind, encrypted: false })
        onToast('Standard QR created')
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not encode QR.'
      if (msg.toLowerCase().includes('amount of data is too big')) {
        setError(
          kind === 'image'
            ? 'Image is slightly too large. Try the Scannable preset or a simpler image.'
            : 'Content is too long for a single QR code.',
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
    onToast('Strong password generated')
  }

  const handleCopyKey = async () => {
    if (!passphrase) return
    try {
      await navigator.clipboard.writeText(passphrase)
      onToast('Password copied')
    } catch {
      onToast('Copy failed')
    }
  }

  const handleCopyImageBase64 = async () => {
    if (!compressedImage) return
    try {
      await navigator.clipboard.writeText(compressedImage.dataUrl)
      onToast('Base64 image copied')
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
      const safeName = (publicLabel.trim() || 'locqr')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      const result = await saveImageBlob(
        blob,
        `${safeName || 'locqr'}.png`,
        publicLabel.trim() || 'LocQR Code',
      )
      if (result !== 'cancelled') {
        trackEvent({ event: 'locqr_qr_exported', format: 'png', encrypted: output.isEncrypted })
        onToast(result === 'shared' ? 'PNG saved / shared' : 'PNG saved')
      }
    } catch {
      onToast('Could not save PNG')
    }
  }

  const handleDownloadSvg = () => {
    if (!output) return
    const blob = new Blob([output.qrMeta.svgString], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const safeName = (publicLabel.trim() || 'locqr')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    a.href = url
    a.download = `${safeName || 'locqr'}.svg`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 15_000)
    trackEvent({ event: 'locqr_qr_exported', format: 'svg', encrypted: output.isEncrypted })
    onToast('SVG saved')
  }

  const handleCopyQrImage = async () => {
    if (!output) return
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        onToast('Use PNG download in this browser')
        return
      }
      const blob = await buildPrintableCardBlob(
        output.payload,
        output.usedEcLevel,
        publicLabel,
        output.isEncrypted,
      )
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      trackEvent({
        event: 'locqr_qr_exported',
        format: 'copy_image',
        encrypted: output.isEncrypted,
      })
      onToast('QR image copied')
    } catch {
      onToast('Could not copy image')
    }
  }

  const handleCopyRawPayload = async () => {
    if (!output) return
    try {
      await navigator.clipboard.writeText(output.payload)
      trackEvent({
        event: 'locqr_qr_exported',
        format: 'copy_raw',
        encrypted: output.isEncrypted,
      })
      onToast(output.isEncrypted ? 'Ciphertext copied' : 'QR text copied')
    } catch {
      onToast('Copy failed')
    }
  }

  const handleStartNew = () => {
    setOutput(null)
    setSecretText('')
    setSecretUrl('')
    setCredService('')
    setCredUsername('')
    setCredPassword('')
    setSourceImageFile(null)
    setCompressedImage(null)
    setImageCaption('')
    setPassphrase('')
    setPublicLabel('')
    setError(null)
  }

  // Focused Result View (replaces compose form cleanly — zero empty dead boxes)
  if (output) {
    return (
      <section className="md-card md-result-card" aria-label="Generated QR Code">
        <div className="md-card-top">
          <button
            id="btn-edit-qr"
            type="button"
            className="md-text-btn"
            onClick={() => setOutput(null)}
          >
            <ArrowLeft size={16} />
            <span>Edit</span>
          </button>

          <span className={`md-status-chip${output.isEncrypted ? ' is-locked' : ' is-plain'}`}>
            {output.isEncrypted ? <ShieldCheck size={14} /> : <QrCode size={14} />}
            <span>{output.isEncrypted ? 'AES-256-GCM' : 'Standard QR'}</span>
          </span>

          <button
            id="btn-new-qr"
            type="button"
            className="md-text-btn"
            onClick={handleStartNew}
          >
            New
          </button>
        </div>

        {previewMode === 'qr' ? (
          <div className="md-qr-frame">
            <img
              src={output.qrMeta.dataUrl}
              alt={output.isEncrypted ? 'Encrypted LocQR code' : 'Standard QR code'}
              className="md-qr-img"
            />
            {publicLabel.trim() && (
              <div className="md-qr-label">{publicLabel.trim()}</div>
            )}
            <div className="md-qr-stamp">
              {output.isEncrypted ? 'LOCQR · ENCRYPTED' : 'LOCQR · STANDARD QR'}
            </div>
          </div>
        ) : (
          <div className="md-raw-box">
            <div className="md-raw-head">
              <span>What standard cameras see</span>
              <span>{output.payload.length} chars</span>
            </div>
            <pre className="md-mono-block">{output.payload}</pre>
          </div>
        )}

        <div className="md-action-bar">
          <button
            id="btn-download-png"
            type="button"
            className="md-tonal-btn"
            onClick={() => void handleDownloadPng()}
          >
            <Download size={16} />
            <span>PNG</span>
          </button>
          <button
            id="btn-download-svg"
            type="button"
            className="md-tonal-btn"
            onClick={handleDownloadSvg}
          >
            <Download size={16} />
            <span>SVG</span>
          </button>
          <button
            id="btn-copy-image"
            type="button"
            className="md-tonal-btn"
            onClick={() => void handleCopyQrImage()}
          >
            <Copy size={16} />
            <span>Copy</span>
          </button>
          <button
            id="btn-print-card"
            type="button"
            className="md-tonal-btn"
            onClick={() => {
              trackEvent({
                event: 'locqr_qr_exported',
                format: 'print',
                encrypted: output.isEncrypted,
              })
              window.print()
            }}
          >
            <Printer size={16} />
            <span>Print</span>
          </button>
        </div>

        <div className="md-result-footer">
          <button
            id="btn-view-plain-sight"
            type="button"
            className="md-text-btn"
            onClick={() =>
              setPreviewMode((m) => (m === 'qr' ? 'plain-sight' : 'qr'))
            }
          >
            <Eye size={15} />
            <span>{previewMode === 'qr' ? 'Inspect raw' : 'Show QR'}</span>
          </button>

          <button
            id="btn-copy-cipher"
            type="button"
            className="md-text-btn"
            onClick={() => void handleCopyRawPayload()}
          >
            <Copy size={15} />
            <span>{output.isEncrypted ? 'Copy cipher' : 'Copy text'}</span>
          </button>

          <button
            id="btn-test-unlock"
            type="button"
            className="md-text-btn md-text-btn-primary"
            onClick={() => onTestUnlock(output.payload)}
          >
            <span>Test scan</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
    )
  }

  // Focused Compose View
  return (
    <form className="md-card lock-form-card" onSubmit={handleGenerate} noValidate>
      {/* Material 3 Filter Chips */}
      <div className="md-chip-row" role="tablist" aria-label="Content type">
        <button
          id="tab-kind-text"
          type="button"
          role="tab"
          aria-selected={kind === 'text'}
          className={`md-chip${kind === 'text' ? ' is-selected' : ''}`}
          onClick={() => setKind('text')}
        >
          {kind === 'text' ? <Check size={14} /> : <FileText size={14} />}
          <span>Text</span>
        </button>

        <button
          id="tab-kind-url"
          type="button"
          role="tab"
          aria-selected={kind === 'url'}
          className={`md-chip${kind === 'url' ? ' is-selected' : ''}`}
          onClick={() => setKind('url')}
        >
          {kind === 'url' ? <Check size={14} /> : <Link2 size={14} />}
          <span>Link</span>
        </button>

        <button
          id="tab-kind-creds"
          type="button"
          role="tab"
          aria-selected={kind === 'credentials'}
          className={`md-chip${kind === 'credentials' ? ' is-selected' : ''}`}
          onClick={() => setKind('credentials')}
        >
          {kind === 'credentials' ? <Check size={14} /> : <KeyRound size={14} />}
          <span>Login</span>
        </button>

        <button
          id="tab-kind-image"
          type="button"
          role="tab"
          aria-selected={kind === 'image'}
          className={`md-chip${kind === 'image' ? ' is-selected' : ''}`}
          onClick={() => setKind('image')}
        >
          {kind === 'image' ? <Check size={14} /> : <ImageIcon size={14} />}
          <span>Image</span>
        </button>
      </div>

      <div className="md-stack">
        {kind === 'text' && (
          <div className="md-field">
            <label htmlFor="input-secret-text" className="md-label">
              Message or note
            </label>
            <textarea
              id="input-secret-text"
              className="md-textarea"
              placeholder="Write a secret note, Wi-Fi password, or any text…"
              value={secretText}
              onChange={(e) => setSecretText(e.target.value)}
              rows={3}
            />
          </div>
        )}

        {kind === 'url' && (
          <div className="md-field">
            <label htmlFor="input-secret-url" className="md-label">
              Website link
            </label>
            <input
              id="input-secret-url"
              type="url"
              className="md-input mono"
              placeholder="https://example.com"
              value={secretUrl}
              onChange={(e) => setSecretUrl(e.target.value)}
              autoComplete="off"
            />
          </div>
        )}

        {kind === 'credentials' && (
          <div className="md-stack-sm">
            <div className="md-field">
              <label htmlFor="input-cred-service" className="md-label">
                Service or Wi-Fi name
              </label>
              <input
                id="input-cred-service"
                type="text"
                className="md-input"
                placeholder="Home Wi-Fi, Server Admin…"
                value={credService}
                onChange={(e) => setCredService(e.target.value)}
                autoComplete="off"
              />
            </div>

            <div className="md-two-col">
              <div className="md-field">
                <label htmlFor="input-cred-username" className="md-label">
                  Username
                </label>
                <input
                  id="input-cred-username"
                  type="text"
                  className="md-input mono"
                  placeholder="admin"
                  value={credUsername}
                  onChange={(e) => setCredUsername(e.target.value)}
                  autoComplete="off"
                />
              </div>

              <div className="md-field">
                <label htmlFor="input-cred-password" className="md-label">
                  Password
                </label>
                <div className="md-input-wrap">
                  <input
                    id="input-cred-password"
                    type={showCredPassword ? 'text' : 'password'}
                    className="md-input mono has-one-icon"
                    placeholder="••••••••"
                    value={credPassword}
                    onChange={(e) => setCredPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                  <div className="md-input-end">
                    <button
                      type="button"
                      className="md-icon-btn md-icon-btn-sm"
                      onClick={() => setShowCredPassword((v) => !v)}
                      aria-label={showCredPassword ? 'Hide password' : 'Show password'}
                    >
                      {showCredPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {kind === 'image' && (
          <div className="md-stack-sm">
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
                className={`md-dropzone${isDraggingImage ? ' is-dragging' : ''}`}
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
                <ImageUp size={24} strokeWidth={1.8} />
                <span className="md-dropzone-title">
                  {isCompressingImage ? 'Compressing image…' : 'Choose an image'}
                </span>
                <span className="md-dropzone-sub">
                  Auto-resized locally to fit a single QR code
                </span>
              </div>
            ) : (
              <div className="md-img-preview">
                <img
                  src={compressedImage.dataUrl}
                  alt="Compressed image preview"
                  className="md-img-thumb"
                />
                <div className="md-img-meta">
                  <div className="md-img-dims">
                    {compressedImage.width}×{compressedImage.height} ·{' '}
                    {formatBytes(compressedImage.compressedBytes)}
                  </div>
                  <div className="md-img-actions">
                    <button
                      id="btn-preset-detail"
                      type="button"
                      className={`md-mini-chip${imagePreset === 'detail' ? ' is-selected' : ''}`}
                      onClick={() => handleChangeImagePreset('detail')}
                      disabled={isCompressingImage}
                    >
                      Max
                    </button>
                    <button
                      id="btn-preset-scannable"
                      type="button"
                      className={`md-mini-chip${imagePreset === 'scannable' ? ' is-selected' : ''}`}
                      onClick={() => handleChangeImagePreset('scannable')}
                      disabled={isCompressingImage}
                    >
                      Compact
                    </button>
                    <button
                      id="btn-toggle-grayscale"
                      type="button"
                      aria-pressed={imageGrayscale}
                      className={`md-mini-chip${imageGrayscale ? ' is-selected' : ''}`}
                      onClick={handleToggleGrayscale}
                      disabled={isCompressingImage}
                      title="Grayscale increases image resolution for documents & sketches"
                    >
                      Grayscale
                    </button>
                    <button
                      id="btn-replace-image"
                      type="button"
                      className="md-mini-chip"
                      onClick={() => imageFileInputRef.current?.click()}
                    >
                      <RefreshCw size={12} />
                      <span>Change</span>
                    </button>
                    <button
                      id="btn-copy-image-base64"
                      type="button"
                      className="md-mini-chip"
                      onClick={() => void handleCopyImageBase64()}
                    >
                      Base64
                    </button>
                  </div>
                </div>
              </div>
            )}

            {willEncrypt && compressedImage && (
              <div className="md-field">
                <label htmlFor="input-image-caption" className="md-label">
                  Caption (optional)
                </label>
                <input
                  id="input-image-caption"
                  type="text"
                  className="md-input"
                  placeholder="Encrypted caption"
                  value={imageCaption}
                  onChange={(e) => setImageCaption(e.target.value)}
                  maxLength={80}
                />
              </div>
            )}
          </div>
        )}

        {/* Optional Password Field */}
        <div className="md-field">
          <div className="md-label-row">
            <label htmlFor="input-encrypt-key" className="md-label">
              Password <span className="md-optional">(optional)</span>
            </label>
            <button
              id="btn-generate-key"
              type="button"
              className="md-inline-btn"
              onClick={handleGeneratePassphrase}
            >
              <Dices size={14} />
              <span>Generate</span>
            </button>
          </div>

          <div className="md-input-wrap">
            <input
              id="input-encrypt-key"
              type={showKey ? 'text' : 'password'}
              className={`md-input mono${passphrase ? ' has-two-icons' : ' has-one-icon'}`}
              placeholder="Optional passphrase"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              autoComplete="new-password"
            />
            <div className="md-input-end">
              {passphrase && (
                <button
                  id="btn-copy-key"
                  type="button"
                  className="md-icon-btn md-icon-btn-sm"
                  onClick={handleCopyKey}
                  aria-label="Copy password"
                  title="Copy password"
                >
                  <Copy size={15} />
                </button>
              )}
              <button
                id="btn-toggle-key-visibility"
                type="button"
                className="md-icon-btn md-icon-btn-sm"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Hide password' : 'Show password'}
              >
                {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {willEncrypt ? (
            <div className="md-strength-row" aria-live="polite">
              <div className="md-strength-track" aria-hidden="true">
                <div
                  className={`md-strength-fill lvl-${keyStrength.score}`}
                  style={{ width: `${keyStrength.score * 25}%` }}
                />
              </div>
              <span className={`md-strength-tag lvl-${keyStrength.score}`}>
                {keyStrength.label}
              </span>
            </div>
          ) : (
            <span className="md-helper">
              Add a password to encrypt locally with AES-256-GCM.
            </span>
          )}
        </div>

        {/* Optional Public Label / Password Hint */}
        <div className="md-field">
          <label htmlFor="input-public-label" className="md-label">
            Label or hint <span className="md-optional">(optional)</span>
          </label>
          <input
            id="input-public-label"
            type="text"
            className="md-input"
            placeholder="e.g., Home Wi-Fi, Safe backup, or password hint"
            value={publicLabel}
            onChange={(e) => setPublicLabel(e.target.value)}
            maxLength={64}
          />
          <span className="md-helper">
            Shown on the QR card &amp; unlock prompt — don&apos;t put secrets here.
          </span>
        </div>

        {/* Minimal Collapsible Error Correction */}
        <div>
          <button
            id="btn-toggle-qr-options"
            type="button"
            className="md-text-btn"
            onClick={() => setShowOptions((v) => !v)}
            aria-expanded={showOptions}
          >
            <SlidersHorizontal size={14} />
            <span>{showOptions ? 'Hide error correction' : `Error correction (${ecLevel})`}</span>
          </button>

          {showOptions && (
            <div className="md-options-tray">
              <div className="md-field">
                <span className="md-label">Error correction level</span>
                <div className="md-ec-row" role="radiogroup" aria-label="QR error correction">
                  {EC_LEVELS.map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      role="radio"
                      aria-checked={ecLevel === lvl}
                      className={`md-mini-chip${ecLevel === lvl ? ' is-selected' : ''}`}
                      onClick={() => setEcLevel(lvl)}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="md-error-box" role="alert">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        <button
          id="btn-encrypt-generate"
          type="submit"
          className="md-filled-btn"
          disabled={!hasContent || isGenerating}
        >
          {willEncrypt ? <Lock size={17} /> : <QrCode size={17} />}
          <span>
            {isGenerating
              ? willEncrypt
                ? 'Encrypting…'
                : 'Creating…'
              : willEncrypt
                ? 'Encrypt & Create QR'
                : 'Create QR Code'}
          </span>
        </button>
      </div>
    </form>
  )
}
