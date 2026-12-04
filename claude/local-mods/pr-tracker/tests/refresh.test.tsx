import { expect, mock, test } from 'claude-code/testing'

const PANE = {
  plugin: 'pr-tracker', component: 'Pane', requestId: 'pr-tracker', surface: 'desktop',
  props: { title: 'Mes PRs', isFocused: false, bodyColumns: 30, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const EMPTY_SEARCH = '{"data":{"search":{"nodes":[]}}}'

// A file system in memory and a gh that counts its searches
function world(on: any, files: Map<string, string>) {
  const searches: number[] = []
  mock.env(on, { HOME: '/home/me' })
  on('fs.exists', (_: unknown, e: any) => ({ value: files.has(e.path) }))
  on('fs.read', (_: unknown, e: any) => ({ value: files.get(e.path) }))
  on('fs.write', (_: unknown, e: any) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('process.run', (_: unknown, e: any) => {
    if (e.argv[2] === 'graphql') searches.push(1)
    return { value: { exitCode: 0, stdout: e.argv[2] === 'graphql' ? EMPTY_SEARCH : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })

  return searches
}

test('the refresh button fetches once and writes the shared board', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  const searches = world(on, files)
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  await clock.settle()
  expect(searches).toHaveLength(1)
  expect(JSON.parse(files.get('/home/me/.cache/pr-tracker/board.json') ?? '{}').board.fetchedAt).toBe(1_001_500)
  expect(await ui.find({ type: 'Text', text: /^0 tickets/ })).toBeDefined()
  await ui.unmount()
})

test('a board another session refreshes is shown, not fetched again', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  files.set(
    '/home/me/.cache/pr-tracker/board.json',
    JSON.stringify({ shape: 'board-10', board: { tickets: [], fetchedAt: 999_000, refreshingSince: 999_500, refresher: 'other' } }),
  )
  const searches = world(on, files)
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  expect(searches).toHaveLength(0)
  await ui.unmount()
})

test('a claim this conversation left before a reload is taken over at once', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  files.set(
    '/home/me/.cache/pr-tracker/board.json',
    JSON.stringify({ shape: 'board-10', board: { tickets: [], fetchedAt: 999_000, refreshingSince: 999_500, refresher: 'me' } }),
  )
  on('state.get', { key: 'session' }, () => ({ value: { value: { shape: 'session-1', value: 'me' }, version: 1 } }))
  const searches = world(on, files)
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  await clock.settle()
  expect(searches).toHaveLength(1)
  expect(JSON.parse(files.get('/home/me/.cache/pr-tracker/board.json') ?? '{}').board.refresher).toBeUndefined()
  await ui.unmount()
})
