import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Badge, type BadgeVariant } from '@/shared/components/Badge'
import { Button } from '@/shared/components/Button'
import { Input } from '@/shared/components/Input'
import { toast } from '@/shared/components/toastStore'
import { AdminError, adminSecret, adminService, type AdminBroker, type AdminListing } from './AdminService'
import { fieldLabel, lifetime, listingStatusLabel, shortDate, timeAgo } from './adminFormat'
import styles from './AdminPage.module.css'

const STATUS_VARIANT: Record<string, BadgeVariant> = { ACTIVE: 'green', INACTIVE: 'grey', BLOCKED: 'red' }

export default function AdminPage() {
  const [signedIn, setSignedIn] = useState(() => Boolean(adminSecret.get()))

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    return () => { robots.remove() }
  }, [])

  return (
    <main className={styles.page}>
      {signedIn ? <Numbers onSignOut={() => { adminSecret.clear(); setSignedIn(false) }} /> : <Gate onSignedIn={() => setSignedIn(true)} />}
    </main>
  )
}

function Gate({ onSignedIn }: { onSignedIn: () => void }) {
  const [secret, setSecret] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)
    adminSecret.set(secret)
    try {
      await adminService.list()
      onSignedIn()
    } catch (err) {
      adminSecret.clear()
      setError(err instanceof AdminError ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form className={styles.gate} onSubmit={submit}>
      <h1 className={styles.title}>FindHouse admin</h1>
      {error && <div className={styles.error} role="alert">{error}</div>}
      <Input label="Admin secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" autoFocus />
      <Button type="submit" fullWidth loading={loading} disabled={!secret}>Continue</Button>
    </form>
  )
}

function Numbers({ onSignOut }: { onSignOut: () => void }) {
  const [brokers, setBrokers] = useState<AdminBroker[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [phone, setPhone] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fail = useCallback((err: unknown) => {
    if (err instanceof AdminError && err.status === 401) return onSignOut()
    toast.error(err instanceof AdminError ? err.message : 'Something went wrong.')
  }, [onSignOut])

  const load = useCallback(async () => {
    try { setBrokers(await adminService.list()) } catch (err) { fail(err) }
  }, [fail])

  useEffect(() => { void load() }, [load])

  async function add(e: FormEvent) {
    e.preventDefault()
    setAdding(true)
    setError(null)
    try {
      await adminService.add(phone)
      setPhone('')
      toast.success('Number added. Tell the broker to register on the website.')
      await load()
    } catch (err) {
      if (err instanceof AdminError && err.status !== 401) setError(err.message)
      else fail(err)
    } finally {
      setAdding(false)
    }
  }

  async function act(task: () => Promise<unknown>, done: string) {
    try { await task(); toast.success(done); await load() } catch (err) { fail(err) }
  }

  return (
    <>
      <header className={styles.header}>
        <h1 className={styles.title}>Brokers</h1>
        <Button variant="ghost" size="sm" onClick={onSignOut}>Sign out</Button>
      </header>

      <form className={styles.addForm} onSubmit={add} noValidate>
        <Input label="Register a WhatsApp number" type="tel" inputMode="numeric" placeholder="9876543210" value={phone} error={error ?? undefined}
          onChange={(e) => { setPhone(e.target.value); setError(null) }} />
        <Button type="submit" loading={adding} disabled={!phone.trim()}>Add number</Button>
      </form>
      <p className={styles.note}>
        Once a number is added, tell the broker to open the site, choose Register and enter it. Numbers that aren’t here can’t register or send listings.
      </p>

      {brokers === null ? <p className={styles.note}>Loading…</p> : brokers.length === 0 ? <p className={styles.note}>No numbers yet.</p> : (
        <>
          <Totals brokers={brokers} />
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th aria-label="Details" />
                  <th>Broker</th>
                  <th>Listings</th>
                  <th>Last 7 / 30 days</th>
                  <th>Edited after WhatsApp</th>
                  <th>Deleted within 24 h</th>
                  <th>Last WhatsApp</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {brokers.map((b) => (
                  <BrokerRow key={b.id} broker={b} open={openId === b.id} onToggle={() => setOpenId(openId === b.id ? null : b.id)}
                    onFail={fail} act={act} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

function Totals({ brokers }: { brokers: AdminBroker[] }) {
  const sum = (pick: (s: AdminBroker['stats']) => number) => brokers.reduce((n, b) => n + pick(b.stats), 0)
  const fields = new Map<string, number>()
  for (const b of brokers) for (const f of b.stats.topFields) fields.set(f.field, (fields.get(f.field) ?? 0) + f.count)
  const [topField] = [...fields].sort((a, b) => b[1] - a[1])
  const fromWhatsapp = sum((s) => s.fromWhatsapp)

  return (
    <div className={styles.totals}>
      <Stat label="Listings" value={sum((s) => s.listingsCreated)} hint={`${fromWhatsapp} from WhatsApp`} />
      <Stat label="Edited after WhatsApp" value={sum((s) => s.whatsappEdited)} hint={`of ${fromWhatsapp} · ${sum((s) => s.edits)} edits`} />
      <Stat label="Deleted within 24 h" value={sum((s) => s.quickDeletes)} hint={`of ${sum((s) => s.deleted)} deleted`} />
      <Stat label="Fixed most often" value={topField ? fieldLabel(topField[0]) : '—'} hint={topField ? `${topField[1]} edits` : 'No edits yet'} />
    </div>
  )
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
      <span className={styles.sub}>{hint}</span>
    </div>
  )
}

function BrokerRow({ broker: b, open, onToggle, onFail, act }: {
  broker: AdminBroker
  open: boolean
  onToggle: () => void
  onFail: (err: unknown) => void
  act: (task: () => Promise<unknown>, done: string) => Promise<void>
}) {
  const s = b.stats
  return (
    <>
      <tr className={open ? styles.openRow : undefined}>
        <td>
          <button type="button" className={styles.expand} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} listings of +${b.phone}`} onClick={onToggle}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </td>
        <td>
          <span className={styles.main}>{b.name ?? `+${b.phone}`}</span>
          <span className={styles.sub}>
            {b.name ? `+${b.phone} · ` : ''}{b.registered ? (b.subdomain ?? 'Registered') : 'Not registered yet'}
          </span>
        </td>
        <td>
          <span className={styles.main}>{s.listingsCreated}</span>
          <span className={styles.sub}>{s.fromWhatsapp} WhatsApp · {s.fromDashboard} dashboard</span>
        </td>
        <td><span className={styles.main}>{s.listings7d} / {s.listings30d}</span></td>
        <td>
          <span className={styles.main}>{s.whatsappEdited} of {s.fromWhatsapp}</span>
          <span className={styles.sub}>{s.edits} {s.edits === 1 ? 'edit' : 'edits'}</span>
        </td>
        <td>
          <span className={styles.main}>{s.quickDeletes}</span>
          <span className={styles.sub}>of {s.deleted} deleted</span>
        </td>
        <td><span className={styles.main}>{timeAgo(s.lastSubmissionAt)}</span></td>
        <td><Badge variant={STATUS_VARIANT[b.status] ?? 'grey'} size="sm">{b.status.toLowerCase()}</Badge></td>
        <td className={styles.actions}>
          {b.status === 'BLOCKED'
            ? <Button variant="secondary" size="sm" onClick={() => act(() => adminService.setStatus(b.id, 'ACTIVE'), 'Unblocked')}>Unblock</Button>
            : <Button variant="secondary" size="sm" onClick={() => act(() => adminService.setStatus(b.id, 'BLOCKED'), 'Blocked')}>Block</Button>}
          {!b.registered && (
            <Button variant="danger" size="sm" onClick={() => { if (window.confirm(`Remove +${b.phone}?`)) void act(() => adminService.remove(b.id), 'Removed') }}>Remove</Button>
          )}
        </td>
      </tr>
      {open && (
        <tr className={styles.detailRow}>
          <td colSpan={9}><BrokerDetail broker={b} onFail={onFail} /></td>
        </tr>
      )}
    </>
  )
}

const LISTING_VARIANT: Record<string, BadgeVariant> = { available: 'green', rented: 'blue', sold: 'blue', deleted: 'red' }

function BrokerDetail({ broker, onFail }: { broker: AdminBroker; onFail: (err: unknown) => void }) {
  const [listings, setListings] = useState<AdminListing[] | null>(null)

  useEffect(() => {
    let live = true
    adminService.listings(broker.id).then((l) => { if (live) setListings(l) }, onFail)
    return () => { live = false }
  }, [broker.id, onFail])

  const { topFields } = broker.stats
  return (
    <div className={styles.detail}>
      <p className={styles.fixed}>
        <span className={styles.statLabel}>Fixed most often</span>
        {topFields.length === 0
          ? <span className={styles.sub}>Nothing changed after WhatsApp yet.</span>
          : topFields.map((f) => <Badge key={f.field} variant="tag" size="sm">{fieldLabel(f.field)} · {f.count}</Badge>)}
      </p>

      {listings === null ? <p className={styles.sub}>Loading listings…</p> : listings.length === 0 ? <p className={styles.sub}>No listings yet.</p> : (
        <table className={styles.listings}>
          <thead>
            <tr><th>Listing</th><th>From</th><th>Status</th><th>Photos</th><th>Videos</th><th>Edits</th><th>Changed</th><th>Created</th></tr>
          </thead>
          <tbody>
            {listings.map((l) => (
              <tr key={l.id}>
                <td className={styles.listingTitle}>{l.title}</td>
                <td>{l.source === 'whatsapp' ? 'WhatsApp' : 'Dashboard'}</td>
                <td><Badge variant={LISTING_VARIANT[l.status] ?? 'grey'} size="sm">{listingStatusLabel(l.status)}</Badge></td>
                <td>{l.photos}</td>
                <td>{l.videos}</td>
                <td>{l.source === 'whatsapp' ? l.edits : '—'}</td>
                <td className={styles.changed}>{l.editedFields.length ? l.editedFields.map(fieldLabel).join(', ') : '—'}</td>
                <td>
                  {shortDate(l.createdAt)}
                  {l.deletedAt && <span className={styles.sub}>Deleted after {lifetime(l.createdAt, l.deletedAt)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
