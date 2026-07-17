import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $gateway } from '@/store/gateway'
import { notifyError } from '@/store/notifications'
import { clearPreSubmitReview, requestPreSubmitReview } from '@/store/pre-submit-review'
import { $secretRequest, $sudoRequest, clearAllPrompts, setSecretRequest, setSudoRequest } from '@/store/prompts'
import { $activeSessionId } from '@/store/session'

import { PromptOverlays } from './prompt-overlays'

vi.mock('@/lib/haptics', () => ({ triggerHaptic: vi.fn() }))
vi.mock('@/store/notifications', () => ({ notifyError: vi.fn() }))

function renderPrompts(sessionId: string | null = 's1') {
  return render(
    <I18nProvider configClient={null}>
      <PromptOverlays sessionId={sessionId} />
    </I18nProvider>
  )
}

function renderActivePrompts(sessionId: string | null = 's1') {
  $activeSessionId.set(sessionId)

  return renderPrompts(sessionId)
}

afterEach(() => {
  cleanup()
  clearPreSubmitReview()
  clearAllPrompts()
  $activeSessionId.set(null)
  $gateway.set(null)
  vi.clearAllMocks()
})

describe('PromptOverlays', () => {
  it('dismisses a stale sudo dialog when the gateway no longer has the password request', async () => {
    const request = vi.fn().mockRejectedValue(new Error('no pending password request'))

    $activeSessionId.set('s1')
    $gateway.set({ request } as never)
    setSudoRequest({ requestId: 'sudo-1', sessionId: 's1' })

    renderActivePrompts()

    expect(screen.getByText('Administrator password')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect($sudoRequest.get()).toBeNull())
    expect(request).toHaveBeenCalledWith('sudo.respond', { password: '', request_id: 'sudo-1' })
    expect(notifyError).not.toHaveBeenCalled()
  })

  it('dismisses a stale secret dialog when the gateway no longer has the value request', async () => {
    const request = vi.fn().mockRejectedValue(new Error('no pending value request'))

    $activeSessionId.set('s1')
    $gateway.set({ request } as never)
    setSecretRequest({ envVar: 'TEST_SECRET', prompt: 'Paste a secret', requestId: 'secret-1', sessionId: 's1' })

    renderActivePrompts()

    expect(screen.getByText('TEST_SECRET')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect($secretRequest.get()).toBeNull())
    expect(request).toHaveBeenCalledWith('secret.respond', { request_id: 'secret-1', value: '' })
    expect(notifyError).not.toHaveBeenCalled()
  })

  it('shows the original and every rewrite without silently preselecting one', () => {
    void requestPreSubmitReview({
      original: 'Keep this original prompt.',
      variants: [
        { kind: 'concise', text: 'Use this concise rewrite.', title: 'Concise rewrite' },
        { kind: 'detailed', text: 'Use this detailed rewrite.', title: 'Detailed rewrite' }
      ]
    })

    renderActivePrompts()

    expect(screen.getByRole('heading', { name: 'Review prompt' })).toBeTruthy()
    expect(screen.getByText('Keep this original prompt.')).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Concise rewrite/ }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('radio', { name: /Detailed rewrite/ }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Use this concise rewrite.')).toBeTruthy()
    expect(screen.getByText('Use this detailed rewrite.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send selected rewrite' }).hasAttribute('disabled')).toBe(true)
  })

  it('returns cancel from the explicit Cancel action', async () => {
    const result = requestPreSubmitReview({
      original: 'Original',
      variants: [{ kind: 'rewrite', text: 'Rewrite', title: 'Rewrite option' }]
    })

    renderActivePrompts()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await expect(result).resolves.toEqual({ action: 'cancel' })
  })

  it('returns original without rewrite text from Send original', async () => {
    const result = requestPreSubmitReview({
      original: 'Exact original',
      variants: [{ kind: 'rewrite', text: 'Do not return this rewrite', title: 'Rewrite option' }]
    })

    renderActivePrompts()
    fireEvent.click(screen.getByRole('button', { name: 'Send original' }))

    await expect(result).resolves.toEqual({ action: 'original' })
  })

  it('enables selection explicitly and returns the exact selected kind and visible text', async () => {
    const result = requestPreSubmitReview({
      original: 'Original',
      variants: [
        { kind: 'concise', text: 'Concise exact text', title: 'Concise rewrite' },
        { kind: 'detailed', text: 'Detailed exact text', title: 'Detailed rewrite' }
      ]
    })

    renderActivePrompts()
    const sendSelected = screen.getByRole('button', { name: 'Send selected rewrite' })

    expect(sendSelected.hasAttribute('disabled')).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /Detailed rewrite/ }))
    expect(screen.getByRole('radio', { name: /Detailed rewrite/ }).getAttribute('aria-checked')).toBe('true')
    expect(sendSelected.hasAttribute('disabled')).toBe(false)
    fireEvent.click(sendSelected)

    await expect(result).resolves.toEqual({
      action: 'rewrite',
      text: 'Detailed exact text',
      variantId: 'detailed'
    })
  })

  it('treats the dialog close button as cancel', async () => {
    const result = requestPreSubmitReview({
      original: 'Original',
      variants: [{ kind: 'rewrite', text: 'Rewrite', title: 'Rewrite option' }]
    })

    renderActivePrompts()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    await expect(result).resolves.toEqual({ action: 'cancel' })
  })

  it('treats Escape as cancel', async () => {
    const result = requestPreSubmitReview({
      original: 'Original',
      variants: [{ kind: 'rewrite', text: 'Rewrite', title: 'Rewrite option' }]
    })

    renderActivePrompts()
    fireEvent.keyDown(document, { key: 'Escape' })

    await expect(result).resolves.toEqual({ action: 'cancel' })
  })

  it('cancels exactly once when the overlay unmounts', async () => {
    const result = requestPreSubmitReview({
      original: 'Original',
      variants: [{ kind: 'rewrite', text: 'Rewrite', title: 'Rewrite option' }]
    })
    const view = renderActivePrompts()

    view.unmount()

    await expect(result).resolves.toEqual({ action: 'cancel' })
  })

  it('keeps Send selected disabled when there are no variants', () => {
    void requestPreSubmitReview({ original: 'Original only', variants: [] })

    renderActivePrompts()

    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Send selected rewrite' }).hasAttribute('disabled')).toBe(true)
  })
})
