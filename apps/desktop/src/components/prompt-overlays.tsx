'use client'

import { useStore } from '@nanostores/react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'

import { PendingApprovalFallback } from '@/components/assistant-ui/tool-approval'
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
import { triggerHaptic } from '@/lib/haptics'
import { KeyRound, Loader2, Lock, Sparkles } from '@/lib/icons'
import { $gateway } from '@/store/gateway'
import { notifyError } from '@/store/notifications'
import {
  $preSubmitReview,
  requestPreSubmitReview,
  resolvePreSubmitReview,
  type PreSubmitReviewChoice
} from '@/store/pre-submit-review'
import { $secretRequest, $sudoRequest, clearSecretRequest, clearSudoRequest } from '@/store/prompts'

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

function SudoDialog() {
  const { t } = useI18n()
  const copy = t.prompts
  const request = useStore($sudoRequest)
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

function SecretDialog() {
  const { t } = useI18n()
  const copy = t.prompts
  const request = useStore($secretRequest)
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
  const request = useStore($preSubmitReview)
  const variants = request?.variants?.length
    ? request.variants
    : request
      ? [{ id: 'enhanced', label: 'Suggested', text: request.enhancedText }]
      : []
  const [selectedVariantId, setSelectedVariantId] = useState<string>('')

  useEffect(() => {
    setSelectedVariantId(variants[0]?.id ?? '')
  }, [request?.requestId])

  const choose = useCallback(
    (choice: PreSubmitReviewChoice) => {
      if (request) {
        resolvePreSubmitReview(request.requestId, choice)
      }
    },
    [request]
  )

  const sendSelected = useCallback(() => {
    if (!selectedVariantId) {
      choose('enhanced')
      return
    }
    choose(selectedVariantId === 'enhanced' ? 'enhanced' : `variant:${selectedVariantId}`)
  }, [choose, selectedVariantId])

  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') {
      return
    }
    const params = new URLSearchParams(window.location.search)
    if (params.get('pre_submit_preview') !== '1' || request) {
      return
    }

    const standard =
      'Review the pre-submit hook feature. Check current code, tests, config defaults, plugin behavior, and Desktop review UI. Return a concise status summary with verified condition, notable concerns, and the recommended next action.'
    const technicalGaps =
      'Perform a technical gap review of the Prompt Assist / pre-submit hook implementation. Inspect the generic pre-submit resolver, plugin hook output, Desktop review modal, selected-variant submission path, config gates, tests, and packaged Desktop state. Specifically verify whether each enhancement option changes the actual submitted prompt text, not just the visible option label. Return a concise technical status report with these sections: What changed; Verified evidence; Technical gaps / acceptance coverage; Risks or regressions; Recommended next action.'

    void requestPreSubmitReview({
      originalText: 'Review the new hook feature added yesterday and assess how it is holding up so far.',
      enhancedText: standard,
      variants: [
        { id: 'standard', label: 'Standard enhancement', text: standard },
        { id: 'technical_gaps', label: 'Technical details + gaps', text: technicalGaps }
      ],
      message: 'Prompt Assist suggests tightening the request before sending. Choose an enhancement style.',
      metadata: { selected_variant: 'pending' }
    })
  }, [request])

  if (!request) {
    return null
  }

  return (
    <Dialog onOpenChange={open => !open && choose('cancel')} open>
      <DialogContent className="z-[1500] max-w-3xl" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle icon={Sparkles}>Review enhanced prompt</DialogTitle>
          <DialogDescription>
            {request.message || 'A pre-submit hook suggested a safer, clearer version. Choose what to send.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <section className="rounded-xl border border-border/70 bg-muted/30 p-3">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Original</div>
            <p className="max-h-40 overflow-auto whitespace-pre-wrap text-sm leading-6 text-foreground/85">
              {request.originalText}
            </p>
          </section>

          <div className="grid gap-2 md:grid-cols-2">
            {variants.map(variant => {
              const selected = variant.id === selectedVariantId
              return (
                <button
                  className={`rounded-xl border p-3 text-left transition ${
                    selected
                      ? 'border-primary/45 bg-primary/10 ring-1 ring-primary/20'
                      : 'border-border/70 bg-muted/20 hover:border-primary/30 hover:bg-muted/35'
                  }`}
                  key={variant.id}
                  onClick={() => setSelectedVariantId(variant.id)}
                  type="button"
                >
                  <div
                    className={`mb-2 text-xs font-semibold uppercase tracking-wide ${
                      selected ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  >
                    {variant.label}
                  </div>
                  <p className="max-h-52 overflow-auto whitespace-pre-wrap text-sm leading-6 text-foreground">
                    {variant.text}
                  </p>
                </button>
              )
            })}
          </div>
        </div>

        <DialogFooter>
          <Button onClick={() => choose('cancel')} type="button" variant="ghost">
            Cancel
          </Button>
          <Button onClick={() => choose('original')} type="button" variant="secondary">
            Send original
          </Button>
          <Button onClick={sendSelected} type="button">
            Send selected
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PromptOverlays() {
  return (
    <>
      <PendingApprovalFallback />
      <PreSubmitReviewDialog />
      <SudoDialog />
      <SecretDialog />
    </>
  )
}
