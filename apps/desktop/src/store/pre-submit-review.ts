import { atom } from 'nanostores'

export interface PreSubmitReviewVariant {
  kind: string
  text: string
  title: string
}

export interface PreSubmitReviewRequest {
  original: string
  variants: PreSubmitReviewVariant[]
}

export interface PreSubmitReviewState extends PreSubmitReviewRequest {
  token: string
}

export type PreSubmitReviewResult =
  | { action: 'cancel' }
  | { action: 'original' }
  | { action: 'rewrite'; variantId: string; text: string }

interface PendingReview {
  request: PreSubmitReviewState
  resolve: (result: PreSubmitReviewResult) => void
}

let nextToken = 1
let pending: PendingReview | null = null

// Raw prompt text exists only while a review is active. The resolver stays out
// of the atom so renderers receive generic display data, not settlement power.
export const $preSubmitReview = atom<PreSubmitReviewState | null>(null)

function isValidResult(request: PreSubmitReviewState, result: PreSubmitReviewResult): boolean {
  if (result.action !== 'rewrite') {
    return true
  }

  return request.variants.some(variant => variant.kind === result.variantId && variant.text === result.text)
}

/** Settle the matching request once. A stale token or invalid rewrite is a no-op. */
export function settlePreSubmitReview(token: string, result: PreSubmitReviewResult): boolean {
  const current = pending

  if (!current || current.request.token !== token || !isValidResult(current.request, result)) {
    return false
  }

  // Clear all raw state before invoking user code through the promise resolver.
  pending = null
  $preSubmitReview.set(null)
  current.resolve(result)

  return true
}

/** Open one review. Replacing an active review safely cancels the old promise. */
export function requestPreSubmitReview(request: PreSubmitReviewRequest): Promise<PreSubmitReviewResult> {
  if (pending) {
    settlePreSubmitReview(pending.request.token, { action: 'cancel' })
  }

  const active: PreSubmitReviewState = {
    original: request.original,
    token: `pre-submit-review-${nextToken++}`,
    variants: request.variants.map(variant => ({ ...variant }))
  }

  return new Promise(resolve => {
    pending = { request: active, resolve }
    $preSubmitReview.set(active)
  })
}

/** Cancel one matching request. Used by dismiss and component-unmount paths. */
export function cancelPreSubmitReview(token: string): boolean {
  return settlePreSubmitReview(token, { action: 'cancel' })
}

/** Reset the active request as cancel. An optional token makes stale cleanup safe. */
export function clearPreSubmitReview(token?: string): boolean {
  const current = pending

  if (!current) {
    $preSubmitReview.set(null)

    return false
  }

  return cancelPreSubmitReview(token ?? current.request.token)
}
