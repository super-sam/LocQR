import { describe, expect, it } from 'vitest'
import {
  LOCQR_APP_URL,
  LOCQR_PREFIX,
  LocQRCryptoError,
  bytesToBase64,
  decryptPayload,
  encryptSecret,
  extractLocQRLabel,
  extractLocQRPayload,
  formatLocQRUrl,
  getSafeHref,
  inspectLocQRPayload,
  isLocQRPayload,
  isSafeImageDataUrl,
} from './crypto'
import { evaluateKeyStrength, generatePassphrase } from './passphrase'
import { formatPlaintextPayload } from './qr'

describe('LocQR Crypto Engine (AES-256-GCM + PBKDF2-SHA256)', () => {
  it('encrypts and decrypts plain text secrets with unicode and emojis', async () => {
    const secretText = 'Safe combo: 44-18-92 🔒 — Café Wi-Fi: s3cr3t!'
    const key = 'cedar-prism-48-orbit'

    const encrypted = await encryptSecret({ kind: 'text', text: secretText }, key)
    expect(encrypted.payload.startsWith(LOCQR_PREFIX)).toBe(true)
    expect(isLocQRPayload(encrypted.payload)).toBe(true)
    expect(encrypted.payload).not.toContain('44-18-92')
    expect(encrypted.payload).not.toContain('Safe combo')

    const decrypted = await decryptPayload(encrypted.payload, key)
    expect(decrypted).toEqual({ kind: 'text', text: secretText })

    // Also verifies native-camera-friendly HTTPS URL fragment format (with and without label)
    const urlWrapped = formatLocQRUrl(encrypted.payload)
    expect(urlWrapped.startsWith(`${LOCQR_APP_URL}#${LOCQR_PREFIX}`)).toBe(true)
    expect(isLocQRPayload(urlWrapped)).toBe(true)
    expect(extractLocQRPayload(urlWrapped)).toBe(encrypted.payload)
    expect(extractLocQRLabel(urlWrapped)).toBeNull()
    const decryptedFromUrl = await decryptPayload(urlWrapped, key)
    expect(decryptedFromUrl).toEqual({ kind: 'text', text: secretText })

    const urlWithLabel = formatLocQRUrl(encrypted.payload, 'Home Safe · Hint: Dog + Year')
    expect(isLocQRPayload(urlWithLabel)).toBe(true)
    expect(extractLocQRLabel(urlWithLabel)).toBe('Home Safe · Hint: Dog + Year')
    expect(extractLocQRPayload(urlWithLabel)).toBe(encrypted.payload)
    const decryptedFromLabeled = await decryptPayload(urlWithLabel, key)
    expect(decryptedFromLabeled).toEqual({ kind: 'text', text: secretText })
  })

  it('produces distinct ciphertexts for the same plaintext and key (random salt + IV)', async () => {
    const first = await encryptSecret({ kind: 'text', text: 'identical secret' }, 'same-key-123')
    const second = await encryptSecret({ kind: 'text', text: 'identical secret' }, 'same-key-123')
    expect(first.payload).not.toBe(second.payload)
    expect(first.saltHexPreview).not.toBe(second.saltHexPreview)
  })

  it('encrypts and decrypts URL payloads cleanly', async () => {
    const secret = {
      kind: 'url' as const,
      url: 'https://vault.internal.example/docs/recovery?token=abc',
      title: 'Private Recovery Doc',
    }
    const encrypted = await encryptSecret(secret, 'vault-key-2026')
    const decrypted = await decryptPayload(encrypted.payload, 'vault-key-2026')
    expect(decrypted).toEqual(secret)
  })

  it('encrypts and decrypts structured credentials payloads cleanly', async () => {
    const secret = {
      kind: 'credentials' as const,
      credentials: {
        service: 'Home Router Admin',
        username: 'admin',
        password: 'X9!kL#29pQ$m',
        notes: 'Reset pin is behind rack B',
      },
    }
    const encrypted = await encryptSecret(secret, 'master-passphrase-99')
    const decrypted = await decryptPayload(encrypted.payload, 'master-passphrase-99')
    expect(decrypted).toEqual(secret)
  })

  it('encrypts and decrypts binary image payloads with optional caption cleanly', async () => {
    const sampleBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
    const base64 = bytesToBase64(sampleBytes)
    const secret = {
      kind: 'image' as const,
      image: {
        mimeType: 'image/webp' as const,
        base64,
        caption: 'Key diagram',
      },
    }
    const encrypted = await encryptSecret(secret, 'img-vault-key')
    expect(encrypted.payload.startsWith(LOCQR_PREFIX)).toBe(true)
    const decrypted = await decryptPayload(encrypted.payload, 'img-vault-key')
    expect(decrypted).toEqual(secret)
  })

  it('compresses repetitive longer payloads transparently', async () => {
    const longNote = 'Recovery shard alpha-7: '.repeat(12)
    const encrypted = await encryptSecret({ kind: 'text', text: longNote }, 'long-key-test')
    expect(encrypted.compressed).toBe(true)
    const decrypted = await decryptPayload(encrypted.payload, 'long-key-test')
    expect(decrypted).toEqual({ kind: 'text', text: longNote })
  })

  it('rejects decryption with wrong key via AES-GCM authentication tag', async () => {
    const encrypted = await encryptSecret({ kind: 'text', text: 'top secret' }, 'right-key')
    await expect(decryptPayload(encrypted.payload, 'wrong-key')).rejects.toThrow(LocQRCryptoError)
    await expect(decryptPayload(encrypted.payload, 'wrong-key')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })
  })

  it('rejects tampered ciphertext bytes', async () => {
    const encrypted = await encryptSecret({ kind: 'text', text: 'do not tamper' }, 'secret-key')
    const idx = encrypted.payload.length - 5
    const targetChar = encrypted.payload[idx]
    const flipped = targetChar === 'A' ? 'B' : 'A'
    const tampered =
      encrypted.payload.slice(0, idx) + flipped + encrypted.payload.slice(idx + 1)
    await expect(decryptPayload(tampered, 'secret-key')).rejects.toMatchObject({
      code: 'DECRYPT_FAILED',
    })
  })

  it('inspects valid and invalid LocQR payloads', async () => {
    const encrypted = await encryptSecret({ kind: 'text', text: 'hello' }, 'test-key')
    const valid = inspectLocQRPayload(encrypted.payload)
    expect(valid.valid).toBe(true)
    expect(valid.version).toBe(1)

    expect(inspectLocQRPayload('https://example.com').valid).toBe(false)
    expect(isLocQRPayload('https://example.com')).toBe(false)
  })

  it('blocks unsafe URL schemes and SVG image Data URLs', () => {
    expect(getSafeHref('https://example.com/path')).toBe('https://example.com/path')
    expect(getSafeHref('example.com/vault')).toBe('https://example.com/vault')
    expect(getSafeHref('javascript:alert(1)')).toBeNull()
    expect(getSafeHref('data:text/html,<script>alert(1)</script>')).toBeNull()

    expect(isSafeImageDataUrl('data:image/webp;base64,UklGRiQAAABXRUJQ')).toBe(true)
    expect(isSafeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false)
  })

  it('generates strong memorable passphrases', () => {
    const pass = generatePassphrase()
    expect(pass.split('-')).toHaveLength(5)
    const strength = evaluateKeyStrength(pass)
    expect(strength.score).toBeGreaterThanOrEqual(3)
  })

  it('formats standard unencrypted QR payloads cleanly when password is omitted', () => {
    expect(formatPlaintextPayload({ kind: 'text', text: 'Hello QR' })).toBe('Hello QR')
    expect(formatPlaintextPayload({ kind: 'url', url: 'example.com/docs' })).toBe(
      'https://example.com/docs',
    )
    expect(
      formatPlaintextPayload({
        kind: 'image',
        image: { mimeType: 'image/webp', base64: 'UklGRg==' },
      }),
    ).toBe('data:image/webp;base64,UklGRg==')
    expect(
      formatPlaintextPayload({
        kind: 'credentials',
        credentials: {
          service: 'Guest Wi-Fi',
          username: 'Studio-5G',
          password: 'welcome123',
        },
      }),
    ).toBe('Service: Guest Wi-Fi\nUsername: Studio-5G\nPassword: welcome123')
  })
})
