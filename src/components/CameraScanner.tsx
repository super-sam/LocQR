import jsQR from 'jsqr'
import { Camera, CameraOff, Flashlight, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

interface CameraScannerProps {
  onDetect: (rawData: string) => void
  autoStartTrigger?: number
  onActiveChange?: (active: boolean) => void
}

type FacingMode = 'environment' | 'user'

export function CameraScanner({
  onDetect,
  autoStartTrigger = 0,
  onActiveChange,
}: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastScanRef = useRef<number>(0)
  const lastTriggerRef = useRef<number>(0)

  const [isActive, setIsActive] = useState(false)
  const [facingMode, setFacingMode] = useState<FacingMode>('environment')
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop()
      }
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setTorchOn(false)
    setTorchSupported(false)
    setIsActive(false)
    onActiveChange?.(false)
  }, [onActiveChange])

  const startCamera = useCallback(
    async (mode: FacingMode) => {
      stopCamera()
      setError(null)

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError(
          'Live camera access is unavailable in this browser or context. Use Upload Image or Paste Ciphertext instead.',
        )
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
        })

        streamRef.current = stream
        const video = videoRef.current
        if (!video) {
          stopCamera()
          return
        }

        video.srcObject = stream
        video.setAttribute('playsinline', 'true')
        await video.play()

        // Check if torch capability is supported
        const [videoTrack] = stream.getVideoTracks()
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
            torch?: boolean
          }
          setTorchSupported(Boolean(caps.torch))
        }

        setIsActive(true)
        onActiveChange?.(true)

        const tick = () => {
          const activeVideo = videoRef.current
          const canvas = canvasRef.current
          if (!activeVideo || !canvas || !streamRef.current) return

          const now = performance.now()
          if (
            activeVideo.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA &&
            now - lastScanRef.current > 100
          ) {
            lastScanRef.current = now
            const vw = activeVideo.videoWidth
            const vh = activeVideo.videoHeight

            if (vw > 0 && vh > 0) {
              const scale = Math.min(1, 720 / Math.max(vw, vh))
              const w = Math.round(vw * scale)
              const h = Math.round(vh * scale)

              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w
                canvas.height = h
              }

              const ctx = canvas.getContext('2d', { willReadFrequently: true })
              if (ctx) {
                ctx.drawImage(activeVideo, 0, 0, w, h)
                const imageData = ctx.getImageData(0, 0, w, h)
                const result = jsQR(imageData.data, w, h, {
                  inversionAttempts: 'attemptBoth',
                })
                if (result?.data) {
                  stopCamera()
                  onDetect(result.data)
                  return
                }
              }
            }
          }

          rafRef.current = requestAnimationFrame(tick)
        }

        rafRef.current = requestAnimationFrame(tick)
      } catch (err) {
        stopCamera()
        const domErr = err as DOMException | undefined
        if (domErr?.name === 'NotAllowedError') {
          setError('Camera permission was denied. Allow camera access or upload a QR image.')
        } else if (domErr?.name === 'NotFoundError') {
          setError('No camera was detected on this device. Upload a QR image instead.')
        } else {
          setError('Could not start camera stream. Try switching camera or uploading a QR image.')
        }
      }
    },
    [onActiveChange, onDetect, stopCamera],
  )

  useEffect(() => {
    return () => stopCamera()
  }, [stopCamera])

  // Auto-launch camera when triggered from the mobile bottom-right quick-scan shortcut
  useEffect(() => {
    if (autoStartTrigger > 0 && autoStartTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = autoStartTrigger
      const timer = window.setTimeout(() => {
        void startCamera('environment')
      }, 60)
      return () => window.clearTimeout(timer)
    }
  }, [autoStartTrigger, startCamera])

  const handleFlipCamera = () => {
    const next: FacingMode = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    if (isActive) {
      void startCamera(next)
    }
  }

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const next = !torchOn
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      })
      setTorchOn(next)
    } catch {
      setTorchSupported(false)
    }
  }

  return (
    <div>
      <div className="scanner-viewport">
        <video
          ref={videoRef}
          className="scanner-video"
          muted
          playsInline
          style={{ display: isActive ? 'block' : 'none' }}
        />
        <canvas ref={canvasRef} style={{ display: 'none' }} />

        {isActive ? (
          <>
            <div className="scanner-reticle" aria-hidden="true">
              <div className="reticle-frame">
                <span className="reticle-corner tl" />
                <span className="reticle-corner tr" />
                <span className="reticle-corner bl" />
                <span className="reticle-corner br" />
                <span className="reticle-scanline" />
              </div>
            </div>

            <div className="scanner-controls">
              <button
                id="btn-stop-camera"
                type="button"
                className="scanner-pill-btn"
                onClick={stopCamera}
              >
                <CameraOff size={14} />
                <span>Stop</span>
              </button>

              <div style={{ display: 'flex', gap: 6 }}>
                {torchSupported && (
                  <button
                    id="btn-toggle-torch"
                    type="button"
                    className="scanner-pill-btn"
                    onClick={handleToggleTorch}
                    aria-pressed={torchOn}
                  >
                    <Flashlight size={14} />
                    <span>{torchOn ? 'Light On' : 'Light'}</span>
                  </button>
                )}

                <button
                  id="btn-flip-camera"
                  type="button"
                  className="scanner-pill-btn"
                  onClick={handleFlipCamera}
                >
                  <RefreshCw size={14} />
                  <span>Flip</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="scanner-placeholder">
            <Camera size={32} strokeWidth={1.7} />
            <p>
              Point your camera at any LocQR or standard QR code. Video frames stay strictly in
              browser memory.
            </p>
            <button
              id="btn-start-camera"
              type="button"
              className="btn-primary btn-accent"
              style={{ width: 'auto', paddingInline: 22 }}
              onClick={() => void startCamera(facingMode)}
            >
              <Camera size={16} />
              <span>Start Camera Scanner</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="form-error" style={{ marginTop: 12 }} role="alert">
          <span>{error}</span>
        </div>
      )}
    </div>
  )
}
