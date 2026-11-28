import { ArrowLeft, CheckCheck } from 'lucide-react'
import logoMark from '@/assets/logo-mark.png'
import styles from './WhatsAppChat.module.css'

const PHOTOS = ['living', 'bedroom', 'kitchen', 'bathroom']

/** A drawn WhatsApp chat for the "send it on WhatsApp" step; WhatsApp itself can't be screenshotted. */
export function WhatsAppChat({ label }: { label: string }) {
  return (
    <div className={styles.chat} role="img" aria-label={label}>
      <div className={styles.header}>
        <ArrowLeft size={18} aria-hidden="true" />
        <span className={styles.avatar}><img src={logoMark} alt="" /></span>
        <span className={styles.who}>
          <span className={styles.name}>FindHouse</span>
          <span className={styles.status}>online</span>
        </span>
      </div>

      <div className={styles.thread}>
        <span className={styles.day}>Today</span>

        <div className={`${styles.bubble} ${styles.out} ${styles.media}`}>
          <div className={styles.grid}>
            {PHOTOS.map((p) => <img key={p} src={`/booklet/${p}.jpg`} alt="" />)}
          </div>
          <Meta time="10:41" />
        </div>

        <div className={`${styles.bubble} ${styles.out}`}>
          2 BHK in Koramangala 5th Block. Rent ₹32,000, deposit 2 months. Semi-furnished, 2 bathrooms, car parking.
          <Meta time="10:42" />
        </div>

        <div className={`${styles.bubble} ${styles.out} ${styles.done}`}>
          done
          <Meta time="10:42" />
        </div>

        <div className={`${styles.bubble} ${styles.in}`}>
          ✅ <strong>2 BHK in Koramangala</strong> listing is ready! Share this link with your clients:
          <span className={styles.link}>ravi-homes.findhouse.in/p/2-bhk-koramangala</span>
          <span className={styles.meta}>10:42</span>
        </div>
      </div>
    </div>
  )
}

function Meta({ time }: { time: string }) {
  return (
    <span className={styles.meta}>
      {time}
      <CheckCheck size={14} aria-hidden="true" className={styles.ticks} />
    </span>
  )
}
