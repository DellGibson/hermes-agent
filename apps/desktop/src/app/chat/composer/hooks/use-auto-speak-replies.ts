import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'

import { sanitizeTextForSpeech } from '@/lib/speech-text'
import { playSpeechText } from '@/lib/voice-playback'
import { notifyError } from '@/store/notifications'
import { $messages } from '@/store/session'
import { $voicePlayback } from '@/store/voice-playback'
import { $autoSpeakReplies } from '@/store/voice-prefs'

const AUTO_SPEAK_FULL_TEXT_LIMIT = 420
const AUTO_SPEAK_PREVIEW_LIMIT = 360
const AUTO_SPEAK_SENTENCE_LIMIT = 2
const AUTO_SPEAK_PREFIX = 'Quick summary.'

function truncateAtWord(text: string, limit: number): string {
  if (text.length <= limit) {
    return text
  }

  const clipped = text.slice(0, limit + 1)
  const boundary = clipped.lastIndexOf(' ')
  const truncated = (boundary > limit * 0.6 ? clipped.slice(0, boundary) : text.slice(0, limit)).trimEnd()

  return `${truncated.replace(/[,:;-]+$/, '')}…`
}

/**
 * Keep short replies intact, but avoid sending an entire long answer through a
 * local TTS provider. The extractive preview is deterministic, adds no model
 * call, and keeps manual Read Aloud available for the complete response.
 */
export function textForAutoSpeak(text: string): string {
  const cleaned = sanitizeTextForSpeech(text)

  if (cleaned.length <= AUTO_SPEAK_FULL_TEXT_LIMIT) {
    return cleaned
  }

  const sentences =
    cleaned
      .match(/[^.!?]+(?:[.!?]+|$)/g)
      ?.map(sentence => sentence.trim())
      .filter(Boolean) ?? []

  const previewSource = sentences.slice(0, AUTO_SPEAK_SENTENCE_LIMIT).join(' ') || cleaned
  const preview = truncateAtWord(previewSource, AUTO_SPEAK_PREVIEW_LIMIT)

  return `${AUTO_SPEAK_PREFIX} ${preview}`
}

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
      void playSpeechText(textForAutoSpeak(reply.text), {
        messageId: reply.id,
        source: 'auto-read-aloud'
      }).catch(error => notifyError(error, failureLabel))
    }

    // Re-check on a reply completing ($messages) and on the prior clip ending
    // ($voicePlayback → idle), which frees us to read the next held reply.
    const stops = [$messages.subscribe(speakLatest), $voicePlayback.listen(speakLatest)]

    return () => stops.forEach(f => f())
  }, [enabled, sessionId])
}
