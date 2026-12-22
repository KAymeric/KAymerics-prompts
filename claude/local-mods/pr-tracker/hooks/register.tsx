import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Board, Pr, Status, Ticket } from '../types'

const PANE = 'pr-tracker'
const TITLE = 'Mes PRs'
const REFRESH_MS = 5 * 60 * 1000
const YOUTRACK = 'https://cospirit.myjetbrains.com/youtrack/issue/'
const SEARCH = 'is:pr is:open author:@me org:cospirit'

const REPO_SHORT: Record<string, string> = {
  'cospirit-api': 'api',
  'lc-spirit': 'lc',
  'ml-spirit': 'ml',
  cockpit: 'ptf',
  'back-office': 'bo',
}

const SENIORS = ['jbdz', 'jagagon', 'lotholf']

// Validated tickets with a PR not fully merged into preprod yet: to put there
const STAGING_COLOR = '#58a6ff'

const DOT_COLOR: Record<Status, string> = {
  ko: '#f85149',
  draft: '#8b949e',
  pending: '#f0883e',
  ok: '#3fb950',
}

// Panes take no Svg inside a Link, so the PR icon is a glyph
const PR_ICON = '⎇'
const PR_COLOR = '#3fb950'
// In the red section: changes requested on the PR; a Recette KO ticket's dot is pink
const PR_CHANGES_COLOR = '#f85149'
const RECETTE_KO_COLOR = '#f778ba'
const PR_COMMENTED_COLOR = '#f0883e'

const board = atom({ plugin: 'pr-tracker', key: 'board' } as const, { tickets: [] }, {
  shape: 'board-12',
})

// Sections in display order; only the red one starts unfolded
const SECTIONS: { status: Status; label: string }[] = [
  { status: 'ko', label: 'À corriger' },
  { status: 'pending', label: 'En cours' },
  { status: 'ok', label: 'Validées' },
  { status: 'draft', label: 'Brouillons' },
]

const expanded = atom({ plugin: 'pr-tracker', key: 'expanded' } as const, ['ko'] as Status[], {
  shape: 'expanded-1',
})

const QUERY = `query($q: String!) {
  search(query: $q, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number url title headRefName headRefOid isDraft repository { name } author { login }
        latestOpinionatedReviews(first: 50) { nodes { state submittedAt author { login } } }
        latestReviews(first: 50) { nodes { state submittedAt author { login } } }
        reviewRequests(first: 50) { nodes { requestedReviewer { ... on User { login } } } }
        reviewThreads(first: 100) { nodes { isResolved comments(last: 1) { nodes { createdAt } } } }
      }
    }
  }
}`

type Review = { state: string; submittedAt: string; author: { login: string } | null }

type SearchNode = {
  number: number
  url: string
  title: string
  headRefName: string
  headRefOid: string
  isDraft: boolean
  repository: { name: string }
  author: { login: string } | null
  latestOpinionatedReviews: { nodes: Review[] }
  latestReviews: { nodes: Review[] }
  reviewRequests: { nodes: { requestedReviewer: { login?: string } | null }[] }
  reviewThreads: { nodes: { isResolved: boolean; comments: { nodes: { createdAt: string }[] } }[] }
}

// The token is only ever read inline by the shell, never seen by the module
// Each answer on a line after the id asked for: a ticket moved to another
// project answers under its new id
const YOUTRACK_TITLES = `for id in "$@"; do
  body=$(curl -sf -m 10 -H "Authorization: Bearer $(cat "$HOME/.config/youtrack/token")" -H 'Accept: application/json' \\
    "https://cospirit.myjetbrains.com/youtrack/api/issues/$id?fields=idReadable,summary,tags(name)") &&
    printf '%s\\t%s\\n' "$id" "$body"
done`

// "[pml-1042] feat: ..." → "pml-1042"; "[lcspirit-1359/1360] ..." → "lcspirit-1359/1360"
function ticketIdOf(title: string): string | undefined {
  return /\[\s*([a-z]+-\d+(?:\/\d+)*|NOYT)\s*\]/i.exec(title)?.[1]
}

// Reviewers asked again for a review since their last one
function rerequested(node: SearchNode): Set<string | undefined> {
  return new Set(node.reviewRequests.nodes.map(request => request.requestedReviewer?.login))
}

// Comments and threads are settled by any approval that came after them
function lastApprovalAt(node: SearchNode): string {
  return node.latestOpinionatedReviews.nodes
    .filter(review => review.state === 'APPROVED')
    .reduce((latest, review) => (review.submittedAt > latest ? review.submittedAt : latest), '')
}

// A reviewer's change request stands until that same reviewer approves
// (their latest opinion) or is asked to review again
function changeRequesters(node: SearchNode): (string | undefined)[] {
  return node.latestOpinionatedReviews.nodes
    .filter(review => review.state === 'CHANGES_REQUESTED')
    .map(review => review.author?.login)
}

function hasChangesRequested(node: SearchNode): boolean {
  const asked = rerequested(node)

  return changeRequesters(node).some(login => !asked.has(login))
}

// Someone other than the author who only commented, never approving nor
// requesting changes, since the last approval
function commenters(node: SearchNode): (string | undefined)[] {
  const since = lastApprovalAt(node)
  const opinionated = new Set(node.latestOpinionatedReviews.nodes.map(review => review.author?.login))

  return node.latestReviews.nodes
    .filter(
      review =>
        review.state === 'COMMENTED' &&
        review.submittedAt > since &&
        review.author?.login !== node.author?.login &&
        !opinionated.has(review.author?.login),
    )
    .map(review => review.author?.login)
}

function isCommented(node: SearchNode): boolean {
  const asked = rerequested(node)

  return commenters(node).some(login => !asked.has(login))
}

// 2+ approvals, a lead dev among them
function hasEnoughApprovals(node: SearchNode): boolean {
  const approvers = node.latestOpinionatedReviews.nodes
    .filter(review => review.state === 'APPROVED')
    .map(review => review.author?.login.toLowerCase() ?? '')

  return approvers.length >= 2 && approvers.some(login => SENIORS.includes(login))
}

function prStatus(node: SearchNode): Status {
  if (hasChangesRequested(node)) return 'ko'
  if (node.isDraft) return 'draft'
  if (isCommented(node)) return 'ko'
  // Someone who blocked and was asked again: waiting on their new review
  if (changeRequesters(node).length > 0 || commenters(node).length > 0) return 'pending'
  const since = lastApprovalAt(node)
  const hasOpenThread = node.reviewThreads.nodes.some(
    thread => !thread.isResolved && (thread.comments.nodes[0]?.createdAt ?? '') > since,
  )

  return hasEnoughApprovals(node) && !hasOpenThread ? 'ok' : 'pending'
}

// When an approved PR got held back in En cours: the latest change request or
// comment of a re-requested reviewer, or open thread newer than the last approval
function blockedSince(node: SearchNode): string | undefined {
  const since = lastApprovalAt(node)
  const asked = rerequested(node)
  const blockers = new Set(commenters(node))
  const times = [
    ...node.latestOpinionatedReviews.nodes
      .filter(review => review.state === 'CHANGES_REQUESTED' && asked.has(review.author?.login))
      .map(review => review.submittedAt),
    ...node.latestReviews.nodes
      .filter(review => review.state === 'COMMENTED' && review.submittedAt > since && blockers.has(review.author?.login))
      .map(review => review.submittedAt),
    ...node.reviewThreads.nodes
      .filter(thread => !thread.isResolved)
      .map(thread => thread.comments.nodes[0]?.createdAt ?? '')
      .filter(at => at > since),
  ]

  return times.length > 0 ? times.sort().at(-1) : undefined
}

function ticketStatus(prs: Pr[], isKo: boolean): Status {
  if (isKo || prs.some(pr => pr.status === 'ko')) return 'ko'
  if (prs.some(pr => pr.status === 'draft')) return 'draft'

  return prs.every(pr => pr.status === 'ok') ? 'ok' : 'pending'
}

// "lcspirit-1359/1360" is read and linked as its first ticket
function issueId(id: string): string {
  return id.split('/')[0] ?? id
}

function groupByTicket(prs: Pr[]): Ticket[] {
  const tickets = new Map<string, Ticket>()
  for (const pr of prs) {
    const id = ticketIdOf(pr.title)
    const isLinked = id !== undefined && id.toUpperCase() !== 'NOYT'
    // A PR without a real ticket stays alone on its card, named by its title
    const key = isLinked ? id.toLowerCase() : `${pr.repo}#${pr.number}`
    const ticket = tickets.get(key) ?? {
      id: isLinked ? id : pr.branch,
      url: isLinked ? YOUTRACK + issueId(id) : undefined,
      title: pr.title.replace(/^\s*\[[^\]]*\]\s*/, '').trim(),
      status: pr.status,
      isKo: false,
      needsStaging: false,
      prs: [],
    }
    ticket.prs.push(pr)
    tickets.set(key, ticket)
  }

  return [...tickets.values()]
}

// My tickets tagged Recette KO, lowercased: their PRs are often merged already,
// so they would not show among the open ones
const YOUTRACK_RECETTE_KO = `curl -sf -m 10 -G -H "Authorization: Bearer $(cat "$HOME/.config/youtrack/token")" -H 'Accept: application/json' \\
  --data-urlencode 'query=tag: {Recette KO} Assignee: me' --data-urlencode 'fields=idReadable' --data-urlencode '$top=100' \\
  https://cospirit.myjetbrains.com/youtrack/api/issues`

async function recetteKoIds($: EngineInterface): Promise<string[]> {
  const run = await $.process.run(['sh', '-c', YOUTRACK_RECETTE_KO])
  try {
    return (JSON.parse(run.stdout) as { idReadable: string }[]).map(issue => issue.idReadable.toLowerCase())
  } catch {
    return []
  }
}

async function searchPrs($: EngineInterface, search: string): Promise<SearchNode[]> {
  const run = await $.process.run(['gh', 'api', 'graphql', '-f', `query=${QUERY}`, '-f', `q=${search}`], {
    timeoutMs: 30_000,
  })
  if (run.exitCode !== 0) throw new Error(run.stderr.trim() || `gh exited ${run.exitCode}`)

  return JSON.parse(run.stdout).data.search.nodes
}

async function fetchBoard($: EngineInterface): Promise<Board> {
  const fetchedAt = await $.clock.now()
  let nodes: SearchNode[]
  try {
    nodes = await searchPrs($, SEARCH)
  } catch (error) {
    return { tickets: [], fetchedAt, error: String(error) }
  }
  // Recette KO tickets without an open PR: their PRs in any state, or a card with none
  const openIds = new Set(nodes.map(node => ticketIdOf(node.title)?.toLowerCase()).filter(Boolean))
  const koWithoutOpenPr = (await recetteKoIds($)).filter(id => !openIds.has(id))
  for (const id of koWithoutOpenPr) {
    const found = await searchPrs($, `is:pr author:@me org:cospirit "${id}" in:title`).catch(() => [])
    nodes.push(...found.filter(node => ticketIdOf(node.title ?? '')?.toLowerCase() === id))
  }
  const prs = nodes
    .filter(node => node.number !== undefined)
    .map(node => ({
      repo: node.repository.name,
      number: node.number,
      url: node.url,
      title: node.title,
      branch: node.headRefName,
      sha: node.headRefOid,
      status: prStatus(node),
      hasChangesRequested: hasChangesRequested(node),
      hasEnoughApprovals: hasEnoughApprovals(node),
      needsStaging: false,
      blockedSince: prStatus(node) === 'pending' && hasEnoughApprovals(node) ? blockedSince(node) : undefined,
    }))

  const tickets = groupByTicket(prs)
  const shown = new Set(tickets.map(ticket => issueId(ticket.id).toLowerCase()))
  for (const id of koWithoutOpenPr.filter(id => !shown.has(id))) {
    tickets.push({ id, url: YOUTRACK + id, title: id, status: 'ko', isKo: true, needsStaging: false, prs: [] })
  }
  const issues = await fetchIssues($, tickets)
  const withStatus = tickets.map(ticket => {
    const issue = issues.get(issueId(ticket.id).toLowerCase())

    // A ticket moved to another project shows under its new id
    const isMoved = issue !== undefined && !ticket.id.includes('/') && issue.id.toLowerCase() !== ticket.id.toLowerCase()

    return {
      ...ticket,
      id: isMoved ? issue.id : ticket.id,
      url: isMoved ? YOUTRACK + issue.id : ticket.url,
      title: issue?.title ?? ticket.title,
      status: ticketStatus(ticket.prs, issue?.isKo ?? false),
      isKo: issue?.isKo ?? false,
    }
  })
  // The Recette KO search answers new ids: drop its empty card for a moved ticket already shown
  const withPrs = new Set(withStatus.filter(ticket => ticket.prs.length > 0).map(ticket => ticket.id.toLowerCase()))
  withStatus.splice(
    0,
    withStatus.length,
    ...withStatus.filter(ticket => ticket.prs.length > 0 || !withPrs.has(ticket.id.toLowerCase())),
  )
  // A ticket held back only by reviews older than its last arrival in preprod counts as validated
  const heldBack = withStatus.filter(
    ticket => ticket.status === 'pending' && ticket.prs.every(pr => pr.status === 'ok' || pr.blockedSince !== undefined),
  )
  const fixed = await prsFixedInPreprod($, heldBack.flatMap(ticket => ticket.prs))
  for (const ticket of heldBack) {
    if (!ticket.prs.every(pr => pr.status === 'ok' || fixed.has(pr.url))) continue
    ticket.prs = ticket.prs.map(pr => (fixed.has(pr.url) ? { ...pr, status: 'ok' } : pr))
    ticket.status = ticketStatus(ticket.prs, ticket.isKo)
  }
  const notInPreprod = await prsNotInPreprod($, withStatus.filter(ticket => ticket.status === 'ok'))

  return {
    tickets: withStatus.map(ticket => {
      const prs = ticket.prs.map(pr => ({ ...pr, needsStaging: notInPreprod.has(pr.url) }))

      return { ...ticket, prs, needsStaging: prs.some(pr => pr.needsStaging) }
    }),
    fetchedAt,
  }
}

// lc-spirit goes to preprod through its latest release branch, the others through preprod
async function preprodBranch($: EngineInterface, repo: string): Promise<string | undefined> {
  if (repo !== 'lc-spirit') return 'preprod'
  const run = await $.process.run(['gh', 'api', `repos/cospirit/${repo}/git/matching-refs/heads/release/`, '--jq', '.[].ref'])
  const releases = run.stdout
    .split('\n')
    .filter(Boolean)
    .map(ref => ref.replace('refs/heads/', ''))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

  return releases.at(-1)
}

// A commit keeps its message and author date through a rebase or a
// cherry-pick, never its hash: that pair is what is looked for in preprod
const COMMIT_KEY = '"\\(.commit.author.date)\\t\\(.commit.message | split("\\n")[0])"'

function lines(text: string): string[] {
  return text.split('\n').filter(Boolean)
}

// Commits of the PR the preprod branch lacks by hash, merge commits aside
async function commitsAhead($: EngineInterface, pr: Pr, base: string): Promise<string[] | undefined> {
  const run = await $.process.run([
    'gh', 'api', `repos/cospirit/${pr.repo}/compare/${base}...${pr.sha}`,
    '--jq', `.commits[] | select((.parents | length) == 1) | ${COMMIT_KEY}`,
  ])

  return run.exitCode === 0 ? lines(run.stdout) : undefined
}

async function preprodCommits($: EngineInterface, repo: string, base: string, since: string): Promise<Set<string>> {
  const run = await $.process.run(
    ['gh', 'api', '--paginate', `repos/cospirit/${repo}/commits?sha=${base}&since=${since}&per_page=100`, '--jq', `.[] | ${COMMIT_KEY}`],
    { timeoutMs: 120_000 },
  )

  return new Set(lines(run.stdout))
}

// Every commit of the PR (merge commits aside), as COMMIT_KEY
async function prCommits($: EngineInterface, pr: Pr): Promise<Set<string>> {
  const run = await $.process.run([
    'gh', 'api', '--paginate', `repos/cospirit/${pr.repo}/pulls/${pr.number}/commits?per_page=100`,
    '--jq', `.[] | select((.parents | length) == 1) | ${COMMIT_KEY}`,
  ])

  return new Set(run.exitCode === 0 ? lines(run.stdout) : [])
}

// Whether the PR reached preprod after `since`: its branch merged in, or one
// of its commits copied in (cherry-pick, rebase), by a preprod commit made since
async function reachedPreprodSince($: EngineInterface, pr: Pr, base: string, since: string): Promise<boolean> {
  const run = await $.process.run(
    [
      'gh', 'api', '--paginate', `repos/cospirit/${pr.repo}/commits?sha=${base}&since=${since}&per_page=100`,
      '--jq', `.[] | "\\(.parents | length)\\t\\(.commit.message | split("\\n")[0])\\t" + ${COMMIT_KEY}`,
    ],
    { timeoutMs: 120_000 },
  )
  if (run.exitCode !== 0) return false
  const own = await prCommits($, pr)

  return lines(run.stdout).some(line => {
    const [parents = '', subject = '', ...key] = line.split('\t')
    if (parents !== '1') return subject.includes(`${pr.branch}'`)

    return own.has(key.join('\t'))
  })
}

// URLs of the held-back PRs that reached preprod after what holds them back
async function prsFixedInPreprod($: EngineInterface, prs: Pr[]): Promise<Set<string>> {
  const fixed = new Set<string>()
  for (const pr of prs) {
    if (pr.blockedSince === undefined) continue
    const base = await preprodBranch($, pr.repo)
    if (base && (await reachedPreprodSince($, pr, base, pr.blockedSince))) fixed.add(pr.url)
  }

  return fixed
}

// URLs of the PRs with a commit preprod has under no hash; a PR the
// comparison fails for is left out rather than flagged
async function prsNotInPreprod($: EngineInterface, tickets: Ticket[]): Promise<Set<string>> {
  const prs = tickets.flatMap(ticket => ticket.prs)
  const missing = new Set<string>()
  for (const repo of new Set(prs.map(pr => pr.repo))) {
    const base = await preprodBranch($, repo)
    if (!base) continue
    const ofRepo = prs.filter(pr => pr.repo === repo)
    const ahead = await Promise.all(ofRepo.map(pr => commitsAhead($, pr, base)))
    const keys = ahead.flat().filter((key): key is string => key !== undefined)
    if (keys.length === 0) continue
    // Rebased or cherry-picked commits are committed after they were authored
    const since = keys.map(key => key.split('\t')[0] ?? '').sort()[0] ?? ''
    const inPreprod = await preprodCommits($, repo, base, since)
    ofRepo.forEach((pr, index) => {
      if (ahead[index]?.some(key => !inPreprod.has(key))) missing.add(pr.url)
    })
  }

  return missing
}

type Issue = { id: string; title: string; isKo: boolean }

// YouTrack current id, summary and Recette KO tag by the lowercased id asked
// for; a ticket it cannot read keeps its PR title and is not KO
async function fetchIssues($: EngineInterface, tickets: Ticket[]): Promise<Map<string, Issue>> {
  const ids = tickets.filter(ticket => ticket.url).map(ticket => issueId(ticket.id))
  const issues = new Map<string, Issue>()
  if (ids.length === 0) return issues
  const run = await $.process.run(['sh', '-c', YOUTRACK_TITLES, 'sh', ...ids], { timeoutMs: 60_000 })
  for (const line of run.stdout.split('\n')) {
    try {
      const asked = line.slice(0, line.indexOf('\t'))
      const issue = JSON.parse(line.slice(line.indexOf('\t') + 1))
      if (!asked || !issue.idReadable) continue
      const tags: { name: string }[] = issue.tags ?? []
      issues.set(asked.toLowerCase(), {
        id: issue.idReadable,
        title: issue.summary,
        isKo: tags.some(tag => tag.name.toLowerCase() === 'recette ko'),
      })
    } catch {
      // a blank or cut line
    }
  }

  return issues
}

// Pushed to the phone through Remote Control; skipped by the engine while the
// person is at the desktop
async function notifyNewToFix($: EngineInterface, before: Board, after: Board): Promise<void> {
  if (before.fetchedAt === undefined) return
  const known = new Set(before.tickets.filter(ticket => ticket.status === 'ko').map(ticket => ticket.id))
  const added = after.tickets.filter(ticket => ticket.status === 'ko' && !known.has(ticket.id))
  if (added.length === 0) return
  const message = `À corriger : ${added.map(ticket => `${ticket.id} ${ticket.title}`).join(' · ')}`.slice(0, 200)
  await $.tool.call({ tool: 'PushNotification', message, status: 'proactive' }).catch(() => undefined)
}

// Every open conversation runs this mod: they share one board in a file, and
// only the one that claims a refresh there runs it and notifies; the others
// read the file on each tick
const TICK_MS = 20_000
const SHARED_SHAPE = 'board-12'
// A refresh left marked by a closed session stops blocking after this
const STALE_REFRESH_MS = 2 * 60 * 1000

// This conversation's id in the shared file: kept in $.state so a hot reload
// keeps it, and knows a claim of its own that no refresh of this module runs
// was cut short by the reload
const session = atom({ plugin: 'pr-tracker', key: 'session' } as const, '', { shape: 'session-1' })
let isRefreshing = false

async function sessionId($: EngineInterface): Promise<string> {
  const id = await read($, session)
  if (id !== '') return id
  const fresh = crypto.randomUUID()
  await update($, session, previous => (previous === '' ? fresh : previous))

  return read($, session)
}
// Time for a concurrent claim to land before checking whose it is
const CLAIM_SETTLE_MS = 1500

async function sharedDir($: EngineInterface): Promise<string> {
  return `${(await $.env.get('HOME')) ?? '/tmp'}/.cache/pr-tracker`
}

async function readShared($: EngineInterface): Promise<Board | undefined> {
  try {
    const path = `${await sharedDir($)}/board.json`
    if (!(await $.fs.exists(path))) return undefined
    const file = JSON.parse(String(await $.fs.read(path)))

    // A board an older version of the mod wrote is ignored
    return file.shape === SHARED_SHAPE ? file.board : undefined
  } catch {
    // Read while another session was writing it
    return undefined
  }
}

async function writeShared($: EngineInterface, shared: Board): Promise<void> {
  const dir = await sharedDir($)
  await $.process.run(['mkdir', '-p', dir])
  await $.fs.write(`${dir}/board.json`, JSON.stringify({ shape: SHARED_SHAPE, board: shared }))
}

async function syncFromShared($: EngineInterface): Promise<Board | undefined> {
  const shared = await readShared($)
  if (shared === undefined) return undefined
  const local = await read($, board)
  if (JSON.stringify(local) !== JSON.stringify(shared)) await update($, board, () => shared)

  return shared
}

// Runs a refresh unless another session runs one, or, when not forced, the
// shared board is younger than REFRESH_MS
async function refresh($: EngineInterface, isForced: boolean): Promise<void> {
  if (isRefreshing) return
  const me = await sessionId($)
  const now = await $.clock.now()
  const before = (await readShared($)) ?? (await read($, board))
  const isOwnDeadClaim = before.refresher === me
  const isRunningElsewhere =
    before.refreshingSince !== undefined && now - before.refreshingSince < STALE_REFRESH_MS && !isOwnDeadClaim
  if (isRunningElsewhere) return
  if (!isForced && before.fetchedAt !== undefined && now - before.fetchedAt < REFRESH_MS) return
  isRefreshing = true
  try {
    await writeShared($, { ...before, refreshingSince: now, refresher: me })
    await $.clock.sleep(CLAIM_SETTLE_MS)
    const claimed = await readShared($)
    if (claimed !== undefined && claimed.refresher !== me) return
    await syncFromShared($)
    await runRefresh($, before)
  } finally {
    isRefreshing = false
  }
}

async function runRefresh($: EngineInterface, before: Board): Promise<void> {
  let after: Board
  try {
    const fresh = await fetchBoard($)
    if (!fresh.error) void notifyNewToFix($, before, fresh)
    // Keep the last good list on a failed fetch, with the error beside it
    after = fresh.error ? { tickets: before.tickets, error: fresh.error, fetchedAt: fresh.fetchedAt } : fresh
  } catch (error) {
    after = { tickets: before.tickets, fetchedAt: before.fetchedAt, error: String(error) }
  }
  await writeShared($, after)
  await syncFromShared($)
}

// A conversation closed mid-refresh hands it back at once
async function releaseClaim($: EngineInterface): Promise<void> {
  const shared = await readShared($)
  if (shared?.refresher !== (await sessionId($)) || shared.refreshingSince === undefined) return
  await writeShared($, { ...shared, refreshingSince: undefined, refresher: undefined })
}

async function tick($: EngineInterface): Promise<void> {
  await syncFromShared($)
  await refresh($, false)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({ name: 'prs', description: 'Ouvre le panneau de suivi de mes PRs' })
    void $.ui.open({ id: PANE, title: TITLE })
    void tick($)
    $.clock.every(TICK_MS, () => void tick($))

    return started
  })

  on('session.end', async ($, e, next) => {
    await releaseClaim($).catch(() => undefined)

    return next(e)
  })

  on('command.run', { command: 'prs' }, async $ => {
    await $.ui.open({ id: PANE, title: TITLE })
    void tick($)

    return { text: 'Panneau des PRs ouvert.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { tickets, fetchedAt, error, refreshingSince } = await read($, board)
    const unfolded = await read($, expanded)
    const { Box, Text, Link, Button } = $.ui.resolve(e)
    // The title shows once the pane takes a third of the window
    const windowColumns = e.viewport?.columns ?? 150
    const isWide = e.props.bodyColumns >= windowColumns / 3

    const prColor = (ticket: Ticket, pr: Pr) => {
      if (ticket.status === 'ok' && pr.needsStaging) return STAGING_COLOR
      // En cours: orange while the PR still lacks its approvals, whatever else waits
      if (ticket.status === 'pending') return pr.hasEnoughApprovals ? PR_COLOR : PR_COMMENTED_COLOR
      if (ticket.status !== 'ko') return PR_COLOR
      if (pr.status === 'ko') return pr.hasChangesRequested ? PR_CHANGES_COLOR : PR_COMMENTED_COLOR

      return PR_COLOR
    }

    const dotColor = (ticket: Ticket) => {
      if (ticket.isKo) return RECETTE_KO_COLOR
      if (ticket.status === 'ok' && ticket.needsStaging) return STAGING_COLOR

      return DOT_COLOR[ticket.status]
    }

    const prLink = (ticket: Ticket, pr: Pr) => (
      <Link href={pr.url}>
        <Text color={prColor(ticket, pr)} bold>
          {PR_ICON}
        </Text>
      </Link>
    )

    const card = (ticket: Ticket) => (
      <Box
        key={`card:${ticket.prs.map(pr => `${pr.repo}#${pr.number}`).join(',')}`}
        flexDirection="row"
        alignItems="center"
        gap={1}
        paddingX={1}
        borderStyle="round"
        borderDimColor
      >
        <Text color={dotColor(ticket)}>●</Text>
        <Box flexDirection="row" gap={1} flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
          <Box flexShrink={isWide ? 0 : 1} minWidth={0} overflow="hidden">
            {ticket.url ? (
              <Link href={ticket.url}>
                <Text wrap="truncate-end">{ticket.id}</Text>
              </Link>
            ) : (
              <Text wrap="truncate-end">{ticket.id}</Text>
            )}
          </Box>
          {isWide && (
            <Box flexShrink={1} minWidth={0} overflow="hidden">
              <Text dimColor wrap="truncate-end">
                {ticket.title}
              </Text>
            </Box>
          )}
        </Box>
        <Box flexDirection="row" alignItems="flex-end" gap={1} flexShrink={0}>
          {ticket.prs.map(pr => (
            <Box flexDirection="column" alignItems="center">
              <Text size="caption" dimColor>
                {REPO_SHORT[pr.repo] ?? pr.repo}
              </Text>
              {prLink(ticket, pr)}
            </Box>
          ))}
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" alignItems="center" justifyContent="space-between">
          <Text dimColor size="caption">
            {fetchedAt === undefined
              ? 'Chargement…'
              : `${tickets.length} tickets · ${new Date(fetchedAt).toLocaleTimeString('fr-FR')}`}
            {refreshingSince !== undefined && fetchedAt !== undefined ? ' · actualisation…' : ''}
          </Text>
          <Button key="refresh" plain dimColor={refreshingSince === undefined} onPress={() => void refresh($, true)}>
            ↻
          </Button>
        </Box>
        {error && <Text color="error">{error}</Text>}
        {SECTIONS.map(({ status, label }) => {
          const inSection = tickets
            .filter(ticket => ticket.status === status)
            // Validated tickets to put in staging come first
            .sort((a, b) => Number(b.needsStaging) - Number(a.needsStaging))
          const toStage = status === 'ok' ? inSection.filter(ticket => ticket.needsStaging).length : 0
          if (inSection.length === 0) return null
          const isOpen = unfolded.includes(status)
          const toggle = () =>
            void update($, expanded, list =>
              list.includes(status) ? list.filter(one => one !== status) : [...list, status],
            )

          return (
            <Box flexDirection="column" gap={0}>
              <Button key={`section:${status}`} plain onPress={toggle}>
                <Text color={DOT_COLOR[status]}>{isOpen ? '▾' : '▸'}</Text> {label}{' '}
                <Text dimColor>({inSection.length})</Text>
                {toStage > 0 && <Text color={STAGING_COLOR}> ({toStage})</Text>}
              </Button>
              {isOpen && inSection.map(card)}
            </Box>
          )
        })}
      </Box>
    )
  })
}
