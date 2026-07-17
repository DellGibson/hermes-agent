import { describe, expect, it } from 'vitest'

import { textForAutoSpeak } from './use-auto-speak-replies'

describe('textForAutoSpeak', () => {
  it('keeps a short reply while sanitizing speech-hostile markdown', () => {
    expect(textForAutoSpeak('**Done.** See [the report](https://example.dev).')).toBe('Done. See the report.')
  })

  it('uses the first two sentences as a deterministic preview for a long reply', () => {
    const longReply = `First useful sentence. Second useful sentence! ${'Additional detail that should not be spoken automatically. '.repeat(12)}`

    expect(textForAutoSpeak(longReply)).toBe('Quick summary. First useful sentence. Second useful sentence!')
  })

  it('caps a long first sentence at a word boundary', () => {
    const spoken = textForAutoSpeak(`This is ${'deliberately verbose '.repeat(40)}without an early sentence boundary`)

    expect(spoken.startsWith('Quick summary. This is deliberately verbose')).toBe(true)
    expect(spoken.endsWith('…')).toBe(true)
    expect(spoken.length).toBeLessThanOrEqual('Quick summary. '.length + 361)
  })
})
