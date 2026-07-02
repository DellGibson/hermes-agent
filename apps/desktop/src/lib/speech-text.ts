const EMOJI_RE = /(?:[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]|[\u{FE0F}\u{200D}]|[\u{E0020}-\u{E007F}])+/gu

const FENCED_CODE_RE = /```[\s\S]*?(?:```|$)/g
const INLINE_CODE_RE = /`([^`]+)`/g
const MARKDOWN_LINK_RE = /\[([^\]]+)\]\(([^)]+)\)/g
const URL_RE = /\bhttps?:\/\/\S+/gi

const ABSOLUTE_PATH_RE = /(?:^|[\s`"'])(?:~\/|\/(?:Applications|Users|Volumes|home|opt|private|tmp|var)\/|[A-Za-z]:[\\/])/i
const COMMAND_LINE_RE = /^\s*(?:brew|cd|cp|curl|git|mkdir|mv|npm|pip|pnpm|python3?|rm|yarn)\b/i
const DIAGNOSTIC_LINE_RE =
  /^\s*(?:current live server|files changed|file_path|generation|pid|provider|ref)\b\s*:?/i
const FILE_NAME_RE =
  /\b[\w.-]+\.(?:aac|avi|cjs|csv|db|gif|jpeg|jpg|js|json|jsx|log|m4a|md|mjs|mp3|mp4|ogg|opus|png|py|sqlite|toml|ts|tsx|txt|wav|webm|webp|ya?ml)\b/i
const MEDIA_REF_RE = /^\s*MEDIA:/i
const COMMAND_INTRO_RE = /^\s*(?:run this if needed|run this|command)\s*:/i
const RELATIVE_PATH_RE = /\b[\w.-]+(?:\/[\w ._-]+)+\b/
const THINKING_PREFIX_RE =
  /^\s*(?:\([^\)\n]{1,48}\)\s*)?(?:processing|thinking|reasoning|analyzing|pondering|contemplating|musing|cogitating|ruminating|deliberating|mulling|reflecting|computing|synthesizing|formulating|brainstorming)\.\.\.\s*/i

function shouldDropLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return false
  if (MEDIA_REF_RE.test(trimmed)) return true
  if (COMMAND_INTRO_RE.test(trimmed)) return true
  if (DIAGNOSTIC_LINE_RE.test(trimmed)) return true
  if (COMMAND_LINE_RE.test(trimmed)) return true
  if (ABSOLUTE_PATH_RE.test(trimmed)) return true
  if (FILE_NAME_RE.test(trimmed) && RELATIVE_PATH_RE.test(trimmed)) return true
  return false
}

function sanitizeSpeechLine(line: string): string {
  return line
    .replace(THINKING_PREFIX_RE, ' ')
    .replace(MARKDOWN_LINK_RE, '$1')
    .replace(INLINE_CODE_RE, '$1')
    .replace(URL_RE, ' ')
    .replace(EMOJI_RE, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*~>#]/g, '')
    .replace(/^\s*[-+*]\s+/gm, '')
    .replace(/\s+([,.:;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export function sanitizeTextForSpeech(text: string): string {
  const withoutCode = text.replace(/\r\n?/g, '\n').replace(FENCED_CODE_RE, ' ')

  return withoutCode
    .split('\n')
    .filter((line) => !shouldDropLine(line))
    .map(sanitizeSpeechLine)
    .filter(Boolean)
    .join(' ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
}
