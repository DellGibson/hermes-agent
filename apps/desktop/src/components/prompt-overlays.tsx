'use client'

import { useStore } from '@nanostores/react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { PendingApprovalFallback } from '@/components/assistant-ui/tool/approval'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useI18n } from '@/i18n'
import { isMissingPendingPromptRequest } from '@/lib/gateway-rpc'
import { triggerHaptic } from '@/lib/haptics'
import { KeyRound, Loader2, Lock, PencilLine, X } from '@/lib/icons'
import { $gateway } from '@/store/gateway'
import { notifyError } from '@/store/notifications'
import {
  $preSubmitReview,
  cancelPreSubmitReview,
  settlePreSubmitReview,
  type PreSubmitReviewResult
} from '@/store/pre-submit-review'
import { clearSecretRequest, clearSudoRequest, sessionSecretRequest, sessionSudoRequest } from '@/store/prompts'
import { $activeSessionId } from '@/store/session'

// Renders the modal mid-turn prompts the gateway raises and waits on: sudo
// password and skill secret capture. Dangerous-command / execute_code approval
// prefers the pending tool row, but also has a chat-level fallback when no row
// is mounted (remote gateway sessions can raise the request before the matching
// tool call is visible). Each Python-side caller blocks the agent thread until
// the matching `*.respond` RPC lands; without a renderer the agent stalls until
// its timeout and the tool is BLOCKED. Any close path (Esc, backdrop
// click) funnels through Radix's single `onOpenChange(false)` and maps to a
// refusal, so silence is never mistaken for consent, matching the TUI. We
// deliberately do NOT add onEscapeKeyDown / onInteractOutside handlers — they'd
// fire a second `*.respond` alongside onOpenChange (double-send) or block the
// backdrop-dismiss path.

function SudoDialog({ sessionId }: { sessionId: string | null }) {
  const { t } = useI18n()
  const copy = t.prompts
  const $request = useMemo(() => sessionSudoRequest(sessionId), [sessionId])
  const request = useStore($request)
  const gateway = useStore($gateway)
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setPassword('')
    setSubmitting(false)
  }, [request?.requestId])

  const send = useCallback(
    async (value: string) => {
      if (!request) {
        return
      }

      if (!gateway) {
        notifyError(new Error(copy.gatewayDisconnected), copy.sudoSendFailed)

        return
      }

      setSubmitting(true)

      try {
        await gateway.request<{ status?: string }>('sudo.respond', {
          password: value,
          request_id: request.requestId
        })
        triggerHaptic('submit')
        clearSudoRequest(request.sessionId, request.requestId)
      } catch (error) {
        if (isMissingPendingPromptRequest(error, 'password')) {
          clearSudoRequest(request.sessionId, request.requestId)

          return
        }

        notifyError(error, copy.sudoSendFailed)
        setSubmitting(false)
      }
    },
    [copy.gatewayDisconnected, copy.sudoSendFailed, gateway, request]
  )

  // Cancel → empty password. The backend treats an empty sudo response as a
  // failed sudo (no command runs), so closing the dialog is a safe refusal.
  const onOpenChange = useCallback(
    (open: boolean) => {
      if (!open && !submitting && request) {
        void send('')
      }
    },
    [request, send, submitting]
  )

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      void send(password)
    },
    [password, send]
  )

  if (!request) {
    return null
  }

  return (
    <Dialog onOpenChange={onOpenChange} open>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle icon={Lock}>{copy.sudoTitle}</DialogTitle>
          <DialogDescription>{copy.sudoDesc}</DialogDescription>
        </DialogHeader>

        <form className="grid gap-3" onSubmit={onSubmit}>
          <Input
            autoFocus
            disabled={submitting}
            onChange={event => setPassword(event.target.value)}
            placeholder={copy.sudoPlaceholder}
            type="password"
            value={password}
          />
          <DialogFooter>
            <Button disabled={submitting} onClick={() => void send('')} type="button" variant="ghost">
              {t.common.cancel}
            </Button>
            <Button disabled={submitting} type="submit">
              {submitting ? <Loader2 className="size-3.5 animate-spin" /> : t.common.send}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function SecretDialog({ sessionId }: { sessionId: string | null }) {
  const { t } = useI18n()
  const copy = t.prompts
  const $request = useMemo(() => sessionSecretRequest(sessionId), [sessionId])
  const request = useStore($request)
  const gateway = useStore($gateway)
  const [value, setValue] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    setValue('')
    setSubmitting(false)
  }, [request?.requestId])

  const send = useCallback(
    async (secret: string) => {
      if (!request) {
        return
      }

      if (!gateway) {
        notifyError(new Error(copy.gatewayDisconnected), copy.secretSendFailed)

        return
      }

      setSubmitting(true)

      try {
        await gateway.request<{ status?: string }>('secret.respond', {
          request_id: request.requestId,
          value: secret
        })
        triggerHaptic('submit')
        clearSecretRequest(request.sessionId, request.requestId)
      } catch (error) {
        if (isMissingPendingPromptRequest(error, 'value')) {
          clearSecretRequest(request.sessionId, request.requestId)

          return
        }

        notifyError(error, copy.secretSendFailed)
        setSubmitting(false)
      }
    },
    [copy.gatewayDisconnected, copy.secretSendFailed, gateway, request]
  )

  const onOpenChange = useCallback(
    (open: boolean) => {
      if (!open && !submitting && request) {
        void send('')
      }
    },
    [request, send, submitting]
  )

  const onSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault()
      void send(value)
    },
    [send, value]
  )

  if (!request) {
    return null
  }

  return (
    <Dialog onOpenChange={onOpenChange} open>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle icon={KeyRound}>{request.envVar || copy.secretTitle}</DialogTitle>
          <DialogDescription>{request.prompt || copy.secretDesc}</DialogDescription>
        </DialogHeader>

        <form className="grid gap-3" onSubmit={onSubmit}>
          <Input
            autoFocus
            disabled={submitting}
            onChange={event => setValue(event.target.value)}
            placeholder={request.envVar || copy.secretPlaceholder}
            type="password"
            value={value}
          />
          <DialogFooter>
            <Button disabled={submitting} onClick={() => void send('')} type="button" variant="ghost">
              {t.common.cancel}
            </Button>
            <Button disabled={submitting || !value} type="submit">
              {submitting ? <Loader2 className="size-3.5 animate-spin" /> : t.common.send}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PreSubmitReviewDialog() {
  const { t } = useI18n()
  const copy = t.prompts
  const request = useStore($preSubmitReview)
  const [selection, setSelection] = useState<{ kind: string; token: string } | null>(null)
  const token = request?.token

  // If this renderer disappears while awaiting a decision, cancel rather than
  // leaving the caller blocked. The token keeps stale cleanup from cancelling a
  // replacement request mounted during the same React update.
  useEffect(() => {
    if (!token) {
      return
    }

    return () => {
      cancelPreSubmitReview(token)
    }
  }, [token])

  const selected =
    request && selection?.token === request.token
      ? request.variants.find(variant => variant.kind === selection.kind)
      : undefined

  const settle = useCallback(
    (result: PreSubmitReviewResult) => {
      if (request && settlePreSubmitReview(request.token, result)) {
        triggerHaptic(result.action === 'cancel' ? 'selection' : 'submit')
      }
    },
    [request]
  )

  const onOpenChange = useCallback(
    (open: boolean) => {
      if (!open) {
        settle({ action: 'cancel' })
      }
    },
    [settle]
  )

  if (!request) {
    return null
  }

  return (
    <Dialog onOpenChange={onOpenChange} open>
      <DialogContent
        className="max-w-3xl"
        onPointerDownOutside={() => settle({ action: 'cancel' })}
        showCloseButton={false}
      >
        <Button
          aria-label={t.common.close}
          className="absolute right-2.5 top-2.5 z-20 text-(--ui-text-tertiary) hover:bg-(--chrome-action-hover) hover:text-foreground"
          onClick={() => settle({ action: 'cancel' })}
          size="icon-xs"
          type="button"
          variant="ghost"
        >
          <X className="size-4" />
        </Button>
        <DialogHeader>
          <DialogTitle icon={PencilLine}>{copy.reviewTitle}</DialogTitle>
          <DialogDescription>{copy.reviewDescription}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="rounded-lg border border-(--stroke-nous) bg-(--ui-bg-tertiary) p-3">
            <div className="mb-1 text-xs font-medium text-foreground">{copy.reviewOriginal}</div>
            <div className="max-h-28 overflow-auto whitespace-pre-wrap text-xs text-(--ui-text-secondary)">
              {request.original}
            </div>
          </div>

          <div aria-label={copy.reviewVariants} className="grid gap-2" role="radiogroup">
            {request.variants.map(variant => {
              const checked = selection?.token === request.token && selection.kind === variant.kind

              return (
                <button
                  aria-checked={checked}
                  className={`rounded-lg border p-3 text-left text-sm transition ${
                    checked
                      ? 'border-primary bg-primary/10'
                      : 'border-(--stroke-nous) bg-(--ui-bg-secondary) hover:bg-(--ui-bg-tertiary)'
                  }`}
                  key={variant.kind}
                  onClick={() => {
                    setSelection({ kind: variant.kind, token: request.token })
                    triggerHaptic('selection')
                  }}
                  role="radio"
                  type="button"
                >
                  <div className="mb-1 font-medium text-foreground">{variant.title}</div>
                  <div className="max-h-36 overflow-auto whitespace-pre-wrap text-xs text-(--ui-text-secondary)">
                    {variant.text}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => settle({ action: 'cancel' })} type="button" variant="ghost">
            {t.common.cancel}
          </Button>
          <Button onClick={() => settle({ action: 'original' })} type="button" variant="secondary">
            {copy.reviewSendOriginal}
          </Button>
          <Button
            disabled={!selected}
            onClick={() =>
              selected &&
              settle({ action: 'rewrite', text: selected.text, variantId: selected.kind })
            }
            type="button"
          >
            {copy.reviewSendSelected}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Mid-turn prompt surfaces for ONE session. Mounted by both the primary chat
 *  and each tile with its own session id, so a background/tiled session's
 *  blocking prompt renders instead of silently stalling. */
export function PromptOverlays({ sessionId }: { sessionId: string | null }) {
  const activeSessionId = useStore($activeSessionId)

  return (
    <>
      <PendingApprovalFallback />
      {sessionId === activeSessionId ? <PreSubmitReviewDialog /> : null}
      <SudoDialog sessionId={sessionId} />
      <SecretDialog sessionId={sessionId} />
    </>
  )
}
