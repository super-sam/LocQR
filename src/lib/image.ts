import { type ImageMimeType, bytesToBase64 } from './crypto'

export type ImageFitPreset = 'scannable' | 'detail'

export interface CompressedImageResult {
  mimeType: ImageMimeType
  base64: string
  dataUrl: string
  width: number
  height: number
  originalBytes: number
  compressedBytes: number
  preset: ImageFitPreset
  grayscale: boolean
}

/**
 * Target raw image byte budgets so the final QR stays within safe limits:
 * - Compact (scannable): keeps QR matrix comfortable for quick phone camera focus
 * - Detail (max): pushes right up to ISO QR Version 40 (EC-L, 2,953B) capacity
 */
export function getImageByteBudget(preset: ImageFitPreset, encrypted: boolean): number {
  if (preset === 'detail') {
    return encrypted ? 2050 : 2100
  }
  return encrypted ? 960 : 960
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: ImageMimeType,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

async function detectPreferredMime(): Promise<ImageMimeType> {
  const probe = document.createElement('canvas')
  probe.width = 2
  probe.height = 2
  const blob = await canvasToBlob(probe, 'image/webp', 0.7)
  if (blob && blob.type === 'image/webp') {
    return 'image/webp'
  }
  return 'image/jpeg'
}

function applyGrayscaleToCanvas(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const imageData = ctx.getImageData(0, 0, w, h)
  const d = imageData.data
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2])
    d[i] = lum
    d[i + 1] = lum
    d[i + 2] = lum
  }
  ctx.putImageData(imageData, 0, 0)
}

/**
 * Automatically resizes and compresses an uploaded image locally in the browser
 * so its Base64 / encrypted payload fits inside a single QR code.
 */
export async function compressImageForQr(
  file: File,
  preset: ImageFitPreset,
  encrypted: boolean,
  grayscale = false,
): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, WebP, GIF).')
  }

  const maxBytes = getImageByteBudget(preset, encrypted)
  const objectUrl = URL.createObjectURL(file)

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not decode the selected image file.'))
      el.src = objectUrl
    })

    const srcW = img.naturalWidth
    const srcH = img.naturalHeight
    if (!srcW || !srcH) {
      throw new Error('Image dimensions could not be read.')
    }

    const mimeType = await detectPreferredMime()

    // Progressive dimension & quality search to maximize visual clarity within maxBytes
    const maxDims =
      preset === 'detail'
        ? [280, 256, 232, 208, 184, 160, 140, 120, 100, 84, 68, 52]
        : [144, 124, 108, 92, 78, 64, 52, 40]
    const qualities = [0.8, 0.68, 0.56, 0.44, 0.34, 0.25, 0.18, 0.12]

    let bestBlob: Blob | null = null
    let bestW = 0
    let bestH = 0
    let smallestBlob: Blob | null = null
    let smallestW = 0
    let smallestH = 0

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
      const w = Math.max(16, Math.round(srcW * scale))
      const h = Math.max(16, Math.round(srcH * scale))

      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d', { willReadFrequently: grayscale })
      if (!ctx) continue

      if (mimeType === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, w, h)
      }
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)

      if (grayscale) {
        applyGrayscaleToCanvas(ctx, w, h)
      }

      for (const q of qualities) {
        const blob = await canvasToBlob(canvas, mimeType, q)
        if (!blob) continue

        if (!smallestBlob || blob.size < smallestBlob.size) {
          smallestBlob = blob
          smallestW = w
          smallestH = h
        }

        if (blob.size <= maxBytes) {
          bestBlob = blob
          bestW = w
          bestH = h
          break
        }
      }

      if (bestBlob) break
    }

    const chosenBlob = bestBlob ?? smallestBlob
    const chosenW = bestBlob ? bestW : smallestW
    const chosenH = bestBlob ? bestH : smallestH

    if (!chosenBlob) {
      throw new Error('Could not compress this image for QR encoding.')
    }

    const buffer = await chosenBlob.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    const finalMime: ImageMimeType =
      chosenBlob.type === 'image/webp' ||
      chosenBlob.type === 'image/jpeg' ||
      chosenBlob.type === 'image/png'
        ? chosenBlob.type
        : mimeType

    const base64 = bytesToBase64(bytes)
    const dataUrl = `data:${finalMime};base64,${base64}`

    return {
      mimeType: finalMime,
      base64,
      dataUrl,
      width: chosenW,
      height: chosenH,
      originalBytes: file.size,
      compressedBytes: bytes.length,
      preset,
      grayscale,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function getExtensionForMime(mime: string): string {
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/gif') return 'gif'
  return 'jpg'
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isTouchMac =
    navigator.platform === 'MacIntel' &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1
  return /iPad|iPhone|iPod/.test(ua) || isTouchMac
}

/**
 * Synchronously converts a base64 data URL into a real Blob.
 * Avoids iOS Safari failing on <a href="data:..." download> links.
 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/)
  if (!match) {
    throw new Error('Invalid base64 image data URL.')
  }
  const mimeType = match[1]
  const binary = atob(match[2])
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mimeType })
}

/**
 * Converts a loaded <img> (e.g. WebP) into a PNG Blob so iOS Photos
 * always shows "Save Image" reliably in the native Share Sheet.
 */
export function imageElementToPngBlob(img: HTMLImageElement): Promise<Blob | null> {
  const w = img.naturalWidth
  const h = img.naturalHeight
  if (!w || !h) return Promise.resolve(null)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.resolve(null)
  ctx.drawImage(img, 0, 0, w, h)
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png')
  })
}

/**
 * Saves an image Blob reliably across iOS Safari / iOS PWA, Android, and Desktop:
 * - On iOS, uses Web Share API Level 2 (files) to open the native Share Sheet
 *   ("Save Image" to Photos or "Save to Files") because iOS ignores data: downloads.
 * - Elsewhere, uses a Blob Object URL attached to the DOM with delayed revocation.
 */
export async function saveImageBlob(
  blob: Blob,
  filename: string,
  title = 'LocQR Image',
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type || 'image/png' })

  if (
    isIosDevice() &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file], title })
      return 'shared'
    } catch (err) {
      if ((err as DOMException | undefined)?.name === 'AbortError') {
        return 'cancelled'
      }
      // Fall through to Blob URL download if share fails for any other reason
    }
  }

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  // Delay revocation so Safari / mobile browsers finish reading the Blob
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000)
  return 'downloaded'
}
