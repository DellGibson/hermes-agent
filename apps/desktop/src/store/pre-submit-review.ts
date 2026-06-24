import { atom } from 'nanostores'

import type { PreSubmitHookMetadata, PreSubmitVariant } from '@/types/hermes'

export type PreSubmitReviewChoice = 'enhanced' | 'original' | 'cancel' | `variant:${string}`

export interface PreSubmitReviewRequest {
  enhancedText: string
  message?: string
  metadata?: PreSubmitHookMetadata
  originalText: string
  requestId: string
  variants?: PreSubmitVariant[]
}

interface PendingReview extends PreSubmitReviewRequest {
  resolve: (choice: PreSubmitReviewChoice) => void
}

let requestCounter = 0
let pending: PendingReview | null = null

export const $preSubmitReview = atom<PreSubmitReviewRequest | null>(null)

export function requestPreSubmitReview(input: Omit<PreSubmitReviewRequest, 'requestId'>): Promise<PreSubmitReviewChoice> {
  if (pending) {
    pending.resolve('cancel')
  }

  return new Promise(resolve => {
    const request: PendingReview = {
      ...input,
      requestId: `pre-submit-${Date.now()}-${requestCounter++}`,
      resolve
    }
    pending = request
    $preSubmitReview.set({
      enhancedText: request.enhancedText,
      message: request.message,
      metadata: request.metadata,
      originalText: request.originalText,
      requestId: request.requestId,
      variants: request.variants
    })
  })
}

export function resolvePreSubmitReview(requestId: string, choice: PreSubmitReviewChoice) {
  if (!pending || pending.requestId !== requestId) {
    return
  }

  const current = pending
  pending = null
  $preSubmitReview.set(null)
  current.resolve(choice)
}

export function clearPreSubmitReview() {
  if (pending) {
    pending.resolve('cancel')
  }
  pending = null
  $preSubmitReview.set(null)
}
