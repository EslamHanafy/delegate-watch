// What a run is called: the model doing the work and the session's title, from whatever each agent records.

const SESSION: Record<string, RegExp> = {
  claude: /"session_id":"([\w-]+)"/,
  cursor: /"session_id":"([\w-]+)"/,
  opencode: /"sessionID":"([\w-]+)"/,
  codex: /"thread_id":"([\w-]+)"/,
  agy: /(?:conversationID="|Streaming conversation |Created conversation )([0-9a-f]{8}-[0-9a-f-]{27})/,
}

// the id is only ever word characters and dashes, so it is safe inside a query or a file pattern
export const sessionOf = (agent: string, head: string): string => SESSION[agent]?.exec(head)?.[1] ?? ''

export const modelLabel = (model: string, effort: string): string => {
  if (!model || !effort || model.toLowerCase().includes(effort.toLowerCase())) return model
  return `${model} · ${effort}`
}

const jsonLines = (head: string): any[] =>
  head.split('\n').flatMap(l => {
    try {
      return [JSON.parse(l)]
    } catch {
      return []
    }
  })

// `head` is the start of the log; for codex it is the `turn_context` line of its session log
export const modelOf = (agent: string, head: string): string => {
  if (agent === 'agy') {
    return /Print mode: starting \([^)\n]*model="([^"]+)"/.exec(head)?.[1] ?? /model override to backend: label="([^"]+)"/.exec(head)?.[1] ?? ''
  }
  for (const ev of jsonLines(head)) {
    if (ev.type === 'turn_context') return modelLabel(String(ev.payload?.model ?? ''), String(ev.payload?.effort ?? ''))
    // only the line's own model field: a tool result that mentions a model is not the run's model
    if (typeof ev.model === 'string' && ev.model) return ev.model
  }
  return ''
}

const TITLE_WIDTH = 90

export const briefTitle = (brief: string): string => {
  for (const raw of brief.split('\n')) {
    const line = raw.replace(/^[\s#>*]+/, '').trim()
    if (!line || line.startsWith('<') || /^-+$/.test(line)) continue
    return line.length > TITLE_WIDTH ? `${line.slice(0, TITLE_WIDTH - 1)}…` : line
  }
  return ''
}

// the first row of a `sqlite3 -json` answer holding `title` and, for opencode, `model` as JSON text
export const dbRow = (stdout: string): { title: string; model: string } => {
  let row: any
  try {
    row = JSON.parse(stdout)[0]
  } catch {
    return { title: '', model: '' }
  }
  const raw = String(row?.title ?? '').replace(/^Title:\s*/, '').trim()
  let model = ''
  try {
    const m = JSON.parse(String(row?.model))
    if (m?.id) model = modelLabel(m.providerID ? `${m.providerID}/${m.id}` : String(m.id), m.variant === 'default' ? '' : String(m.variant ?? ''))
  } catch {
    // no model recorded
  }
  return { title: raw.startsWith('New session') ? '' : raw, model }
}
