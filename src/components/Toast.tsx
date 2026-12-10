interface ToastProps {
  message: string | null
}

export function Toast({ message }: ToastProps) {
  if (!message) return null
  return (
    <div className="md-snackbar-wrap" role="status" aria-live="polite">
      <div className="md-snackbar">{message}</div>
    </div>
  )
}
