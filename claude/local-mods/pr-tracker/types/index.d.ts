export type Status = 'ko' | 'draft' | 'pending' | 'ok'

export type Pr = { repo: string; number: number; url: string; title: string; branch: string; sha: string; status: Status; hasChangesRequested: boolean; hasEnoughApprovals: boolean; needsStaging: boolean; blockedSince?: string }

export type Ticket = { id: string; url?: string; title: string; status: Status; isKo: boolean; needsStaging: boolean; prs: Pr[] }

export type Board = { tickets: Ticket[]; fetchedAt?: number; error?: string; refreshingSince?: number; refresher?: string }

declare module 'claude-code' {
  interface PluginState {
    'pr-tracker': { board: Shaped<Board>; expanded: Shaped<Status[]>; session: Shaped<string> }
  }
}
