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
}

/**
 * Target raw image byte budgets so the final QR stays within safe limits:
 * - Scannable: keeps encrypted QR compact (~v20–24, easy for phone cameras)
 * - Detail: maximizes image clarity inside a single Version 40 EC-L QR
 */
export function getImageByteBudget(preset: ImageFitPreset, encrypted: boolean): number {
  if (preset === 'detail') {
    return encrypted ? 1750 : 1450
  }
  return encrypted ? 880 : 680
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

/**
 * Automatically resizes and compresses an uploaded image locally in the browser
 * so its Base64 / encrypted payload fits inside a single scannable QR code.
 */
export async function compressImageForQr(
  file: File,
  preset: ImageFitPreset,
  encrypted: boolean,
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

    // Try progressively smaller dimensions & qualities to find the sharpest fit <= maxBytes
    const maxDims =
      preset === 'detail'
        ? [168, 144, 124, 108, 92, 78, 64, 52, 40]
        : [112, 96, 82, 70, 58, 48, 38, 30]
    const qualities = [0.76, 0.62, 0.5, 0.38, 0.28, 0.2, 0.14]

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
      const ctx = canvas.getContext('2d')
      if (!ctx) continue

      // Clean white backdrop for JPEG or transparent images
      if (mimeType === 'image/jpeg') {
        ctx.fillStyle = '#FFFFFF'
        ctx.fillRect(0, 0, w, h)
      }
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)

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
