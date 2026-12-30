import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Keep the app's shortcuts and focus behind a full-window native modal.
// The app root stays mounted, including unsaved editor state and undo history.
export const inWorkflow = () => !!document.querySelector('dialog.workflow[open]')
// Tauri forwards the macOS menu commands even when focus is inside a modal.
export function forwardWorkflowCommand(cmd: string) {
  const dialog = document.querySelector<HTMLDialogElement>('dialog.workflow[open]')
  if (!dialog || dialog.querySelector('[inert]')) return
  if (cmd === 'close') dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
  if (cmd === 'save') dialog.querySelector<HTMLButtonElement>('[data-workflow-save]')?.click()
}
export function Workflow({
  title,
  onCancel,
  children,
}: {
  title: string
  onCancel?: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return createPortal(
    <dialog
      className="workflow"
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (onCancel) onCancel()
        else ref.current?.querySelector<HTMLButtonElement>('[data-workflow-close]')?.click()
      }}
    >
      {children}
    </dialog>,
    document.body,
  )
}
