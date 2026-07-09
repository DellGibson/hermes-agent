import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { sanitizeTextForSpeech } from '@/lib/speech-text'
import { playSpeechText } from '@/lib/voice-playback'
import { notifyError } from '@/store/notifications'
import { $messages } from '@/store/session'
import { $voicePlayback } from '@/store/voice-playback'
import { $autoSpeakReplies } from '@/store/voice-prefs'

const AUTO_SPEAK_FULL_TEXT_LIMIT = 420
const AUTO_SPEAK_SUMMARY_LIMIT = 360
const AUTO_SPEAK_SUMMARY_PREFIX = 'Quick summary. '

interface AutoSpeakReply {
  id: string
  pending: boolean
  text: string
}

interface UseAutoSpeakReplies {
  conversationActive: boolean
  failureLabel: string
  /** Mark the current last reply spoken — shared dedupe with the conversation consumer. */
  markSpoken: () => void
  /** Latest completed assistant reply, or null; `pending` true while still streaming. */
  pendingReply: () => AutoSpeakReply | null
  /** Re-arm on session switch so opening a chat never reads its existing last reply. */
  sessionId: string | null | undefined
}

function truncateAtWordBoundary(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text
  }

  const clipped = text.slice(0, maxLength).trimEnd()
  const lastSpace = clipped.lastIndexOf(' ')
  const safeClip = lastSpace > Math.floor(maxLength * 0.65) ? clipped.slice(0, lastSpace) : clipped

  return `${safeClip.replace(/[,.!?:;\-–—]+$/, '')}.`
}

function summarizeLongReplyForSpeech(text: string): string {
  const sanitized = sanitizeTextForSpeech(text)

  if (!sanitized) {
    return 'I finished a longer reply, but there was not enough speakable text to summarize.'
  }

  const sentences = sanitized.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(part => part.trim()).filter(Boolean) ?? [sanitized]
  const summaryParts: string[] = []
  let length = AUTO_SPEAK_SUMMARY_PREFIX.length

  for (const sentence of sentences) {
    const nextLength = length + sentence.length + (summaryParts.length ? 1 : 0)
    if (summaryParts.length > 0 && nextLength > AUTO_SPEAK_SUMMARY_LIMIT) {
      break
    }

    summaryParts.push(sentence)
    length = nextLength

    if (summaryParts.length >= 2) {
      break
    }
  }

  const summary = summaryParts.join(' ')
  return `${AUTO_SPEAK_SUMMARY_PREFIX}${truncateAtWordBoundary(summary, AUTO_SPEAK_SUMMARY_LIMIT - AUTO_SPEAK_SUMMARY_PREFIX.length)}`
}

function textForAutoSpeak(reply: AutoSpeakReply): string {
  return reply.text.length > AUTO_SPEAK_FULL_TEXT_LIMIT ? summarizeLongReplyForSpeech(reply.text) : reply.text
}

/**
 * Pure-TTS auto-speak: when `voice.auto_tts` is on, read each completed assistant
 * turn aloud — no dictation, no conversation loop. Stays off while a full voice
 * conversation runs (it speaks replies itself) and never overlaps clips: a reply
 * landing mid-playback is held and spoken on the playback-idle edge. Always reads
 * the latest reply, so a backlog collapses to the newest.
 */
export function useAutoSpeakReplies({
  conversationActive,
  failureLabel,
  markSpoken,
  pendingReply,
  sessionId
}: UseAutoSpeakReplies) {
  const enabled = useStore($autoSpeakReplies)
  const latest = useRef({ conversationActive, failureLabel, markSpoken, pendingReply })
  latest.current = { conversationActive, failureLabel, markSpoken, pendingReply }

  useEffect(() => {
    if (!enabled) {
      return undefined
    }

    // Don't read whatever reply already sits at the bottom when the toggle flips
    // on (or a chat opens) — consume it so only later replies are spoken.
    latest.current.markSpoken()

    const speakLatest = () => {
      const { conversationActive, failureLabel, markSpoken, pendingReply } = latest.current

      if (conversationActive || $voicePlayback.get().status !== 'idle') {
        return
      }

      const reply = pendingReply()

      if (!reply || reply.pending) {
        return
      }

      markSpoken()
      void playSpeechText(textForAutoSpeak(reply), { messageId: reply.id, source: 'auto-read-aloud' }).catch(error =>
        notifyError(error, failureLabel)
      )
    }

    // Re-check on a reply completing ($messages) and on the prior clip ending
    // ($voicePlayback → idle), which frees us to read the next held reply.
    const stops = [$messages.subscribe(speakLatest), $voicePlayback.listen(speakLatest)]

    return () => stops.forEach(f => f())
  }, [enabled, sessionId])
}
