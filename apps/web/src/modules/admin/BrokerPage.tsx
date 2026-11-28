import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { currentSite } from '@/lib/site'
import { brokerSiteUrl } from '@/lib/siteUrls'
import { Badge } from '@/shared/components/Badge'
import { Button } from '@/shared/components/Button'
import { toast } from '@/shared/components/toastStore'
import { adminService, type AdminBroker, type AdminListing } from './AdminService'
import { Band, Figure, Figures } from './AdminParts'
import {
  BROKER_STATUS_VARIANT, LISTING_STATUS_VARIANT, fieldLabel, formatBytes, formatPhone, lifetime, listingStatusLabel, planLabel, shortDate, timeAgo,
} from './adminFormat'
import { useAdminFail } from './useAdminFail'
import styles from './AdminPage.module.css'

export function BrokerPage({ id, onSignOut }: { id: string; onSignOut: () => void }) {
  const navigate = useNavigate()
  const fail = useAdminFail(onSignOut)
  // undefined while loading, null when there's no such broker
  const [broker, setBroker] = useState<AdminBroker | null | undefined>(undefined)
  const [listings, setListings] = useState<AdminListing[] | null>(null)

  const loadBroker = useCallback(async () => {
    try { setBroker((await adminService.list()).find((b) => b.id === id) ?? null) } catch (err) { fail(err) }
  }, [id, fail])

  useEffect(() => { void loadBroker() }, [loadBroker])
  useEffect(() => {
    let live = true
    adminService.listings(id).then((l) => { if (live) setListings(l) }, fail)
    return () => { live = false }
  }, [id, fail])

  async function act(task: () => Promise<unknown>, done: string, after: () => unknown = loadBroker) {
    try { await task(); toast.success(done); await after() } catch (err) { fail(err) }
  }

  const back = (
    <Link to="/admin" className={styles.back}><ArrowLeft size={16} aria-hidden="true" />All brokers</Link>
  )

  if (broker === undefined || broker === null) {
    return (
      <>
        <Band onSignOut={onSignOut}>
          {back}
          <h1 className={styles.title}>{broker === null ? 'Broker not found' : 'Loading…'}</h1>
        </Band>
        {broker === null && (
          <div className={styles.body}><p className={styles.quiet}>There’s no broker with this link. They may have been removed.</p></div>
        )}
      </>
    )
  }

  const b = broker
  const s = b.stats
  const site = b.registered && b.subdomain ? brokerSiteUrl(currentSite(), b) : null

  return (
    <>
      <Band onSignOut={onSignOut}>
        {back}
        <h1 className={styles.title}>{b.name ?? formatPhone(b.phone)}</h1>
        {b.name && <p className={styles.titleSub}>{formatPhone(b.phone)}</p>}
        <Figures>
          <Figure label="Listings" value={s.listingsCreated} hint={`${s.fromWhatsapp} WhatsApp, ${s.fromDashboard} dashboard`} />
          <Figure label="Edited after WhatsApp" value={`${s.whatsappEdited} of ${s.fromWhatsapp}`} hint={`${s.edits} ${s.edits === 1 ? 'edit' : 'edits'}`} />
          <Figure label="Deleted within 24 h" value={s.quickDeletes} hint={`of ${s.deleted} deleted`} />
          <Figure label="Last WhatsApp" value={timeAgo(s.lastSubmissionAt)} hint={`${s.listings7d} listings in 7 days, ${s.listings30d} in 30`} />
        </Figures>
      </Band>

      <div className={styles.body}>
        <section className={styles.section}>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Details</h2>
            <div className={styles.actions}>
              {b.status === 'BLOCKED'
                ? <Button variant="secondary" size="sm" onClick={() => act(() => adminService.setStatus(b.id, 'ACTIVE'), 'Unblocked')}>Unblock</Button>
                : <Button variant="secondary" size="sm" onClick={() => act(() => adminService.setStatus(b.id, 'BLOCKED'), 'Blocked')}>Block</Button>}
              {!b.registered && (
                <Button variant="danger" size="sm" onClick={() => {
                  if (window.confirm(`Remove +${b.phone}?`)) void act(() => adminService.remove(b.id), 'Removed', () => navigate('/admin'))
                }}>Remove</Button>
              )}
            </div>
          </div>
          <dl className={styles.details}>
            <Detail label="WhatsApp number">{formatPhone(b.phone)}</Detail>
            <Detail label="Name">{b.name ?? '—'}</Detail>
            <Detail label="Public page">{site ? <a href={site} target="_blank" rel="noreferrer">{site.replace(/^https?:\/\//, '')}</a> : '—'}</Detail>
            <Detail label="Account">{b.registered ? 'Registered' : 'Not registered yet'}</Detail>
            <Detail label="Status"><Badge variant={BROKER_STATUS_VARIANT[b.status] ?? 'grey'} size="sm">{b.status.toLowerCase()}</Badge></Detail>
            <Detail label="Plan">{planLabel(b.plan)}</Detail>
            <Detail label="Added">{shortDate(b.createdAt)}</Detail>
            <Detail label="Listings now">{s.liveListings}</Detail>
            <Detail label="Photos size">{formatBytes(s.photoBytes)}</Detail>
            <Detail label="Videos size">{formatBytes(s.videoBytes)}</Detail>
          </dl>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Fixed most often</h2>
          <div className={styles.fixed}>
            {s.topFields.length === 0
              ? <span className={styles.quietInline}>Nothing changed after WhatsApp yet.</span>
              : s.topFields.map((f) => <Badge key={f.field} variant="tag" size="sm">{fieldLabel(f.field)}<span className={styles.fieldCount}>{f.count}</span></Badge>)}
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>Listings</h2>
          {listings === null ? <p className={styles.quietInline}>Loading listings…</p> : listings.length === 0 ? <p className={styles.quietInline}>No listings yet.</p> : (
            <div className={styles.listingsWrap}>
              <table className={styles.listings}>
                <thead>
                  <tr>
                    <th>Listing</th>
                    <th>Status</th>
                    <th className={styles.num}>Photos</th>
                    <th className={styles.num}>Photos size</th>
                    <th className={styles.num}>Videos</th>
                    <th className={styles.num}>Videos size</th>
                    <th className={styles.num}>Edits</th>
                    <th>Changed</th>
                  </tr>
                </thead>
                <tbody>
                  {listings.map((l) => (
                    <tr key={l.id} className={l.deletedAt ? styles.deleted : undefined}>
                      <td className={styles.listingCell}>
                        <span className={styles.listingTitle}>{l.title}</span>
                        <span className={styles.sub}>From {l.source === 'whatsapp' ? 'WhatsApp' : 'the dashboard'}, {shortDate(l.createdAt)}</span>
                        {l.deletedAt && <span className={`${styles.sub} ${styles.alert}`}>Deleted after {lifetime(l.createdAt, l.deletedAt)}</span>}
                      </td>
                      <td><Badge variant={LISTING_STATUS_VARIANT[l.status] ?? 'grey'} size="sm">{listingStatusLabel(l.status)}</Badge></td>
                      <td className={styles.num}>{l.photos}</td>
                      <td className={styles.num}>{formatBytes(l.photoBytes ?? 0)}</td>
                      <td className={styles.num}>{l.videos}</td>
                      <td className={styles.num}>{formatBytes(l.videoBytes ?? 0)}</td>
                      <td className={styles.num}>{l.source === 'whatsapp' ? l.edits : '—'}</td>
                      <td className={styles.changed}>{l.editedFields.length ? l.editedFields.map(fieldLabel).join(', ') : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.detailItem}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
