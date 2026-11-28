/** Talks to /api/admin/brokers (a Pages Function). Every call carries the admin secret, which is only kept for the tab. */

const SECRET_KEY = 'findhouse_admin_secret'
const URL = '/api/admin/brokers'

/** A broker's activity since migration 023. "Quick deletes" are listings deleted within 24 hours of being created. */
export interface AdminBrokerStats {
  listingsCreated: number
  fromWhatsapp: number
  fromDashboard: number
  listings7d: number
  listings30d: number
  liveListings: number
  /** WhatsApp listings the broker changed in the dashboard at least once. */
  whatsappEdited: number
  /** Dashboard edits to WhatsApp listings. */
  edits: number
  deleted: number
  quickDeletes: number
  lastSubmissionAt: string | null
  /** What they change most often, most first (up to five). */
  topFields: Array<{ field: string; count: number }>
  /** Total size of the photos and of the videos on their listings now. */
  photoBytes: number
  videoBytes: number
}

const NO_STATS: AdminBrokerStats = {
  listingsCreated: 0, fromWhatsapp: 0, fromDashboard: 0, listings7d: 0, listings30d: 0, liveListings: 0,
  whatsappEdited: 0, edits: 0, deleted: 0, quickDeletes: 0, lastSubmissionAt: null, topFields: [],
  photoBytes: 0, videoBytes: 0,
}

export interface AdminBroker {
  id: string
  phone: string
  name: string | null
  subdomain: string | null
  status: string
  plan: string
  createdAt: string
  registered: boolean
  stats: AdminBrokerStats
}

export interface AdminListing {
  id: string
  title: string
  source: 'whatsapp' | 'dashboard'
  /** available, rented, sold, or deleted. */
  status: string
  createdAt: string
  deletedAt: string | null
  photos: number
  videos: number
  edits: number
  editedFields: string[]
  photoBytes: number
  videoBytes: number
}

export class AdminError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'AdminError'
  }
}

export const adminSecret = {
  get: () => sessionStorage.getItem(SECRET_KEY),
  set: (secret: string) => sessionStorage.setItem(SECRET_KEY, secret),
  clear: () => sessionStorage.removeItem(SECRET_KEY),
}

async function call<T>(init: RequestInit = {}, query = ''): Promise<T> {
  const secret = adminSecret.get()
  let res: Response
  try {
    res = await fetch(`${URL}${query}`, {
      ...init,
      headers: { ...init.headers, 'Content-Type': 'application/json', Authorization: `Bearer ${secret ?? ''}` },
    })
  } catch {
    throw new AdminError('Couldn’t reach FindHouse. Check your connection.', 0)
  }
  const body = (await res.json().catch(() => null)) as ({ error?: string } & T) | null
  // The Vite dev server doesn't run Pages Functions: it answers /api with the app's HTML.
  if (!body) {
    throw new AdminError(res.ok
      ? 'The admin API isn’t running here. Open /admin on findhouse.in, or start the site with Cloudflare Pages (wrangler pages dev).'
      : `Something went wrong (${res.status}).`, res.status)
  }
  if (!res.ok) throw new AdminError(body.error ?? 'Something went wrong.', res.status)
  return body as T
}

export const adminService = {
  // An API deployed before migration 023 sends brokers without stats and ignores ?id=.
  list: async () => (await call<{ brokers: AdminBroker[] }>()).brokers.map((b) => ({ ...b, stats: { ...NO_STATS, ...b.stats } })),
  listings: async (brokerId: string) => (await call<{ listings?: AdminListing[] }>({}, `?id=${encodeURIComponent(brokerId)}`)).listings ?? [],
  add: (phone: string) => call<{ phone: string }>({ method: 'POST', body: JSON.stringify({ phone }) }),
  setStatus: (id: string, status: string) => call<{ ok: true }>({ method: 'PATCH', body: JSON.stringify({ id, status }) }),
  remove: (id: string) => call<{ ok: true }>({ method: 'DELETE' }, `?id=${encodeURIComponent(id)}`),
}
