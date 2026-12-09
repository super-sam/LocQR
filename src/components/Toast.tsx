import { Check } from 'lucide-react'

interface ToastProps {
  message: string | null
}

export function Toast({ message }: ToastProps) {
  if (!message) return null
  return (
    <div className="toast-region" role="status" aria-live="polite">
      <div className="toast-pill">
        <Check size={15} />
        <span>{message}</span>
      </div>
    </div>
  )
}
