import { describe, expect, it } from 'vitest'

import { sanitizeTextForSpeech } from './speech-text'

describe('sanitizeTextForSpeech', () => {
  it('keeps natural prose while dropping path-heavy implementation lines', () => {
    const spoken = sanitizeTextForSpeech(`Done — I patched the desktop auto-read flow.

/Users/ivy/.hermes/hermes-agent/apps/desktop/src/app/chat/index.tsx
file_path: /Users/ivy/ai/cricket_workspace/logs/run.log
Run this if needed:
npm run typecheck

The important part is that replies now speak automatically when the setting is enabled.`)

    expect(spoken).toBe(
      'Done — I patched the desktop auto-read flow. The important part is that replies now speak automatically when the setting is enabled.'
    )
    expect(spoken).not.toContain('/Users/ivy')
    expect(spoken).not.toContain('npm run')
  })

  it('removes fenced code, inline paths, URLs, filenames, and media refs', () => {
    const spoken = sanitizeTextForSpeech(`Here is the summary:

\`/Users/ivy/project/file.ts\` was updated, and [the docs](https://example.com/docs) explain the behavior.

\`\`\`ts
const path = '/Users/ivy/project/file.ts'
\`\`\`

MEDIA:/tmp/audio.wav
Open the preview link: https://localhost:5174/foo`)

    expect(spoken).toBe('Here is the summary: Open the preview link:')
    expect(spoken).not.toContain('/Users/ivy')
    expect(spoken).not.toContain('MEDIA:')
    expect(spoken).not.toContain('const path')
    expect(spoken).not.toContain('localhost')
  })

  it('keeps benign inline technical terms that are useful to hear', () => {
    const spoken = sanitizeTextForSpeech('Set `voice.auto_tts` to true. This enables read responses aloud.')

    expect(spoken).toBe('Set voice.auto_tts to true. This enables read responses aloud.')
  })

  it('drops diagnostic status, file names, URLs, paths, and numeric tuning lines from speech', () => {
    const spoken = sanitizeTextForSpeech(`Done — warm Chatterbox is now tuned.

Current live server:
PID 57793
ref: /Users/ivy/ai/cricket_workspace/connectors/chatterbox_tts/reference_audio/clip-6-george-12s.wav
generation: 1.25 / 0.7 / 0.9 / 400
provider: chatterbox

Files changed:
connectors/chatterbox_tts/warm_server.py
connectors/chatterbox_tts/warm_client.py
https://example.com/debug

The practical result is simpler: the voice should sound steadier, and I will not read the implementation details aloud.`)

    expect(spoken).toBe(
      'Done — warm Chatterbox is now tuned. The practical result is simpler: the voice should sound steadier, and I will not read the implementation details aloud.'
    )
    expect(spoken).not.toContain('57793')
    expect(spoken).not.toContain('clip-6')
    expect(spoken).not.toContain('1.25')
    expect(spoken).not.toContain('warm_server')
    expect(spoken).not.toContain('example.com')
  })
})
