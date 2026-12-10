/**
 * LocQR Zero-Knowledge Cryptographic Engine
 *
 * Uses the native Web Crypto API (AES-256-GCM + PBKDF2-SHA256).
 * All encryption, key derivation, and decryption happen strictly on-device.
 *
 * Wire format (version 1):
 *   LOCQR1:<base64url(salt[16] || iv[12] || ciphertext_with_16B_gcm_tag)>
 *
 * Plaintext envelope inside AES-256-GCM:
 *   [1 byte flags][payload bytes]
 *   - bit 0 (0x01): payload is deflate-raw compressed
 *   - bit 1 (0x02): payload is structured JSON envelope (URL / Credentials)
 *   - bit 2 (0x04): payload is binary image envelope:
 *                   [1B mimeCode][1B captionByteLen][caption UTF-8][raw image bytes]
 */

export const LOCQR_PREFIX = 'LOCQR1:'
export const LOCQR_APP_URL = 'https://super-sam.github.io/LocQR/'
export const PBKDF2_ITERATIONS = 250_000
const SALT_BYTES = 16
const IV_BYTES = 12
const MIN_BINARY_LENGTH = SALT_BYTES + IV_BYTES + 17 // salt + iv + >=1B payload + 16B GCM tag

const FLAG_COMPRESSED = 0x01
const FLAG_STRUCTURED = 0x02
const FLAG_IMAGE = 0x04

export type SecretKind = 'text' | 'url' | 'credentials' | 'image'

export type ImageMimeType = 'image/webp' | 'image/jpeg' | 'image/png'

const MIME_TO_CODE: Record<ImageMimeType, number> = {
  'image/webp': 0,
  'image/jpeg': 1,
  'image/png': 2,
}

const CODE_TO_MIME: Record<number, ImageMimeType> = {
  0: 'image/webp',
  1: 'image/jpeg',
  2: 'image/png',
}

export interface CredentialsData {
  service: string
  username: string
  password: string
  notes?: string
}

export interface ImageSecretData {
  mimeType: ImageMimeType
  /** Standard base64 string (without the data:... prefix) */
  base64: string
  caption?: string
}

export type LocQRSecret =
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string; title?: string }
  | { kind: 'credentials'; credentials: CredentialsData }
  | { kind: 'image'; image: ImageSecretData }

export interface EncryptResult {
  payload: string
  ciphertextBytes: number
  plaintextBytes: number
  compressed: boolean
  iterations: number
  saltHexPreview: string
}

export interface PayloadInspection {
  valid: boolean
  version: number | null
  totalChars: number
  binaryBytes: number
}

export class LocQRCryptoError extends Error {
  readonly code:
    | 'UNSUPPORTED'
    | 'EMPTY_KEY'
    | 'EMPTY_CONTENT'
    | 'INVALID_FORMAT'
    | 'DECRYPT_FAILED'

  constructor(
    code:
      | 'UNSUPPORTED'
      | 'EMPTY_KEY'
      | 'EMPTY_CONTENT'
      | 'INVALID_FORMAT'
      | 'DECRYPT_FAILED',
    message: string,
  ) {
    super(message)
    this.name = 'LocQRCryptoError'
    this.code = code
  }
}

export function isWebCryptoAvailable(): boolean {
  return (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  )
}

function assertWebCrypto(): SubtleCrypto {
  if (!isWebCryptoAvailable()) {
    throw new LocQRCryptoError(
      'UNSUPPORTED',
      'Web Crypto API is unavailable. LocQR requires a secure context (HTTPS or localhost).',
    )
  }
  return globalThis.crypto.subtle
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array {
  let binary: string
  try {
    binary = atob(base64)
  } catch {
    throw new LocQRCryptoError('INVALID_FORMAT', 'Malformed base64 data.')
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function toBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLength)
  return base64ToBytes(padded)
}

async function tryDeflateRaw(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined' || data.length < 48) {
    return null
  }
  try {
    const stream = new CompressionStream('deflate-raw')
    const writer = stream.writable.getWriter()
    const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close())
    const compressedBuffer = await new Response(stream.readable).arrayBuffer()
    await writePromise
    const compressed = new Uint8Array(compressedBuffer)
    // Only keep compressed representation if it genuinely shrinks the QR payload
    return compressed.length + 2 < data.length ? compressed : null
  } catch {
    return null
  }
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new LocQRCryptoError(
      'UNSUPPORTED',
      'This browser cannot decompress deflate-raw payloads.',
    )
  }
  const stream = new DecompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const writePromise = writer.write(new Uint8Array(data)).then(() => writer.close())
  const buffer = await new Response(stream.readable).arrayBuffer()
  await writePromise
  return new Uint8Array(buffer)
}

async function deriveAesKey(
  subtle: SubtleCrypto,
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

/**
 * Wraps a LOCQR1 ciphertext (plus optional non-secret label/hint) in an HTTPS
 * URL fragment (#LOCQR1:<cipher>[.<base64urlLabel>]) so native phone cameras
 * open LocQR directly instead of throwing "App not found".
 * URL fragments are never sent to any server by HTTP browsers.
 */
export function formatLocQRUrl(rawLocqrPayload: string, publicLabel?: string): string {
  const canonical = extractLocQRPayload(rawLocqrPayload) ?? rawLocqrPayload.trim()
  const trimmedLabel = publicLabel?.trim().slice(0, 64) ?? ''
  if (trimmedLabel) {
    const labelEncoded = toBase64Url(new TextEncoder().encode(trimmedLabel))
    return `${LOCQR_APP_URL}#${canonical}.${labelEncoded}`
  }
  return `${LOCQR_APP_URL}#${canonical}`
}

/**
 * Extracts the full LocQR token ("LOCQR1:<cipher>" or "LOCQR1:<cipher>.<label>")
 * from a URL fragment, hash string, or raw payload.
 */
export function extractLocQRToken(raw: string): string | null {
  const trimmed = raw.trim()
  let candidate = trimmed

  if (trimmed.startsWith(`#${LOCQR_PREFIX}`)) {
    candidate = trimmed.slice(1)
  } else if (!trimmed.startsWith(LOCQR_PREFIX)) {
    const hashMarker = `#${LOCQR_PREFIX}`
    const idx = trimmed.indexOf(hashMarker)
    if (idx === -1) return null
    candidate = trimmed.slice(idx + 1)
  }

  const rest = candidate.slice(LOCQR_PREFIX.length)
  const parts = rest.split('.')
  if (parts.length > 2) return null

  const [cipherPart, labelPart] = parts
  if (cipherPart.length < 40 || !/^[A-Za-z0-9_-]+$/.test(cipherPart)) {
    return null
  }
  if (labelPart !== undefined && (labelPart.length === 0 || !/^[A-Za-z0-9_-]+$/.test(labelPart))) {
    return null
  }
  return candidate
}

/**
 * Extracts the canonical "LOCQR1:<base64urlCipher>" string (without optional label suffix).
 */
export function extractLocQRPayload(raw: string): string | null {
  const token = extractLocQRToken(raw)
  if (!token) return null
  const dotIdx = token.indexOf('.')
  return dotIdx === -1 ? token : token.slice(0, dotIdx)
}

/**
 * Extracts the optional public label / password hint encoded alongside an encrypted LocQR.
 */
export function extractLocQRLabel(raw: string): string | null {
  const token = extractLocQRToken(raw)
  if (!token) return null
  const dotIdx = token.indexOf('.')
  if (dotIdx === -1) return null
  try {
    const labelBytes = fromBase64Url(token.slice(dotIdx + 1))
    const decoded = new TextDecoder().decode(labelBytes).trim()
    return decoded || null
  } catch {
    return null
  }
}

export function isLocQRPayload(raw: string): boolean {
  return extractLocQRPayload(raw) !== null
}

export function inspectLocQRPayload(raw: string): PayloadInspection {
  const canonical = extractLocQRPayload(raw)
  if (!canonical) {
    return { valid: false, version: null, totalChars: raw.trim().length, binaryBytes: 0 }
  }
  const body = canonical.slice(LOCQR_PREFIX.length)
  try {
    const bytes = fromBase64Url(body)
    return {
      valid: bytes.length >= MIN_BINARY_LENGTH,
      version: 1,
      totalChars: raw.trim().length,
      binaryBytes: bytes.length,
    }
  } catch {
    return { valid: false, version: 1, totalChars: raw.trim().length, binaryBytes: 0 }
  }
}

export async function encryptSecret(
  secret: LocQRSecret,
  passphrase: string,
): Promise<EncryptResult> {
  const subtle = assertWebCrypto()

  if (!passphrase) {
    throw new LocQRCryptoError('EMPTY_KEY', 'Enter an encryption key or passphrase.')
  }

  let flags = 0
  let rawBytes: Uint8Array
  let shouldAttemptCompression = true
  const encoder = new TextEncoder()

  if (secret.kind === 'text') {
    if (!secret.text.trim()) {
      throw new LocQRCryptoError('EMPTY_CONTENT', 'Enter the secret text you want to lock.')
    }
    rawBytes = encoder.encode(secret.text)
  } else if (secret.kind === 'url') {
    if (!secret.url.trim()) {
      throw new LocQRCryptoError('EMPTY_CONTENT', 'Enter a URL to encrypt.')
    }
    flags |= FLAG_STRUCTURED
    const compact: { k: 'u'; u: string; t?: string } = { k: 'u', u: secret.url.trim() }
    if (secret.title?.trim()) compact.t = secret.title.trim()
    rawBytes = encoder.encode(JSON.stringify(compact))
  } else if (secret.kind === 'credentials') {
    const { service, username, password, notes } = secret.credentials
    if (!service.trim() && !username.trim() && !password.trim()) {
      throw new LocQRCryptoError('EMPTY_CONTENT', 'Enter at least one credential field.')
    }
    flags |= FLAG_STRUCTURED
    const compact: { k: 'c'; s: string; u: string; p: string; n?: string } = {
      k: 'c',
      s: service.trim(),
      u: username.trim(),
      p: password,
    }
    if (notes?.trim()) compact.n = notes.trim()
    rawBytes = encoder.encode(JSON.stringify(compact))
  } else {
    // Binary image envelope avoids double-Base64 inflation inside the QR code
    const { mimeType, base64, caption } = secret.image
    if (!base64) {
      throw new LocQRCryptoError('EMPTY_CONTENT', 'Select an image to encrypt.')
    }
    flags |= FLAG_IMAGE
    shouldAttemptCompression = false // WebP/JPEG/PNG bytes are already compressed
    const imgBytes = base64ToBytes(base64)
    const captionTrimmed = (caption ?? '').trim()
    const captionBytes = encoder.encode(captionTrimmed).slice(0, 200)
    rawBytes = new Uint8Array(2 + captionBytes.length + imgBytes.length)
    rawBytes[0] = MIME_TO_CODE[mimeType] ?? 0
    rawBytes[1] = captionBytes.length
    rawBytes.set(captionBytes, 2)
    rawBytes.set(imgBytes, 2 + captionBytes.length)
  }

  const compressedBytes = shouldAttemptCompression ? await tryDeflateRaw(rawBytes) : null
  const bodyBytes = compressedBytes ?? rawBytes
  if (compressedBytes) {
    flags |= FLAG_COMPRESSED
  }

  const plaintext = new Uint8Array(1 + bodyBytes.length)
  plaintext[0] = flags
  plaintext.set(bodyBytes, 1)

  const salt = new Uint8Array(new ArrayBuffer(SALT_BYTES))
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTES))
  globalThis.crypto.getRandomValues(salt)
  globalThis.crypto.getRandomValues(iv)

  const key = await deriveAesKey(subtle, passphrase, salt, 'encrypt')
  const encryptedBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plaintext,
  )
  const ciphertext = new Uint8Array(encryptedBuffer)

  const wire = new Uint8Array(SALT_BYTES + IV_BYTES + ciphertext.length)
  wire.set(salt, 0)
  wire.set(iv, SALT_BYTES)
  wire.set(ciphertext, SALT_BYTES + IV_BYTES)

  const payload = `${LOCQR_PREFIX}${toBase64Url(wire)}`
  const saltHexPreview = Array.from(salt.slice(0, 4))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  return {
    payload,
    ciphertextBytes: wire.length,
    plaintextBytes: rawBytes.length,
    compressed: Boolean(compressedBytes),
    iterations: PBKDF2_ITERATIONS,
    saltHexPreview,
  }
}

export async function decryptPayload(
  rawPayload: string,
  passphrase: string,
): Promise<LocQRSecret> {
  const subtle = assertWebCrypto()

  if (!passphrase) {
    throw new LocQRCryptoError('EMPTY_KEY', 'Enter the decryption key to unlock this QR.')
  }

  const canonical = extractLocQRPayload(rawPayload)
  if (!canonical) {
    throw new LocQRCryptoError(
      'INVALID_FORMAT',
      'This payload does not have a valid LocQR (LOCQR1:) header.',
    )
  }

  const wire = fromBase64Url(canonical.slice(LOCQR_PREFIX.length))
  if (wire.length < MIN_BINARY_LENGTH) {
    throw new LocQRCryptoError(
      'INVALID_FORMAT',
      'Encrypted payload is truncated or corrupted.',
    )
  }

  const salt = new Uint8Array(new ArrayBuffer(SALT_BYTES))
  salt.set(wire.subarray(0, SALT_BYTES))
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTES))
  iv.set(wire.subarray(SALT_BYTES, SALT_BYTES + IV_BYTES))
  const cipherSlice = wire.subarray(SALT_BYTES + IV_BYTES)
  const ciphertext = new Uint8Array(new ArrayBuffer(cipherSlice.length))
  ciphertext.set(cipherSlice)

  const key = await deriveAesKey(subtle, passphrase, salt, 'decrypt')

  let decryptedBuffer: ArrayBuffer
  try {
    decryptedBuffer = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
  } catch {
    throw new LocQRCryptoError(
      'DECRYPT_FAILED',
      'Incorrect key or tampered QR code — AES-256-GCM verification failed.',
    )
  }

  const decrypted = new Uint8Array(decryptedBuffer)
  if (decrypted.length < 2) {
    throw new LocQRCryptoError('INVALID_FORMAT', 'Decrypted envelope is empty.')
  }

  const flags = decrypted[0]
  let body: Uint8Array = decrypted.subarray(1)
  if ((flags & FLAG_COMPRESSED) !== 0) {
    try {
      body = await inflateRaw(body)
    } catch {
      throw new LocQRCryptoError('INVALID_FORMAT', 'Failed to decompress decrypted payload.')
    }
  }

  // Binary image envelope
  if ((flags & FLAG_IMAGE) !== 0) {
    if (body.length < 3) {
      throw new LocQRCryptoError('INVALID_FORMAT', 'Corrupted image payload.')
    }
    const mimeType = CODE_TO_MIME[body[0]]
    if (!mimeType) {
      throw new LocQRCryptoError('INVALID_FORMAT', 'Unsupported image format.')
    }
    const captionLen = body[1]
    if (2 + captionLen >= body.length) {
      throw new LocQRCryptoError('INVALID_FORMAT', 'Corrupted image header.')
    }
    const caption =
      captionLen > 0
        ? new TextDecoder().decode(body.subarray(2, 2 + captionLen))
        : undefined
    const imgBytes = body.subarray(2 + captionLen)
    return {
      kind: 'image',
      image: {
        mimeType,
        base64: bytesToBase64(imgBytes),
        caption,
      },
    }
  }

  const decodedText = new TextDecoder().decode(body)

  if ((flags & FLAG_STRUCTURED) === 0) {
    return { kind: 'text', text: decodedText }
  }

  try {
    const parsed = JSON.parse(decodedText) as
      | { k: 'u'; u: string; t?: string }
      | { k: 'c'; s: string; u: string; p: string; n?: string }

    if (parsed && parsed.k === 'u' && typeof parsed.u === 'string') {
      return {
        kind: 'url',
        url: parsed.u,
        title: typeof parsed.t === 'string' ? parsed.t : undefined,
      }
    }

    if (parsed && parsed.k === 'c') {
      return {
        kind: 'credentials',
        credentials: {
          service: String(parsed.s ?? ''),
          username: String(parsed.u ?? ''),
          password: String(parsed.p ?? ''),
          notes: typeof parsed.n === 'string' ? parsed.n : undefined,
        },
      }
    }
  } catch {
    // Fallback to raw text if envelope isn't recognized JSON
  }

  return { kind: 'text', text: decodedText }
}

/**
 * Safely validates whether a decrypted URL can be opened as a clickable web link.
 * Blocks javascript:, data:, vbscript:, etc.
 */
export function getSafeHref(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  const candidate = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? trimmed
    : `https://${trimmed}`
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString()
    }
    return null
  } catch {
    return null
  }
}

/**
 * Strictly validates raster image Data URLs (blocks SVG/HTML to prevent XSS).
 */
export function isSafeImageDataUrl(raw: string): boolean {
  const trimmed = raw.trim()
  return /^data:image\/(webp|jpeg|png|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
}
