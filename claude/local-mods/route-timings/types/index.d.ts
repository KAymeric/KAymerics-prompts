export type RouteTiming = {
  method: string
  host: string
  route: string
  count: number
  avgMs: number
  p10Ms: number
  p95Ms: number
  maxMs: number
  errors: number
  last: string
}

export type Search = {
  query: string
  isLoading: boolean
  error?: string
  results: RouteTiming[]
  searchedAt?: string
}

declare module 'claude-code' {
  interface PluginState {
    'route-timings': { search: Shaped<Search> }
  }
}
