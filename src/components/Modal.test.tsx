// [utest->req~ui-180~1]
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Modal } from './Modal'

function setup(onClose?: () => void) {
  render(
    <Modal onClose={onClose} className="x" aria-label="Test">
      <button>first</button>
      <button>last</button>
    </Modal>,
  )
  return screen.getByRole('dialog')
}

describe('Modal', () => {
  it('marks the dialog as modal and adds the extra class', () => {
    const dialog = setup()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.className).toBe('modal x')
  })

  it('closes on an overlay click but not on a click inside', () => {
    const onClose = vi.fn()
    const dialog = setup(onClose)
    fireEvent.click(screen.getByText('first'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(dialog.parentElement!)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('wraps Tab and Shift+Tab inside the dialog', () => {
    const dialog = setup()
    const [first, last] = [screen.getByText('first'), screen.getByText('last')]
    last.focus()
    fireEvent.keyDown(dialog, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('closes on Escape only for the top-most modal', () => {
    const outerClose = vi.fn()
    const innerClose = vi.fn()
    const { rerender } = render(
      <>
        <Modal onClose={outerClose} aria-label="Outer">
          <button>outer</button>
        </Modal>
        <Modal onClose={innerClose} aria-label="Inner">
          <button>inner</button>
        </Modal>
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(innerClose).toHaveBeenCalledTimes(1)
    expect(outerClose).not.toHaveBeenCalled()

    rerender(
      <Modal onClose={outerClose} aria-label="Outer">
        <button>outer</button>
      </Modal>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(outerClose).toHaveBeenCalledTimes(1)
  })

  it('blocks Escape from reaching lower modals when closeOnEscape is false', () => {
    const outerClose = vi.fn()
    render(
      <>
        <Modal onClose={outerClose} aria-label="Outer">
          <button>outer</button>
        </Modal>
        <Modal closeOnEscape={false} aria-label="Blocking">
          <button>block</button>
        </Modal>
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(outerClose).not.toHaveBeenCalled()
  })

  it('focuses first focusable element and restores prior focus when restoreFocus is true', () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const { unmount } = render(
      <Modal restoreFocus aria-label="Focus">
        <button>inside</button>
      </Modal>,
    )
    expect(document.activeElement?.textContent).toBe('inside')
    unmount()
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })
})
