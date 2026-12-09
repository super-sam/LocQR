import jsQR from 'jsqr'
import QRCode from 'qrcode'
import type { LocQRSecret } from './crypto'

export type ErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H'

export interface QrRenderMeta {
  version: number
  moduleCount: number
  scannability: 'Crisp' | 'Balanced' | 'Dense'
  svgString: string
  dataUrl: string
}

/**
 * Formats a LocQRSecret into standard unencrypted QR plaintext when the user
 * intentionally creates a QR code without a password.
 */
export function formatPlaintextPayload(secret: LocQRSecret): string {
  if (secret.kind === 'text') {
    return secret.text
  }
  if (secret.kind === 'url') {
    const trimmed = secret.url.trim()
    return /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) ? trimmed : `https://${trimmed}`
  }
  if (secret.kind === 'image') {
    return `data:${secret.image.mimeType};base64,${secret.image.base64}`
  }
  const { service, username, password, notes } = secret.credentials
  const lines: string[] = []
  if (service.trim()) lines.push(`Service: ${service.trim()}`)
  if (username.trim()) lines.push(`Username: ${username.trim()}`)
  if (password) lines.push(`Password: ${password}`)
  if (notes?.trim()) lines.push(`Notes: ${notes.trim()}`)
  return lines.join('\n')
}

export async function renderQrCode(
  payload: string,
  ecLevel: ErrorCorrectionLevel,
): Promise<QrRenderMeta> {
  const qr = QRCode.create(payload, { errorCorrectionLevel: ecLevel })
  const version = qr.version
  const moduleCount = qr.modules.size

  const svgString = await QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel: ecLevel,
    margin: 2,
    color: {
      dark: '#111315',
      light: '#FFFFFF',
    },
  })

  const dataUrl = await QRCode.toDataURL(payload, {
    errorCorrectionLevel: ecLevel,
    margin: 2,
    width: 640,
    color: {
      dark: '#111315',
      light: '#FFFFFF',
    },
  })

  let scannability: 'Crisp' | 'Balanced' | 'Dense' = 'Crisp'
  if (version >= 15) {
    scannability = 'Dense'
  } else if (version >= 9) {
    scannability = 'Balanced'
  }

  return {
    version,
    moduleCount,
    scannability,
    svgString,
    dataUrl,
  }
}

/**
 * Generates a crisp high-DPI printable PNG Vault Card Blob with optional public label.
 */
export async function buildPrintableCardBlob(
  payload: string,
  ecLevel: ErrorCorrectionLevel,
  publicLabel?: string,
  isEncrypted = true,
): Promise<Blob> {
  const label = publicLabel?.trim() ?? ''
  const width = 960
  const padding = 72
  const qrSize = width - padding * 2
  const footerHeight = label ? 156 : 104
  const height = padding + qrSize + footerHeight

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D context unavailable')

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, width, height)

  // Subtle architectural border
  ctx.strokeStyle = '#E4E2DC'
  ctx.lineWidth = 4
  ctx.strokeRect(18, 18, width - 36, height - 36)

  // Render QR onto offscreen canvas for pixel-sharp scaling
  const qrCanvas = document.createElement('canvas')
  await QRCode.toCanvas(qrCanvas, payload, {
    errorCorrectionLevel: ecLevel,
    margin: 1,
    width: qrSize,
    color: {
      dark: '#111315',
      light: '#FFFFFF',
    },
  })

  ctx.imageSmoothingEnabled = false
  ctx.drawImage(qrCanvas, padding, padding, qrSize, qrSize)

  // Divider line
  const dividerY = padding + qrSize + 28
  ctx.strokeStyle = '#ECEAE4'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(padding, dividerY)
  ctx.lineTo(width - padding, dividerY)
  ctx.stroke()

  ctx.textAlign = 'center'

  const stampText = isEncrypted
    ? 'LOCQR · AES-256-GCM ENCRYPTED'
    : 'LOCQR · STANDARD QR (UNENCRYPTED)'

  if (label) {
    ctx.fillStyle = '#111315'
    ctx.font = '700 34px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif'
    const truncated = label.length > 38 ? `${label.slice(0, 37)}…` : label
    ctx.fillText(truncated, width / 2, dividerY + 54)

    ctx.fillStyle = '#6B7280'
    ctx.font = '500 20px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(stampText, width / 2, dividerY + 94)
  } else {
    ctx.fillStyle = '#111315'
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif'
    ctx.fillText('LocQR', width / 2, dividerY + 46)

    ctx.fillStyle = '#6B7280'
    ctx.font = '500 18px "JetBrains Mono", ui-monospace, monospace'
    ctx.fillText(stampText, width / 2, dividerY + 76)
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Failed to export PNG card'))
    }, 'image/png')
  })
}

/**
 * Decodes a QR code from an uploaded image file (PNG, JPG, WebP, etc.).
 * Automatically scales oversized photos and retries with multiple scales for reliability.
 */
export async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const bitmapUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not read image file'))
      el.src = bitmapUrl
    })

    const maxDims = [1600, 1000, 640]
    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.max(1, Math.round(img.naturalWidth * scale))
      const h = Math.max(1, Math.round(img.naturalHeight * scale))

      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) continue

      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)

      const imageData = ctx.getImageData(0, 0, w, h)
      const decoded = jsQR(imageData.data, w, h, {
        inversionAttempts: 'attemptBoth',
      })
      if (decoded?.data) {
        return decoded.data
      }
    }

    return null
  } finally {
    URL.revokeObjectURL(bitmapUrl)
  }
}
