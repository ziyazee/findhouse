import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Badge } from '@/shared/components/Badge'
import { Button } from '@/shared/components/Button'
import { Input } from '@/shared/components/Input'
import { toast } from '@/shared/components/toastStore'
import { AdminError, adminService, type AdminBroker } from './AdminService'
import { Band, Figure, Figures } from './AdminParts'
import { BROKER_STATUS_VARIANT, brokerPath, fieldLabel, formatPhone, timeAgo } from './adminFormat'
import { useAdminFail } from './useAdminFail'
import styles from './AdminPage.module.css'

export function BrokerList({ onSignOut }: { onSignOut: () => void }) {
  const [brokers, setBrokers] = useState<AdminBroker[] | null>(null)
  const [phone, setPhone] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fail = useAdminFail(onSignOut)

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

  return (
    <>
      <Band onSignOut={onSignOut}>
        <h1 className={styles.title}>Brokers</h1>
        {brokers && brokers.length > 0 && <Totals brokers={brokers} />}
      </Band>

      <div className={styles.body}>
        <section className={styles.add}>
          <form className={styles.addForm} onSubmit={add} noValidate>
            <Input label="Register a WhatsApp number" type="tel" inputMode="numeric" placeholder="9876543210" value={phone}
              error={error ?? undefined} onChange={(e) => { setPhone(e.target.value); setError(null) }} />
            <Button type="submit" loading={adding} disabled={!phone.trim()}>Add number</Button>
          </form>
          <p className={styles.addHint}>
            Once a number is added, tell the broker to open the site, choose Register and enter it. Numbers that aren’t here can’t register or send listings.
          </p>
        </section>

        {brokers === null ? <p className={styles.quiet}>Loading…</p> : brokers.length === 0 ? <p className={styles.quiet}>No numbers yet.</p> : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <colgroup>
                <col />
                <col className={styles.colPhone} />
                <col className={styles.colListings} />
                <col className={styles.colLast} />
                <col className={styles.colStatus} />
                <col className={styles.colChevron} />
              </colgroup>
              <thead>
                <tr>
                  <th>Broker</th>
                  <th>WhatsApp number</th>
                  <th>Listings</th>
                  <th>Last WhatsApp</th>
                  <th>Status</th>
                  <th aria-hidden="true" />
                </tr>
              </thead>
              <tbody>
                {brokers.map((b) => <Row key={b.id} broker={b} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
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
    <Figures>
      <Figure label="Listings" value={sum((s) => s.listingsCreated)} hint={`${fromWhatsapp} from WhatsApp`} />
      <Figure label="Edited after WhatsApp" value={sum((s) => s.whatsappEdited)} hint={`of ${fromWhatsapp}, ${sum((s) => s.edits)} edits`} />
      <Figure label="Deleted within 24 h" value={sum((s) => s.quickDeletes)} hint={`of ${sum((s) => s.deleted)} deleted`} />
      <Figure label="Fixed most often" value={topField ? fieldLabel(topField[0]) : '—'} hint={topField ? `${topField[1]} edits` : 'No edits yet'} />
    </Figures>
  )
}

/** The whole row opens the broker; the name is the link, so it works from the keyboard too. */
function Row({ broker: b }: { broker: AdminBroker }) {
  const navigate = useNavigate()
  const s = b.stats
  return (
    <tr className={styles.brokerRow} onClick={() => navigate(brokerPath(b.id))}>
      <td className={styles.brokerCell}>
        <Link to={brokerPath(b.id)} className={`${styles.brokerLink} ${b.name ? '' : styles.unnamed}`} onClick={(e) => e.stopPropagation()}>
          {b.name ?? 'No name yet'}
        </Link>
      </td>
      <td data-label="WhatsApp number">{formatPhone(b.phone)}</td>
      <td data-label="Listings"><span className={styles.main}>{s.listingsCreated}</span></td>
      <td data-label="Last WhatsApp"><span className={styles.main}>{timeAgo(s.lastSubmissionAt)}</span></td>
      <td data-label="Status"><Badge variant={BROKER_STATUS_VARIANT[b.status] ?? 'grey'} size="sm">{b.status.toLowerCase()}</Badge></td>
      <td className={styles.chevronCell} aria-hidden="true"><ChevronRight size={16} /></td>
    </tr>
  )
}
