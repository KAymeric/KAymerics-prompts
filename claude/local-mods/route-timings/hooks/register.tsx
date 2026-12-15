import { atom, read, update } from 'claude-code'
import type { Engine, Register } from 'claude-code'

import type { RouteTiming, Search } from '../types'

const PANE = 'route-timings'
const TITLE = 'Temps des routes'
const ACCESS_LOG = '/home/aymeric/PhpstormProjects/dev-stack/docker/reverse-proxy/logs/access.log'

const search = atom(
  { plugin: 'route-timings', key: 'search' } as const,
  { query: '', isLoading: false, results: [] } as Search,
  { shape: 'search-3' },
)

function ms(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
}

function colorOf(avgMs: number): string {
  if (avgMs >= 1000) return 'error'
  if (avgMs >= 300) return 'warning'
  return 'success'
}

async function runSearch($: Engine, query: string) {
  await update($, search, s => ({ ...s, query, isLoading: true, error: undefined }))
  try {
    const { exitCode, stdout, stderr } = await $.process.run(
      ['python3', '-I', `${$.plugin.root}/hooks/aggregate.py`, ACCESS_LOG, query],
      { timeoutMs: 60_000 },
    )
    if (exitCode !== 0) {
      throw new Error(stderr.trim().split('\n').pop() || `exit ${exitCode}`)
    }
    const results = JSON.parse(stdout) as RouteTiming[]
    await update($, search, s => ({
      ...s,
      isLoading: false,
      results,
      searchedAt: new Date().toLocaleTimeString('fr-FR'),
    }))
  } catch (error) {
    await update($, search, s => ({ ...s, isLoading: false, error: String(error), results: [] }))
  }
}

async function clearLog($: Engine) {
  const { query } = await read($, search)
  // The file belongs to root: truncate it from inside the Traefik container
  const { exitCode, stderr } = await $.process.run([
    'docker',
    'exec',
    'reverse-proxy',
    'truncate',
    '-s',
    '0',
    '/logs/access.log',
  ])
  if (exitCode !== 0) {
    await update($, search, s => ({ ...s, error: stderr.trim() || `exit ${exitCode}` }))

    return
  }
  $.ui.toast('Log Traefik vidé.')
  await runSearch($, query)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'route-timings',
      description: 'Rechercher une route et voir son temps de réponse moyen (logs Traefik)',
    })

    return next(e)
  })

  on('command.run', { command: 'route-timings' }, async ($, e) => {
    await $.ui.open({ id: PANE, title: TITLE })
    const query = e.args.trim() || (await read($, search)).query
    void runSearch($, query)

    return { text: 'Pane « Temps des routes » ouvert.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Input, Button } = $.ui.resolve(e)
    const state = await read($, search)

    return (
      <Box flexDirection="column" gap={1}>
        <Input
          key="query"
          label="Route"
          placeholder="ex. phoenix-grouptracking, GET api.cospirit"
          value={state.query}
          submitLabel="chercher"
          autoFocus
          onSubmit={value => void runSearch($, value)}
        />
        <Box flexDirection="row" gap={1} alignItems="center">
          <Button key="refresh" onPress={() => void runSearch($, state.query)}>
            Rafraîchir
          </Button>
          <Button key="clear" onPress={() => void clearLog($)}>
            Vider le log
          </Button>
          <Text dimColor>
            {state.isLoading
              ? 'Calcul…'
              : state.searchedAt
                ? `${state.results.length} route(s) · ${state.searchedAt}`
                : ''}
          </Text>
        </Box>
        {state.error && <Text color="error">{state.error}</Text>}
        {!state.isLoading && !state.error && state.searchedAt && state.results.length === 0 && (
          <Text dimColor>Aucune requête trouvée dans les logs Traefik.</Text>
        )}
        {state.results.map(one => (
          <Box key={`${one.method} ${one.host}${one.route}`} flexDirection="column">
            <Text>
              <Text bold>{one.method}</Text> <Text dimColor>{one.host}</Text>
              {one.route}
            </Text>
            <Text tabular>
              <Text color={colorOf(one.avgMs)} bold>
                moy. {ms(one.avgMs)}
              </Text>
              <Text dimColor>
                {' '}
                · p10 {ms(one.p10Ms)} · p95 {ms(one.p95Ms)} · max {ms(one.maxMs)} · {one.count} appel(s)
                {one.errors > 0 ? ` · ${one.errors} erreur(s) 5xx` : ''}
              </Text>
            </Text>
          </Box>
        ))}
      </Box>
    )
  })
}
