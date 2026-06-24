import { describe, expect, it } from 'vitest'

import {
  $preSubmitReview,
  clearPreSubmitReview,
  requestPreSubmitReview,
  resolvePreSubmitReview
} from './pre-submit-review'

describe('pre-submit review store', () => {
  it('exposes a pending request and resolves the selected choice', async () => {
    const pending = requestPreSubmitReview({
      originalText: 'rough prompt',
      enhancedText: 'clean prompt',
      message: 'Review before send'
    })
    const request = $preSubmitReview.get()

    expect(request?.originalText).toBe('rough prompt')
    expect(request?.enhancedText).toBe('clean prompt')

    resolvePreSubmitReview(request!.requestId, 'enhanced')

    await expect(pending).resolves.toBe('enhanced')
    expect($preSubmitReview.get()).toBeNull()
  })

  it('exposes variants and resolves a selected variant choice', async () => {
    const pending = requestPreSubmitReview({
      originalText: 'rough prompt',
      enhancedText: 'standard prompt',
      variants: [
        { id: 'standard', label: 'Standard enhancement', text: 'standard prompt' },
        { id: 'technical_gaps', label: 'Technical details + gaps', text: 'technical prompt' }
      ]
    })
    const request = $preSubmitReview.get()

    expect(request?.variants?.map(variant => variant.id)).toEqual(['standard', 'technical_gaps'])

    resolvePreSubmitReview(request!.requestId, 'variant:technical_gaps')

    await expect(pending).resolves.toBe('variant:technical_gaps')
    expect($preSubmitReview.get()).toBeNull()
  })

  it('cancels an existing pending request when a new one starts', async () => {
    const first = requestPreSubmitReview({ originalText: 'one', enhancedText: 'two' })
    const second = requestPreSubmitReview({ originalText: 'three', enhancedText: 'four' })

    await expect(first).resolves.toBe('cancel')
    clearPreSubmitReview()
    await expect(second).resolves.toBe('cancel')
  })
})
