/**
 * Privacy-safe Google Tag Manager (dataLayer) event tracking.
 *
 * Strictly zero-knowledge: NEVER accepts or transmits user plaintext,
 * passwords, passphrases, public card labels, image data, or ciphertexts.
 */

declare global {
  interface Window {
    dataLayer?: Record<string, unknown>[]
  }
}

export type AnalyticsEvent =
  | { event: 'locqr_mode_changed'; mode: 'create' | 'scan' }
  | { event: 'locqr_qr_created'; content_type: 'text' | 'url' | 'credentials' | 'image'; encrypted: boolean }
  | { event: 'locqr_qr_exported'; format: 'png' | 'svg' | 'copy_image' | 'print' | 'copy_raw'; encrypted: boolean }
  | { event: 'locqr_qr_scanned'; source: 'camera' | 'image' | 'paste' | 'demo'; encrypted: boolean }
  | { event: 'locqr_qr_unlocked'; content_type: 'text' | 'url' | 'credentials' | 'image' }
  | { event: 'locqr_pwa_installed' }

export function trackEvent(payload: AnalyticsEvent): void {
  if (typeof window === 'undefined') return
  try {
    window.dataLayer = window.dataLayer || []
    window.dataLayer.push(payload)
  } catch {
    // Never let analytics interfere with offline or core crypto flows
  }
}
