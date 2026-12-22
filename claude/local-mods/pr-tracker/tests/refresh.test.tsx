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
  on('fs.read', (_: unknown, e: any) => ({ value: files.get(e.path) ?? '' }))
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
    JSON.stringify({ shape: 'board-12', board: { tickets: [], fetchedAt: 999_000, refreshingSince: 999_500, refresher: 'other' } }),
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
    JSON.stringify({ shape: 'board-12', board: { tickets: [], fetchedAt: 999_000, refreshingSince: 999_500, refresher: 'me' } }),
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

test('a ticket held back by a comment older than its merge into preprod is validated', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  mock.env(on, { HOME: '/home/me' })
  on('fs.exists', (_: unknown, e: any) => ({ value: files.has(e.path) }))
  on('fs.read', (_: unknown, e: any) => ({ value: files.get(e.path) ?? '' }))
  on('fs.write', (_: unknown, e: any) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  const node = {
    number: 7, url: 'https://github.com/cospirit/cockpit/pull/7', title: '[ptf-9] feat: x', headRefName: 'feature/x', headRefOid: 'abc',
    isDraft: false, repository: { name: 'cockpit' }, author: { login: 'me' },
    latestOpinionatedReviews: { nodes: [
      { state: 'APPROVED', submittedAt: '2026-12-01T00:00:00Z', author: { login: 'lotholf' } },
      { state: 'APPROVED', submittedAt: '2026-12-02T00:00:00Z', author: { login: 'doninj' } },
    ] },
    latestReviews: { nodes: [] },
    reviewRequests: { nodes: [] },
    reviewThreads: { nodes: [{ isResolved: false, comments: { nodes: [{ createdAt: '2026-12-05T00:00:00Z' }] } }] },
  }
  const fix = '2026-12-06T00:00:00Z\tfix: the comment'
  on('process.run', (_: unknown, e: any) => {
    const url = String(e.argv.find((arg: string) => arg.startsWith('repos/')) ?? '')
    const stdout =
      e.argv[2] === 'graphql' ? JSON.stringify({ data: { search: { nodes: [node] } } })
      : url.includes('/pulls/7/commits') ? `2026-11-20T00:00:00Z\tfeat: x\n${fix}\n`
      : url.includes('/commits?sha=preprod') ? `2\tMerge remote-tracking branch 'origin/feature/x' into preprod\t2026-12-07T00:00:00Z\tMerge\n`
      : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  await clock.settle()
  const shared = JSON.parse(files.get('/home/me/.cache/pr-tracker/board.json') ?? '{}').board
  expect(shared.tickets.map((ticket: any) => [ticket.id, ticket.status])).toEqual([['ptf-9', 'ok']])
  await ui.unmount()
})

test('a merge into preprod before the comment does not validate', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  mock.env(on, { HOME: '/home/me' })
  on('fs.exists', (_: unknown, e: any) => ({ value: files.has(e.path) }))
  on('fs.read', (_: unknown, e: any) => ({ value: files.get(e.path) ?? '' }))
  on('fs.write', (_: unknown, e: any) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  const node = {
    number: 7, url: 'https://github.com/cospirit/cockpit/pull/7', title: '[ptf-9] feat: x', headRefName: 'feature/x', headRefOid: 'abc',
    isDraft: false, repository: { name: 'cockpit' }, author: { login: 'me' },
    latestOpinionatedReviews: { nodes: [
      { state: 'APPROVED', submittedAt: '2026-12-01T00:00:00Z', author: { login: 'lotholf' } },
      { state: 'APPROVED', submittedAt: '2026-12-02T00:00:00Z', author: { login: 'doninj' } },
    ] },
    latestReviews: { nodes: [] },
    reviewRequests: { nodes: [] },
    reviewThreads: { nodes: [{ isResolved: false, comments: { nodes: [{ createdAt: '2026-12-05T00:00:00Z' }] } }] },
  }
  on('process.run', (_: unknown, e: any) => {
    // GitHub lists only preprod commits made since the comment: none here
    const stdout = e.argv[2] === 'graphql' ? JSON.stringify({ data: { search: { nodes: [node] } } }) : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  await clock.settle()
  const shared = JSON.parse(files.get('/home/me/.cache/pr-tracker/board.json') ?? '{}').board
  expect(shared.tickets.map((ticket: any) => [ticket.id, ticket.status])).toEqual([['ptf-9', 'pending']])
  await ui.unmount()
})

test('a ticket moved to another YouTrack project shows under its new id and title', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const files = new Map<string, string>()
  mock.env(on, { HOME: '/home/me' })
  on('fs.exists', (_: unknown, e: any) => ({ value: files.has(e.path) }))
  on('fs.read', (_: unknown, e: any) => ({ value: files.get(e.path) ?? '' }))
  on('fs.write', (_: unknown, e: any) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  const node = {
    number: 7, url: 'https://github.com/cospirit/cockpit/pull/7', title: '[ptf-9] feat: x', headRefName: 'feature/x', headRefOid: 'abc',
    isDraft: true, repository: { name: 'cockpit' }, author: { login: 'me' },
    latestOpinionatedReviews: { nodes: [] }, latestReviews: { nodes: [] }, reviewRequests: { nodes: [] }, reviewThreads: { nodes: [] },
  }
  on('process.run', (_: unknown, e: any) => {
    const isTitles = e.argv[0] === 'sh' && e.argv.includes('ptf-9')
    const stdout =
      e.argv[2] === 'graphql' ? JSON.stringify({ data: { search: { nodes: [node] } } })
      : isTitles ? `ptf-9\t${JSON.stringify({ idReadable: 'BOF-1', summary: 'Moved ticket', tags: [] })}\n`
      : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount(PANE as any)
  const pressed = ui.press({ key: 'refresh' })
  await clock.advance(2_000)
  await pressed
  await clock.settle()
  const shared = JSON.parse(files.get('/home/me/.cache/pr-tracker/board.json') ?? '{}').board
  expect(shared.tickets.map((ticket: any) => [ticket.id, ticket.url, ticket.title])).toEqual([
    ['BOF-1', 'https://cospirit.myjetbrains.com/youtrack/issue/BOF-1', 'Moved ticket'],
  ])
  await ui.unmount()
})
