import type { ReactNode } from 'react'
import logoMark from '@/assets/logo-mark.png'
import styles from './AdminPage.module.css'

/** The brand band at the top of every admin page: mark, sign out, then the page's own heading and figures. */
export function Band({ onSignOut, children }: { onSignOut: () => void; children: ReactNode }) {
  return (
    <header className={styles.band}>
      <div className={styles.bandInner}>
        <div className={styles.bandTop}>
          <span className={styles.brand}><img src={logoMark} alt="" />FindHouse admin</span>
          <button type="button" className={styles.signOut} onClick={onSignOut}>Sign out</button>
        </div>
        {children}
      </div>
    </header>
  )
}

export function Figures({ children }: { children: ReactNode }) {
  return <dl className={styles.totals}>{children}</dl>
}

export function Figure({ label, value, hint }: { label: string; value: number | string; hint: string }) {
  return (
    <div className={styles.figure}>
      <dt className={styles.figureLabel}>{label}</dt>
      <dd className={styles.figureValue}>{value}</dd>
      <dd className={styles.figureHint}>{hint}</dd>
    </div>
  )
}