import { test, expect } from 'claude-code/testing'
import { parseCodexRollout, parseCodexEvents } from './codex'
import { agentOf } from './summarize'

const fresh = () => ({ tools: 0, cost: 0, turns: 0, lastTurn: 0, think: '' })
const done = (item: object, at: number) => JSON.stringify({ type: 'event_msg', payload: { type: 'item_completed', item, started_at_ms: at, completed_at_ms: at + 5 } })

test('a codex run is recognized from its first line', () => {
  expect(agentOf(['events.jsonl'], '{"type":"thread.started","thread_id":"01a2"}')).toBe('codex')
})

test('codex log items become rows stamped with their own start time', () => {
  const out: any[] = []
  const totals: any = fresh()
  parseCodexRollout(
    [
      done({ type: 'UserMessage', content: [{ type: 'text', text: 'brief' }] }, 1000),
      done({ type: 'AgentMessage', content: [{ type: 'Text', text: 'reading first' }] }, 2000),
      done({ type: 'Reasoning', summary_text: [] }, 2100),
      done({ type: 'Reasoning', summary_text: ['weighing it'] }, 2200),
      done({ type: 'CommandExecution', command: ['/bin/zsh', '-lc', 'cat README.md'], status: 'completed', exit_code: 0 }, 3000),
      done({ type: 'CommandExecution', command: ['/bin/zsh', '-lc', 'dotnet test'], status: 'failed', exit_code: 1 }, 4000),
      done({ type: 'FileChange', status: 'completed', changes: { '/r/a.js': { type: 'update' }, '/r/b.js': { type: 'add' } } }, 5000),
      done({ type: 'McpToolCall', server: 'figma', tool: 'get', status: 'completed' }, 6000),
      done({ type: 'Extension', kind: 'web.search', query: 'hetzner pricing' }, 7000),
      done({ type: 'ImageView', path: 'file:///tmp/shot.jpg' }, 8000),
      done({ type: 'SubAgentActivity', kind: 'started', agent_path: '/root/catalog', model: 'gpt-6.1-terra', reasoning_effort: 'low' }, 9000),
      JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 27265 } } } }),
    ],
    out,
    totals,
    0,
  )
  expect(out.map(x => `${x.t} ${x.kind} ${x.tag} ${x.text}`)).toEqual([
    '2000 say say reading first',
    '2200 think think weighing it',
    '3000 tool shell cat README.md',
    '4000 err shell dotnet test',
    '5000 tool edit /r/a.js',
    '5000 tool edit /r/b.js',
    '6000 tool mcp figma.get',
    '7000 tool search hetzner pricing',
    '8000 tool view /tmp/shot.jpg',
    '9000 tool agent /root/catalog · gpt-6.1-terra low',
  ])
  expect(totals.tools).toBe(7)
  expect(totals.tokens).toBe(27265)
})

test('items from before a resumed run started are left out', () => {
  const out: any[] = []
  parseCodexRollout([done({ type: 'AgentMessage', content: [{ type: 'Text', text: 'old' }] }, 1000), done({ type: 'AgentMessage', content: [{ type: 'Text', text: 'new' }] }, 90_000)], out, fresh(), 60_000)
  expect(out.map(x => x.text)).toEqual(['new'])
})

const stream = [
  '{"type":"thread.started","thread_id":"t1"}',
  '{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"/bin/zsh -lc \'cat a\'","status":"in_progress"}}',
  '{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"/bin/zsh -lc \'cat a\'","exit_code":0,"status":"completed"}}',
  '{"type":"item.completed","item":{"id":"item_2","type":"file_change","changes":[{"path":"/r/a.js","kind":"update"}],"status":"completed"}}',
  '{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"done"}}',
  '{"type":"turn.failed","error":{"message":"usage limit reached"}}',
]

test('without the codex log, rows come from the run events', () => {
  const out: any[] = []
  const totals = fresh()
  parseCodexEvents(stream, out, totals, 500, true)
  expect(out.map(x => `${x.t} ${x.kind} ${x.tag} ${x.text}`)).toEqual(['500 tool shell cat a', '500 tool edit /r/a.js', '500 say say done', '500 err codex usage limit reached'])
  expect(totals.tools).toBe(2)
})

test('beside the codex log, the run events add only the failures', () => {
  const out: any[] = []
  parseCodexEvents(stream, out, fresh(), 500, false)
  expect(out.map(x => x.text)).toEqual(['usage limit reached'])
})
