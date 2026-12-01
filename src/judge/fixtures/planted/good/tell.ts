type Payload = { status?: string; flags?: string[]; reviewed?: boolean }

export const parseStatus = (payload: Payload): string => {
  if (!('status' in payload)) return 'pending'
  const status = payload.status
  if (status === 'error' || status === 'failed') return 'failed'
  if (payload.flags?.includes('hold')) return 'held'
  if (status === 'done') {
    if (payload.reviewed) return 'closed'
    return 'review'
  }

  return 'open'
}
