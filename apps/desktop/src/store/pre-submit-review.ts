import { atom } from 'nanostores'

export interface PreSubmitVariant {
  id: string
  label: string
  text: string
}

export interface PreSubmitReviewRequest {
  enhancedText: string
  message?: string
  metadata?: Record<string, unknown>
  originalText: string
  variants?: PreSubmitVariant[]
}

export interface PreSubmitReviewState extends PreSubmitReviewRequest {
  resolve: (value: null | PreSubmitVariant) => void
}

export const $preSubmitReview = atom<null | PreSubmitReviewState>(null)

export function requestPreSubmitReview(request: PreSubmitReviewRequest): Promise<null | PreSubmitVariant> {
  return new Promise(resolve => {
    const variants = request.variants?.length
      ? request.variants
      : [{ id: 'enhanced', label: 'Prompt Assist rewrite', text: request.enhancedText }]

    $preSubmitReview.set({
      ...request,
      variants,
      resolve: value => {
        $preSubmitReview.set(null)
        resolve(value)
      }
    })
  })
}

export function resolvePreSubmitReview(value: null | PreSubmitVariant): void {
  const current = $preSubmitReview.get()

  if (!current) {
    return
  }

  current.resolve(value)
}
