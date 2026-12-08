import { test, expect } from 'claude-code/testing'
import { sessionOf, modelOf, briefTitle, dbRow, modelLabel } from './identity'

const claudeHead = '{"type":"system","subtype":"hook_started","session_id":"b653-1"}\n{"type":"system","subtype":"init","cwd":"/x","session_id":"b653-1","tools":[],"model":"claude-haiku-5-5"}\n'
const agyHead = 'I1208 09:40:44.6 1 printmode.go:209] Print mode: starting (promptLength=1, model="gemini-4-hydrogen-high", conversationID="")\nI1208 09:40:45.0 1 x.go:1] Streaming conversation 11111111-2222-3333-4444-555555555555\n'

test('each agent names its session in its log', () => {
  expect(sessionOf('claude', claudeHead)).toBe('b653-1')
  expect(sessionOf('cursor', '{"type":"system","session_id":"7a08-2"}')).toBe('7a08-2')
  expect(sessionOf('opencode', '{"type":"step_start","sessionID":"ses_abc"}')).toBe('ses_abc')
  expect(sessionOf('codex', '{"type":"thread.started","thread_id":"01a2-3"}')).toBe('01a2-3')
  expect(sessionOf('agy', agyHead)).toBe('11111111-2222-3333-4444-555555555555')
})

test('the model is read from the log while the run is live', () => {
  expect(modelOf('claude', claudeHead)).toBe('claude-haiku-5-5')
  expect(modelOf('cursor', '{"type":"system","subtype":"init","model":"Grok 4.7 256K High"}')).toBe('Grok 4.7 256K High')
  expect(modelOf('agy', agyHead)).toBe('gemini-4-hydrogen-high')
  expect(modelOf('agy', 'x] Print mode: starting (model="", conversationID="")\ny] Propagating selected model override to backend: label="Gemini 4 Pro"')).toBe('Gemini 4 Pro')
  expect(modelOf('unknown', '{"type":"start","model":"kimi-k3"}')).toBe('kimi-k3')
  expect(modelOf('codex', '{"timestamp":"x","type":"turn_context","payload":{"model":"gpt-6.2-sol","effort":"high"}}')).toBe('gpt-6.2-sol · high')
  // a tool's output that merely mentions a model is not the run's model
  expect(modelOf('claude', '{"type":"user","message":{"content":[{"type":"tool_result","content":"\\"model\\":\\"nope\\""}]}}')).toBe('')
})

test('the effort is added unless the model id already says it', () => {
  expect(modelLabel('gpt-6.2-sol', 'high')).toBe('gpt-6.2-sol · high')
  expect(modelLabel('gemini-4-hydrogen-high', 'high')).toBe('gemini-4-hydrogen-high')
  expect(modelLabel('Grok 4.7 256K High', 'high')).toBe('Grok 4.7 256K High')
  expect(modelLabel('', 'high')).toBe('')
})

test('a brief gives a title when the agent has none', () => {
  expect(briefTitle('<context — read first>\n\nThe web portal.\nmore')).toBe('The web portal.')
  expect(briefTitle('# Task: add codex support\n')).toBe('Task: add codex support')
  expect(briefTitle('')).toBe('')
})

test('session database rows give title and model', () => {
  const row = JSON.stringify([{ title: 'Title: Middleware logging', model: '{"id":"claude-haiku-5-5","providerID":"anthropic","variant":"high"}' }])
  expect(dbRow(row)).toEqual({ title: 'Middleware logging', model: 'anthropic/claude-haiku-5-5 · high' })
  expect(dbRow('[{"title":"New session - 2026-12-08","model":null}]')).toEqual({ title: '', model: '' })
  expect(dbRow('')).toEqual({ title: '', model: '' })
})
