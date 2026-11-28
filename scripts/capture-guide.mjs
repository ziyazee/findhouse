// Captures the screenshots used by the /guide page into apps/web/public/guide/.
// Needs the dev server running (npm run dev) and GUIDE_DEMO_PHONE / GUIDE_DEMO_PASSWORD in .env.
// Usage: node scripts/capture-guide.mjs [baseUrl]
import { mkdirSync, readFileSync } from 'node:fs'
import { chromium, devices } from 'playwright'

const BASE = process.argv[2] ?? 'http://localhost:5173'
const OUT = 'apps/web/public/guide'

const env = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split('\n')
    .filter((line) => line.includes('=') && !line.trimStart().startsWith('#'))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
)
const phone = process.env.GUIDE_DEMO_PHONE ?? env.GUIDE_DEMO_PHONE
const password = process.env.GUIDE_DEMO_PASSWORD ?? env.GUIDE_DEMO_PASSWORD
if (!phone || !password) throw new Error('Set GUIDE_DEMO_PHONE and GUIDE_DEMO_PASSWORD in .env')

mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
// 2x is plenty for the ~280px phone frames on the page.
const phoneOptions = { ...devices['iPhone 13'], deviceScaleFactor: 2, reducedMotion: 'reduce' }
const desktopOptions = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }

async function settle(page, extra = 900) {
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(extra)
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 82 })
  console.log(`  ${name}.jpg`)
}

async function signIn(page) {
  await page.goto(`${BASE}/login`)
  await page.fill('input[name=phone]', phone)
  await page.fill('input[name=password]', password)
  await page.click('button[type=submit]')
  await page.waitForURL('**/dashboard', { timeout: 30000 })
}

// Signed out
console.log('Signed out')
const guest = await browser.newContext(phoneOptions)
const guestPage = await guest.newPage()
await guestPage.goto(`${BASE}/register`)
await settle(guestPage)
await shot(guestPage, 'register')

// Broker workspace, phone
console.log('Broker (phone)')
const broker = await browser.newContext(phoneOptions)
const page = await broker.newPage()
await signIn(page)
await page.goto(`${BASE}/properties`)
await settle(page, 1500)
await shot(page, 'properties')

const firstProperty = await page.locator('a[href^="/properties/"]:not([href="/properties/new"])').first().getAttribute('href')
await page.goto(`${BASE}${firstProperty}`)
await settle(page, 1500)
await shot(page, 'property')
const listingUrl = await page.locator('a', { hasText: /public page/i }).first().getAttribute('href')

await page.goto(`${BASE}/profile`)
await settle(page)
await shot(page, 'profile')
const brokerSiteUrl = await page.locator('a', { hasText: 'Your public page' }).first().getAttribute('href')

await page.goto(`${BASE}/performance`)
await settle(page, 1500)
await shot(page, 'performance')

// Broker workspace, desktop
console.log('Broker (desktop)')
const desktop = await browser.newContext(desktopOptions)
const desktopPage = await desktop.newPage()
await signIn(desktopPage)
await settle(desktopPage, 1500)
await shot(desktopPage, 'dashboard-desktop')

// Public pages, as a guest sees them
console.log('Guest')
const visitor = await guest.newPage()
await visitor.goto(listingUrl)
await settle(visitor, 2000)
await shot(visitor, 'listing')

await visitor.mouse.wheel(0, 900)
await settle(visitor, 1200)
await shot(visitor, 'listing-contact')

await visitor.goto(brokerSiteUrl)
await settle(visitor, 2000)
await shot(visitor, 'broker-site')

const reviews = visitor.getByRole('heading', { name: 'Reviews' })
if (await reviews.count()) {
  await reviews.evaluate((el) => window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 140 }))
  await settle(visitor)
  await shot(visitor, 'broker-reviews')
} else {
  console.warn('  No Reviews section on the broker site; broker-reviews.jpg not updated')
}

await browser.close()
console.log(`Done. Listing: ${listingUrl}  Broker site: ${brokerSiteUrl}`)
