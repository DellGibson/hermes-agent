import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  $preSubmitReview,
  clearPreSubmitReview,
  requestPreSubmitReview,
  settlePreSubmitReview
} from './pre-submit-review'

const variants = [
  { kind: 'concise', text: 'Send the concise rewrite exactly.', title: 'Concise' },
  { kind: 'detailed', text: 'Send the detailed rewrite exactly.', title: 'Detailed' }
]

afterEach(() => {
  clearPreSubmitReview()
})

describe('pre-submit review store', () => {
  it('exposes only the active review data and resolves a rewrite with its exact kind and text', async () => {
    const result = requestPreSubmitReview({ original: 'Send the original exactly.', variants })
    const request = $preSubmitReview.get()

    expect(request).toMatchObject({ original: 'Send the original exactly.', variants })
    expect(request?.token).toMatch(/^pre-submit-review-/)
    expect(Object.keys(request ?? {}).sort()).toEqual(['original', 'token', 'variants'])

    expect(
      settlePreSubmitReview(request!.token, {
        action: 'rewrite',
        text: variants[1].text,
        variantId: variants[1].kind
      })
    ).toBe(true)

    await expect(result).resolves.toEqual({
      action: 'rewrite',
      text: variants[1].text,
      variantId: variants[1].kind
    })
    expect($preSubmitReview.get()).toBeNull()
  })

  it('distinguishes cancel from sending the exact original', async () => {
    const cancelled = requestPreSubmitReview({ original: 'Do not send me.', variants })
    const cancelToken = $preSubmitReview.get()!.token

    settlePreSubmitReview(cancelToken, { action: 'cancel' })
    await expect(cancelled).resolves.toEqual({ action: 'cancel' })

    const original = requestPreSubmitReview({ original: 'Send me unchanged.', variants })
    const originalToken = $preSubmitReview.get()!.token

    settlePreSubmitReview(originalToken, { action: 'original' })
    await expect(original).resolves.toEqual({ action: 'original' })
  })

  it('settles once despite repeated settlement attempts and clears raw state before resolving', async () => {
    const onResult = vi.fn()
    const result = requestPreSubmitReview({ original: 'Sensitive active draft', variants }).then(value => {
      expect($preSubmitReview.get()).toBeNull()
      onResult(value)

      return value
    })
    const token = $preSubmitReview.get()!.token

    expect(settlePreSubmitReview(token, { action: 'original' })).toBe(true)
    expect(settlePreSubmitReview(token, { action: 'cancel' })).toBe(false)
    expect($preSubmitReview.get()).toBeNull()

    await expect(result).resolves.toEqual({ action: 'original' })
    expect(onResult).toHaveBeenCalledTimes(1)
  })

  it('cancels a replaced request once and rejects its stale token without touching the current request', async () => {
    const firstResult = requestPreSubmitReview({ original: 'First raw draft', variants })
    const firstToken = $preSubmitReview.get()!.token
    const secondResult = requestPreSubmitReview({ original: 'Second raw draft', variants })
    const secondRequest = $preSubmitReview.get()!

    await expect(firstResult).resolves.toEqual({ action: 'cancel' })
    expect(secondRequest.token).not.toBe(firstToken)
    expect(secondRequest.original).toBe('Second raw draft')

    expect(settlePreSubmitReview(firstToken, { action: 'original' })).toBe(false)
    expect($preSubmitReview.get()).toEqual(secondRequest)

    expect(settlePreSubmitReview(secondRequest.token, { action: 'original' })).toBe(true)
    await expect(secondResult).resolves.toEqual({ action: 'original' })
  })

  it('rejects a rewrite that is not an exact active variant', async () => {
    const result = requestPreSubmitReview({ original: 'Original', variants })
    const request = $preSubmitReview.get()!

    expect(
      settlePreSubmitReview(request.token, {
        action: 'rewrite',
        text: 'Different text',
        variantId: variants[0].kind
      })
    ).toBe(false)
    expect($preSubmitReview.get()).toEqual(request)

    settlePreSubmitReview(request.token, { action: 'cancel' })
    await expect(result).resolves.toEqual({ action: 'cancel' })
  })

  it('clears an active request as cancel and removes raw state immediately', async () => {
    const result = requestPreSubmitReview({ original: 'Clear this raw draft', variants })

    expect(clearPreSubmitReview()).toBe(true)
    expect($preSubmitReview.get()).toBeNull()
    await expect(result).resolves.toEqual({ action: 'cancel' })
    expect(clearPreSubmitReview()).toBe(false)
  })
})
