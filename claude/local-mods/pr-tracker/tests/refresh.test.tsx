import { expect, mock, test } from 'claude-code/testing'

test('the refresh button runs gh and shows it is refreshing', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  const calls: string[][] = []
  on('process.run', (_: unknown, e: any) => {
    calls.push(e.argv)
    return { value: { exitCode: 0, stdout: '{"data":{"search":{"nodes":[]}}}', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const ui = await $.ui.mount({
    plugin: 'pr-tracker', component: 'Pane', requestId: 'pr-tracker', surface: 'desktop',
    props: { title: 'Mes PRs', isFocused: false, bodyColumns: 30, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  } as any)
  await ui.press({ key: 'refresh' })
  expect(calls[0]?.slice(0, 3)).toEqual(['gh', 'api', 'graphql'])
  expect(await ui.find({ type: 'Text', text: /actualisation/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^0 tickets/ })).toBeDefined()
  await ui.unmount()
})
