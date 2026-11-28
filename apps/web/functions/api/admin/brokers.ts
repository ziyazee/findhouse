import { isIndianMobile, normalizePhone } from '../../../src/modules/auth/phone'

// FindHouse staff manage the numbers brokers may register with. Brokers can't call this: every request needs the
// admin secret, and it talks to the database with the service key, which never reaches the browser.
//
// Pages environment variables (set as encrypted secrets, not in a local .env):
//   ADMIN_SECRET               what staff type on /admin
//   SUPABASE_SERVICE_ROLE_KEY  the project's service role key
//   VITE_SUPABASE_URL          already set for the app
//
//   GET     list brokers (whether each has registered, and their activity from migration 023)
//   GET     ?id=…              one broker's listings, including deleted ones
//   POST    { phone }          add a number
//   PATCH   { id, status }     ACTIVE, INACTIVE or BLOCKED
//   DELETE  ?id=…              remove a number that hasn't registered and has no listings

interface Env {
  ADMIN_SECRET?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
  VITE_SUPABASE_URL?: string
}

export const STATUSES = ['ACTIVE', 'INACTIVE', 'BLOCKED'] as const
export type BrokerStatus = (typeof STATUSES)[number]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** `Authorization: Bearer <secret>` against the configured secret, in constant time. */
export async function isAuthorized(header: string | null, secret: string | undefined): Promise<boolean> {
  if (!secret || !header?.startsWith('Bearer ')) return false
  const [given, wanted] = await Promise.all([sha256(header.slice(7)), sha256(secret)])
  let diff = 0
  for (let i = 0; i < wanted.length; i++) diff |= given[i] ^ wanted[i]
  return diff === 0
}

/** The number to add, as stored (919876543210), or null when it isn't a 10-digit Indian mobile. */
export function parseNewNumber(body: unknown): string | null {
  const phone = typeof (body as { phone?: unknown } | null)?.phone === 'string' ? (body as { phone: string }).phone : ''
  return isIndianMobile(phone) ? normalizePhone(phone) : null
}

export interface BrokerRow {
  id: string
  phone: string
  name: string | null
  subdomain: string | null
  status: string
  plan: string
  created_at: string
  auth_user_id: string | null
}

/** A row of admin_broker_stats(). */
export interface StatsRow {
  broker_id: string
  listings_created: number
  from_whatsapp: number
  from_dashboard: number
  listings_7d: number
  listings_30d: number
  live_listings: number
  whatsapp_edited: number
  edits: number
  deleted: number
  quick_deletes: number
  last_submission_at: string | null
  top_fields: Array<{ field: string; count: number }> | null
  /** From migration 024; missing before it runs. Postgres bigint can arrive as a string. */
  photo_bytes?: number | string | null
  video_bytes?: number | string | null
}

/** A row of admin_broker_listings(). */
export interface ListingRow {
  id: string
  title: string | null
  source: 'whatsapp' | 'dashboard'
  status: string
  created_at: string
  deleted_at: string | null
  photos: number | null
  videos: number | null
  edits: number
  edited_fields: string[] | null
  /** From migration 024, like StatsRow's. */
  photo_bytes?: number | string | null
  video_bytes?: number | string | null
}

/** A broker's activity; all zero for one with no stats row. */
export function toAdminStats(row: StatsRow | undefined) {
  return {
    listingsCreated: row?.listings_created ?? 0,
    fromWhatsapp: row?.from_whatsapp ?? 0,
    fromDashboard: row?.from_dashboard ?? 0,
    listings7d: row?.listings_7d ?? 0,
    listings30d: row?.listings_30d ?? 0,
    liveListings: row?.live_listings ?? 0,
    whatsappEdited: row?.whatsapp_edited ?? 0,
    edits: row?.edits ?? 0,
    deleted: row?.deleted ?? 0,
    quickDeletes: row?.quick_deletes ?? 0,
    lastSubmissionAt: row?.last_submission_at ?? null,
    topFields: row?.top_fields ?? [],
    photoBytes: Number(row?.photo_bytes ?? 0),
    videoBytes: Number(row?.video_bytes ?? 0),
  }
}

/** What the admin page shows for a broker. */
export function toAdminBroker(row: BrokerRow, stats?: StatsRow) {
  return {
    id: row.id,
    phone: row.phone,
    name: row.name?.trim() || null,
    subdomain: row.subdomain,
    status: row.status,
    plan: row.plan,
    createdAt: row.created_at,
    registered: row.auth_user_id != null,
    stats: toAdminStats(stats),
  }
}

export function toAdminListing(row: ListingRow) {
  return {
    id: row.id,
    title: row.title?.trim() || 'Untitled',
    source: row.source,
    status: row.status,
    createdAt: row.created_at,
    deletedAt: row.deleted_at,
    photos: row.photos ?? 0,
    videos: row.videos ?? 0,
    edits: row.edits,
    editedFields: row.edited_fields ?? [],
    photoBytes: Number(row.photo_bytes ?? 0),
    videoBytes: Number(row.video_bytes ?? 0),
  }
}

export const onRequest: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.ADMIN_SECRET || !env.SUPABASE_SERVICE_ROLE_KEY || !env.VITE_SUPABASE_URL) {
    return json({ error: 'Admin isn’t set up yet. Set ADMIN_SECRET and SUPABASE_SERVICE_ROLE_KEY on the Pages project.' }, 503)
  }
  if (!(await isAuthorized(request.headers.get('Authorization'), env.ADMIN_SECRET))) {
    return json({ error: 'Wrong admin secret.' }, 401)
  }

  const rest = `${env.VITE_SUPABASE_URL}/rest/v1`
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  }
  const db = (path: string, init: RequestInit = {}) => fetch(`${rest}/${path}`, { ...init, headers: { ...headers, ...init.headers } })
  // Only reachable with the admin secret, so it's safe to say what the database answered.
  const failed = async (res?: Response) => {
    const detail = res ? await res.text().catch(() => '') : ''
    let reason = detail
    try { reason = (JSON.parse(detail) as { message?: string }).message ?? detail } catch { /* not JSON */ }
    console.error(`[admin] database request failed: ${res?.status ?? 'no response'} ${detail}`)
    return json({ error: `The database request failed${res ? ` (${res.status}${reason ? `: ${reason.slice(0, 200)}` : ''})` : ''}.` }, 500)
  }

  try {
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id')
      if (id) {
        const res = await db('rpc/admin_broker_listings', { method: 'POST', body: JSON.stringify({ p_broker_id: id }) })
        if (!res.ok) return failed(res)
        return json({ listings: ((await res.json()) as ListingRow[]).map(toAdminListing) })
      }
      const [res, statsRes] = await Promise.all([
        db('brokers?select=id,phone,name,subdomain,status,plan,created_at,auth_user_id&order=created_at.desc'),
        db('rpc/admin_broker_stats', { method: 'POST', body: '{}' }),
      ])
      if (!res.ok) return failed(res)
      if (!statsRes.ok) return failed(statsRes)
      const stats = new Map(((await statsRes.json()) as StatsRow[]).map((s) => [s.broker_id, s]))
      return json({ brokers: ((await res.json()) as BrokerRow[]).map((b) => toAdminBroker(b, stats.get(b.id))) })
    }

    if (request.method === 'POST') {
      const phone = parseNewNumber(await request.json().catch(() => null))
      if (!phone) return json({ error: 'Enter a valid 10-digit Indian mobile number.' }, 400)
      const res = await db('brokers', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ phone, status: 'ACTIVE' }) })
      if (res.status === 409) return json({ error: 'That number has already been added.' }, 409)
      if (!res.ok) return failed(res)
      return json({ phone }, 201)
    }

    if (request.method === 'PATCH') {
      const body = (await request.json().catch(() => null)) as { id?: unknown; status?: unknown } | null
      if (typeof body?.id !== 'string' || !STATUSES.includes(body.status as BrokerStatus)) return json({ error: 'Invalid request.' }, 400)
      const res = await db(`brokers?id=eq.${encodeURIComponent(body.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: body.status }) })
      if (!res.ok) return failed(res)
      return json({ ok: true })
    }

    if (request.method === 'DELETE') {
      const id = new URL(request.url).searchParams.get('id')
      if (!id) return json({ error: 'Invalid request.' }, 400)
      const found = await db(`brokers?select=id,auth_user_id&id=eq.${encodeURIComponent(id)}`)
      if (!found.ok) return failed(found)
      const [row] = (await found.json()) as Pick<BrokerRow, 'id' | 'auth_user_id'>[]
      if (!row) return json({ error: 'No such broker.' }, 404)
      if (row.auth_user_id) {
        return json({ error: 'This broker has registered. Block them instead of removing.' }, 409)
      }
      const res = await db(`brokers?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
      if (!res.ok) return json({ error: 'This number has messages or listings, so it can’t be removed. Block it instead.' }, 409)
      return json({ ok: true })
    }

    return json({ error: 'Method not allowed.' }, 405)
  } catch (err) {
    console.error('[admin] request threw', err)
    return json({ error: `Couldn’t reach the database: ${err instanceof Error ? err.message : 'unknown error'}.` }, 500)
  }
}
