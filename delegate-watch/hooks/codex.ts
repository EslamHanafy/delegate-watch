// Codex runs come from two files. The relay's events.jsonl (`codex exec --json`) carries no times, so the rows
// are read from codex's own session log, where every finished item has its start time.

import type { Ev } from '../types'
import { clipLong, firstLine, shorten } from './summarize'
import type { Totals } from './summarize'

const unwrap = (command: unknown): string => {
  if (Array.isArray(command)) return String(command[command.length - 1] ?? '')
  const text = String(command ?? '')
  const m = /^\S*(?:bash|zsh|sh) -l?c (['"])([\s\S]*)\1$/.exec(text)
  return m ? (m[2] ?? '') : text
}

const textOf = (parts: unknown): string => (Array.isArray(parts) ? parts.map(p => (typeof p === 'string' ? p : String(p?.text ?? ''))).join(' ').trim() : '')

const tool = (out: Ev[], totals: Totals, t: number, tag: string, text: string, isFailed = false): void => {
  if (!isFailed) totals.tools += 1
  out.push({ t, kind: isFailed ? 'err' : 'tool', tag, text: shorten(firstLine(text)) })
}

const say = (out: Ev[], t: number, kind: 'say' | 'think', text: string): void => {
  if (text.trim()) out.push({ t, kind, tag: kind, text: clipLong(text) })
}

// one `item_completed` of the session log
const logItem = (item: any, t: number, out: Ev[], totals: Totals): void => {
  const isFailed = item.status === 'failed'
  if (item.type === 'AgentMessage') say(out, t, 'say', textOf(item.content))
  else if (item.type === 'Reasoning') say(out, t, 'think', textOf(item.summary_text))
  else if (item.type === 'CommandExecution') tool(out, totals, t, 'shell', unwrap(item.command), isFailed || Number(item.exit_code ?? 0) !== 0)
  else if (item.type === 'FileChange') for (const path of Object.keys(item.changes ?? {})) tool(out, totals, t, 'edit', path, isFailed)
  else if (item.type === 'McpToolCall') tool(out, totals, t, 'mcp', `${item.server}.${item.tool}`, isFailed)
  else if (item.type === 'Extension' && item.kind === 'web.search') tool(out, totals, t, 'search', String(item.query ?? ''))
  else if (item.type === 'ImageView') tool(out, totals, t, 'view', String(item.path ?? '').replace(/^file:\/\//, ''))
  else if (item.type === 'SubAgentActivity' && item.kind === 'started') {
    totals.tools += 1
    out.push({ t, kind: 'tool', tag: 'agent', text: `${item.agent_path} · ${item.model} ${item.reasoning_effort ?? ''}`.trim() })
  }
}

// `since` drops what an earlier run left in the log when this run resumed its session
export const parseCodexRollout = (lines: string[], out: Ev[], totals: Totals, since: number): void => {
  for (const raw of lines) {
    // the log also holds whole prompts and tool outputs, so only the two shapes used here are parsed
    if (!raw.includes('"item_completed"') && !raw.includes('"token_count"')) continue
    let p: any
    try {
      p = JSON.parse(raw).payload
    } catch {
      continue
    }
    if (p?.type === 'token_count') {
      const total = p.info?.total_token_usage?.total_tokens
      if (typeof total === 'number') totals.tokens = total
    } else if (p?.type === 'item_completed' && p.item) {
      const t = Number(p.started_at_ms ?? p.completed_at_ms ?? 0)
      if (t >= since) logItem(p.item, t, out, totals)
    }
  }
}

// the relay's events: every row when there is no session log, otherwise only the failures, which the log lacks
export const parseCodexEvents = (lines: string[], out: Ev[], totals: Totals, now: number, withRows: boolean): void => {
  for (const raw of lines) {
    let ev: any
    try {
      ev = JSON.parse(raw)
    } catch {
      continue
    }
    if (ev.type === 'turn.failed' || ev.type === 'error') {
      out.push({ t: now, kind: 'err', tag: 'codex', text: firstLine(String(ev.error?.message ?? ev.message ?? 'failed')) })
      continue
    }
    const item = ev.item
    if (!withRows) continue
    if (ev.type === 'turn.completed') {
      totals.tokens = (totals.tokens ?? 0) + Number(ev.usage?.input_tokens ?? 0) + Number(ev.usage?.output_tokens ?? 0)
    }
    if (ev.type !== 'item.completed' || !item) continue
    const isFailed = item.status === 'failed'
    if (item.type === 'agent_message') say(out, now, 'say', String(item.text ?? ''))
    else if (item.type === 'reasoning') say(out, now, 'think', String(item.text ?? ''))
    else if (item.type === 'command_execution') tool(out, totals, now, 'shell', unwrap(item.command), isFailed)
    else if (item.type === 'file_change') for (const c of item.changes ?? []) tool(out, totals, now, 'edit', String(c.path ?? ''), isFailed)
    else if (item.type === 'mcp_tool_call') tool(out, totals, now, 'mcp', `${item.server}.${item.tool}`, isFailed)
    else if (item.type === 'web_search') tool(out, totals, now, 'search', String(item.query ?? ''))
  }
}
