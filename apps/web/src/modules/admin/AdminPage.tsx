import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import logoMark from '@/assets/logo-mark.png'
import { Button } from '@/shared/components/Button'
import { Input } from '@/shared/components/Input'
import { AdminError, adminSecret, adminService } from './AdminService'
import { BrokerList } from './BrokerList'
import { BrokerPage } from './BrokerPage'
import styles from './AdminPage.module.css'

/** /admin (every broker) and /admin/brokers/:id (one broker), behind the admin secret. */
export default function AdminPage() {
  const { id } = useParams()
  const [signedIn, setSignedIn] = useState(() => Boolean(adminSecret.get()))
  const signOut = useCallback(() => { adminSecret.clear(); setSignedIn(false) }, [])

  useEffect(() => {
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.appendChild(robots)
    return () => { robots.remove() }
  }, [])

  return (
    <main className={styles.page}>
      {!signedIn ? <Gate onSignedIn={() => setSignedIn(true)} />
        : id ? <BrokerPage key={id} id={id} onSignOut={signOut} />
          : <BrokerList onSignOut={signOut} />}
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
      <span className={styles.gateMark}><img src={logoMark} alt="" /></span>
      <h1 className={styles.gateTitle}>FindHouse admin</h1>
      {error && <div className={styles.error} role="alert">{error}</div>}
      <Input label="Admin secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="current-password" autoFocus />
      <Button type="submit" fullWidth loading={loading} disabled={!secret}>Continue</Button>
    </form>
  )
}
