import { expect, test } from 'claude-code/testing'

const pane = (bodyColumns: number) =>
  ({
    plugin: 'pr-tracker',
    component: 'Pane',
    requestId: 'pr-tracker',
    viewport: { columns: 150, rows: 40 },
    props: {
      title: 'Mes PRs',
      isFocused: false,
      bodyColumns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 30 },
      view: {},
    },
  }) as const

const TICKETS = [
  {
    id: 'pml-1129',
    url: 'https://cospirit.myjetbrains.com/youtrack/issue/pml-1129',
    title: 'Ajout contact prestataire',
    status: 'ko',
    isKo: true,
    needsStaging: false,
    prs: [
      { repo: 'ml-spirit', number: 329, url: 'https://github.com/cospirit/ml-spirit/pull/329', title: '[pml-1129] a', branch: 'feature/provider-contacts', sha: 'a', status: 'ko', hasChangesRequested: true, hasEnoughApprovals: false, needsStaging: false },
      { repo: 'cospirit-api', number: 1112, url: 'https://github.com/cospirit/cospirit-api/pull/1112', title: '[pml-1129] b', branch: 'feature/provider-contacts', sha: 'a', status: 'ko', hasChangesRequested: false, hasEnoughApprovals: true, needsStaging: false },
      { repo: 'cockpit', number: 700, url: 'https://github.com/cospirit/cockpit/pull/700', title: '[pml-1129] c', branch: 'feature/provider-contacts', sha: 'a', status: 'ok', hasChangesRequested: false, hasEnoughApprovals: true, needsStaging: false },
    ],
  },
  {
    id: 'bugfix/sort-children',
    title: 'fix: sort request children',
    status: 'draft',
    isKo: false,
    needsStaging: false,
    prs: [{ repo: 'cospirit-api', number: 1120, url: 'https://github.com/cospirit/cospirit-api/pull/1120', title: '[NOYT] fix: sort request children', branch: 'bugfix/sort-children', sha: 'b', status: 'draft', hasChangesRequested: false, hasEnoughApprovals: true, needsStaging: false }],
  },
]

const seed = (on: any, open: string[] = ['ko', 'pending', 'ok', 'draft']) =>
  on('state.get', (_: unknown, e: any) =>
    e.key === 'expanded'
      ? { value: { value: { shape: 'expanded-1', value: open }, version: 1 } }
      : { value: { value: { shape: 'board-11', value: { tickets: TICKETS, fetchedAt: 0 } }, version: 1 } },
  )

test('narrow pane: ids, branch for a PR without ticket, repo labels on every PR, no title', async ($, on) => {
  seed(on)
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...pane(30), surface })
    expect(await ui.find({ type: 'Text', text: /^pml-1129$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^bugfix\/sort-children$/ })).toBeDefined()
    // One label per PR, the lone PR of a card included
    expect(await ui.findAll({ type: 'Text', text: /^(ml|api|ptf)$/ })).toHaveLength(4)
    expect(await ui.find({ type: 'Text', text: /Ajout contact/ })).toBeUndefined()
    await ui.unmount()
  }
})

test('pane over a third of the window shows the titles', async ($, on) => {
  seed(on)
  const ui = await $.ui.mount({ ...pane(60), surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^Ajout contact prestataire$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^fix: sort request children$/ })).toBeDefined()
  await ui.unmount()
})

test('the dot takes the ticket status color', async ($, on) => {
  seed(on)
  const ui = await $.ui.mount({ ...pane(30), surface: 'desktop' })
  const dots = await ui.findAll({ type: 'Text', text: /^●$/ })
  expect(dots.map((dot: any) => dot.props.color)).toEqual(['#f778ba', '#8b949e'])
  await ui.unmount()
})

test('sections in order, only the unfolded ones show their cards', async ($, on) => {
  seed(on, ['ko'])
  const ui = await $.ui.mount({ ...pane(30), surface: 'desktop' })
  const headers = await ui.findAll({ type: 'Button' })
  expect(headers.map((header: any) => header.key).filter((key: string) => key.startsWith('section:'))).toEqual(['section:ko', 'section:draft'])
  expect(await ui.find({ type: 'Text', text: /^pml-1129$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^bugfix\/sort-children$/ })).toBeUndefined()
  await ui.unmount()
})

test('red section: PR icon red on changes requested, orange on comments, dot pink on Recette KO', async ($, on) => {
  seed(on)
  const ui = await $.ui.mount({ ...pane(30), surface: 'desktop' })
  const icons = await ui.findAll({ type: 'Text', text: /^⎇$/ })
  expect(icons.map((icon: any) => icon.props.color)).toEqual(['#f85149', '#f0883e', '#3fb950', '#3fb950'])
  await ui.unmount()
})

test('validated tickets to put in staging: blue dot, first, counted in blue', async ($, on) => {
  const ok = (id: string, needsStaging: boolean) => ({
    id, url: `https://cospirit.myjetbrains.com/youtrack/issue/${id}`, title: id, status: 'ok', isKo: false, needsStaging,
    prs: [{ repo: 'cockpit', number: 1, url: 'https://github.com/cospirit/cockpit/pull/1', title: '', branch: 'b', sha: 'c', status: 'ok', hasChangesRequested: false, hasEnoughApprovals: true, needsStaging }],
  })
  on('state.get', (_: unknown, e: any) =>
    e.key === 'expanded'
      ? { value: { value: { shape: 'expanded-1', value: ['ok'] }, version: 1 } }
      : { value: { value: { shape: 'board-11', value: { tickets: [ok('BOF-1', false), ok('BOF-2', true)], fetchedAt: 0 } }, version: 1 } },
  )
  const ui = await $.ui.mount({ ...pane(30), surface: 'desktop' })
  const ids = await ui.findAll({ type: 'Text', text: /^BOF-/ })
  expect(ids.map((id: any) => id.text)).toEqual(['BOF-2', 'BOF-1'])
  const dots = await ui.findAll({ type: 'Text', text: /^●$/ })
  expect(dots.map((dot: any) => dot.props.color)).toEqual(['#58a6ff', '#3fb950'])
  const icons = await ui.findAll({ type: 'Text', text: /^⎇$/ })
  expect(icons.map((icon: any) => icon.props.color)).toEqual(['#58a6ff', '#3fb950'])
  expect((await ui.find({ type: 'Text', text: /^ \(1\)$/ }))?.props.color).toBe('#58a6ff')
  await ui.unmount()
})

test('En cours: PR icon orange until 2 approvals with a lead, green otherwise', async ($, on) => {
  const pr = (number: number, hasEnoughApprovals: boolean) => ({
    repo: 'cockpit', number, url: `https://github.com/cospirit/cockpit/pull/${number}`, title: '', branch: 'b', sha: 's',
    status: 'pending', hasChangesRequested: false, hasEnoughApprovals, needsStaging: false,
  })
  const ticket = {
    id: 'ptf-1', url: 'https://cospirit.myjetbrains.com/youtrack/issue/ptf-1', title: 'ptf-1', status: 'pending', isKo: false, needsStaging: false,
    prs: [pr(1, false), pr(2, true)],
  }
  on('state.get', (_: unknown, e: any) =>
    e.key === 'expanded'
      ? { value: { value: { shape: 'expanded-1', value: ['pending'] }, version: 1 } }
      : { value: { value: { shape: 'board-11', value: { tickets: [ticket], fetchedAt: 0 } }, version: 1 } },
  )
  const ui = await $.ui.mount({ ...pane(30), surface: 'desktop' })
  const icons = await ui.findAll({ type: 'Text', text: /^⎇$/ })
  expect(icons.map((icon: any) => icon.props.color)).toEqual(['#f0883e', '#3fb950'])
  await ui.unmount()
})
