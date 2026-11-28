import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { ArrowRight, BookOpen, ChevronDown, Lightbulb } from 'lucide-react'
import logoMark from '@/assets/logo-mark.png'
import { useAuth } from '@/modules/auth/useAuth'
import { easeOut } from '@/shared/motion'
import { GUIDE, TRACKS, trackFromHash, type GuideStep, type Track } from './guideContent'
import { WhatsAppChat } from './WhatsAppChat'
import styles from './GuidePage.module.css'

export default function GuidePage() {
  const { hash } = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated } = useAuth()
  const track = trackFromHash(hash)
  const content = GUIDE[track]

  useEffect(() => {
    document.title = 'Quick start guide · FindHouse'
  }, [])

  const choose = (t: Track) => navigate({ hash: t }, { replace: true })

  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.page}>
        <header className={styles.hero}>
          <nav className={styles.nav}>
            <Link to="/" className={styles.brand}>
              <span className={styles.brandMark} aria-hidden="true"><img src={logoMark} alt="" /></span>
              FindHouse
            </Link>
            <Link to={isAuthenticated ? '/dashboard' : '/login'} className={styles.navLink}>
              {isAuthenticated ? 'Open workspace' : 'Sign in'}
            </Link>
          </nav>

          <div className={styles.heroBody}>
            <div className={styles.heroText}>
              <p className={styles.eyebrow}>Quick start guide</p>
              <h1 className={styles.title}>Get started with FindHouse</h1>
              <p className={styles.lead}>
                Brokers list homes straight from WhatsApp. Tenants open one link and reach the broker. Pick your side.
              </p>
              <div className={styles.tabs} role="tablist" aria-label="Who is this guide for">
                {TRACKS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    id={`tab-${t}`}
                    aria-selected={track === t}
                    aria-controls="guide-panel"
                    className={styles.tab}
                    onClick={() => choose(t)}
                  >
                    {track === t && <motion.span layoutId="guide-tab" className={styles.tabPill} transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                    <span className={styles.tabLabel}>{GUIDE[t].label}</span>
                  </button>
                ))}
              </div>
            </div>
            <figure className={styles.browser} aria-hidden="true">
              <div className={styles.browserBar}><span /><span /><span /></div>
              <img src="/guide/dashboard-desktop.jpg" alt="" width={1440} height={900} />
            </figure>
          </div>
        </header>

        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={track}
            id="guide-panel"
            role="tabpanel"
            aria-labelledby={`tab-${track}`}
            className={styles.main}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25, ease: easeOut }}
          >
            <div className={styles.trackHead}>
              <h2 className={styles.trackTitle}>{content.heading}</h2>
              <p className={styles.trackIntro}>{content.intro}</p>
            </div>

            <ol className={styles.steps}>
              {content.steps.map((step, i) => <Step key={step.title} step={step} index={i} />)}
            </ol>

            <section className={styles.faq} aria-labelledby="faq-title">
              <h2 id="faq-title" className={styles.sectionTitle}>Common questions</h2>
              {content.faq.map((f) => (
                <details key={f.q} className={styles.faqItem}>
                  <summary>
                    {f.q}
                    <ChevronDown size={18} aria-hidden="true" className={styles.chevron} />
                  </summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </section>

            {track === 'broker' ? (
              <section className={styles.cta}>
                <div>
                  <h2 className={styles.ctaTitle}>Ready to list your first home?</h2>
                  <p className={styles.ctaText}>Register with the number FindHouse added for you, then send a property on WhatsApp.</p>
                </div>
                <div className={styles.ctaActions}>
                  <Link to={isAuthenticated ? '/dashboard' : '/register'} className={styles.ctaPrimary}>
                    {isAuthenticated ? 'Open workspace' : 'Create account'}<ArrowRight size={16} aria-hidden="true" />
                  </Link>
                  <a href="/booklet" target="_blank" rel="noopener" className={styles.ctaSecondary}>
                    <BookOpen size={16} aria-hidden="true" />Broker booklet
                  </a>
                </div>
              </section>
            ) : (
              <section className={styles.cta}>
                <div>
                  <h2 className={styles.ctaTitle}>Are you a broker?</h2>
                  <p className={styles.ctaText}>List your homes from WhatsApp and get a page of your own to share.</p>
                </div>
                <div className={styles.ctaActions}>
                  <button type="button" className={styles.ctaPrimary} onClick={() => { choose('broker'); window.scrollTo({ top: 0 }) }}>
                    See the broker guide<ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}
          </motion.main>
        </AnimatePresence>

        <footer className={styles.footer}>
          © FindHouse · <Link to="/privacy">Privacy policy</Link>
        </footer>
      </div>
    </MotionConfig>
  )
}

function Step({ step, index }: { step: GuideStep; index: number }) {
  return (
    <motion.li
      className={styles.step}
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-80px' }}
      transition={{ duration: 0.5, ease: easeOut }}
    >
      <div className={styles.stepText}>
        <span className={styles.stepNum} aria-hidden="true">{index + 1}</span>
        <h3 className={styles.stepTitle}>{step.title}</h3>
        <p className={styles.stepBody}>{step.text}</p>
        {step.tip && (
          <p className={styles.tip}>
            <Lightbulb size={16} aria-hidden="true" />
            <span>{step.tip}</span>
          </p>
        )}
      </div>
      <div className={styles.phone}>
        {step.image === 'whatsapp' ? (
          <WhatsAppChat label={step.alt} />
        ) : (
          <img src={`/guide/${step.image}`} alt={step.alt} width={780} height={1328} loading="lazy" decoding="async" />
        )}
      </div>
    </motion.li>
  )
}
