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
 *   - bit 1 (0x02): payload is structured JSON envelope (LocQRSecret)
 */

export const LOCQR_PREFIX = 'LOCQR1:'
export const PBKDF2_ITERATIONS = 250_000
const SALT_BYTES = 16
const IV_BYTES = 12
const MIN_BINARY_LENGTH = SALT_BYTES + IV_BYTES + 17 // salt + iv + >=1B payload + 16B GCM tag

const FLAG_COMPRESSED = 0x01
const FLAG_STRUCTURED = 0x02

export type SecretKind = 'text' | 'url' | 'credentials'

export interface CredentialsData {
  service: string
  username: string
  password: string
  notes?: string
}

export type LocQRSecret =
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string; title?: string }
  | { kind: 'credentials'; credentials: CredentialsData }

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

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (normalized.length % 4)) % 4
  const padded = normalized + '='.repeat(padLength)
  let binary: string
  try {
    binary = atob(padded)
  } catch {
    throw new LocQRCryptoError('INVALID_FORMAT', 'Malformed LocQR ciphertext encoding.')
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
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

export function isLocQRPayload(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed.startsWith(LOCQR_PREFIX)) return false
  const body = trimmed.slice(LOCQR_PREFIX.length)
  return body.length >= 40 && /^[A-Za-z0-9_-]+$/.test(body)
}

export function inspectLocQRPayload(raw: string): PayloadInspection {
  const trimmed = raw.trim()
  if (!trimmed.startsWith(LOCQR_PREFIX)) {
    return { valid: false, version: null, totalChars: trimmed.length, binaryBytes: 0 }
  }
  const body = trimmed.slice(LOCQR_PREFIX.length)
  if (!/^[A-Za-z0-9_-]+$/.test(body)) {
    return { valid: false, version: 1, totalChars: trimmed.length, binaryBytes: 0 }
  }
  try {
    const bytes = fromBase64Url(body)
    return {
      valid: bytes.length >= MIN_BINARY_LENGTH,
      version: 1,
      totalChars: trimmed.length,
      binaryBytes: bytes.length,
    }
  } catch {
    return { valid: false, version: 1, totalChars: trimmed.length, binaryBytes: 0 }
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
  } else {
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
  }

  const compressedBytes = await tryDeflateRaw(rawBytes)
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

  const trimmed = rawPayload.trim()
  if (!trimmed.startsWith(LOCQR_PREFIX)) {
    throw new LocQRCryptoError(
      'INVALID_FORMAT',
      'This payload does not have a valid LocQR (LOCQR1:) header.',
    )
  }

  const wire = fromBase64Url(trimmed.slice(LOCQR_PREFIX.length))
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
