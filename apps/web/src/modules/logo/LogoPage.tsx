import { useEffect } from 'react'
import logoMark from '@/assets/logo-mark.png'
import styles from './LogoPage.module.css'

export default function LogoPage() {
  useEffect(() => {
    document.title = 'FindHouse'
  }, [])

  return (
    <main className={styles.page}>
      <div className={styles.lockup}>
        <img className={styles.mark} src={logoMark} alt="" />
        <p className={styles.name}>FindHouse</p>
      </div>
    </main>
  )
}
