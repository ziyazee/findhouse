import { brokerEmail, isIndianMobile, normalizePhone } from '../../../src/modules/auth/phone'
import { RESERVED_SUBDOMAINS, subdomainFromName, subdomainProblem } from '../../../src/lib/siteUrls'

// Creates a broker's login. Only for numbers FindHouse staff added in /admin; the name becomes their public site name.
// Uses the service key to create the Supabase Auth user (public sign-ups stay switched off), links it to the broker row
// and returns. The browser then signs in with the same number and password. Once registered, the broker gets the
// approved WhatsApp welcome template; if that fails the registration still stands.
//
// Pages environment variables: SUPABASE_SERVICE_ROLE_KEY (encrypted) and VITE_SUPABASE_URL; for the welcome message
// WHATSAPP_ACCESS_TOKEN (encrypted) and WHATSAPP_PHONE_NUMBER_ID, the same values as the Supabase function secrets.

interface Env {
  SUPABASE_SERVICE_ROLE_KEY?: string
  VITE_SUPABASE_URL?: string
  VITE_SITE_DOMAIN?: string
  WHATSAPP_ACCESS_TOKEN?: string
  WHATSAPP_PHONE_NUMBER_ID?: string
}

export const WELCOME_TEMPLATE = 'findhouse_welcome_message'
/** Must match the language the template was approved in. */
export const WELCOME_LANGUAGE = 'en'

/** The WhatsApp Cloud API message that sends the welcome template with the broker's name and public page. */
export function welcomeMessage(phone: string, name: string, publicUrl: string) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: phone,
    type: 'template',
    template: {
      name: WELCOME_TEMPLATE,
      language: { code: WELCOME_LANGUAGE },
      components: [{
        type: 'body',
        parameters: [
          { type: 'text', parameter_name: 'name', text: name },
          { type: 'text', parameter_name: 'public_url', text: publicUrl },
        ],
      }],
    },
  }
}

async function sendWelcome(env: Env, phone: string, name: string): Promise<void> {
  if (!env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    console.warn('[register] WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is not set — no welcome message sent')
    return
  }
  const domain = (env.VITE_SITE_DOMAIN ?? '').trim().toLowerCase() || 'findhouse.in'
  const publicUrl = `https://${subdomainFromName(name)}.${domain}`
  try {
    const res = await fetch(`https://graph.facebook.com/v21.0/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WHATSAPP_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(welcomeMessage(phone, name, publicUrl)),
    })
    const answer = await res.text()
    if (!res.ok) console.error(`[register] Welcome message to ${phone} refused: ${res.status} ${answer}`)
    else console.log(`[register] Welcome message to ${phone} accepted: ${answer}`)
  } catch (err) {
    console.error(`[register] Welcome message to ${phone} failed`, err)
  }
}

export const PASSWORD_MIN = 8
const NAME_MAX = 80

export interface Registration {
  phone: string
  name: string
  password: string
}

/** The request's contents, or the `code` to refuse it with (the browser turns codes into sentences). */
export function parseRegistration(body: unknown): Registration | { code: string } {
  const b = (body ?? {}) as Record<string, unknown>
  const phone = typeof b.phone === 'string' ? b.phone : ''
  const name = typeof b.name === 'string' ? b.name.trim() : ''
  const password = typeof b.password === 'string' ? b.password : ''

  if (!isIndianMobile(phone)) return { code: 'invalid_phone' }
  if (password.length < PASSWORD_MIN || password.length > 200) return { code: 'weak_password' }
  const site = subdomainFromName(name)
  if (RESERVED_SUBDOMAINS.has(site)) return { code: 'name_reserved' }
  if (!name || name.length > NAME_MAX || subdomainProblem(site)) return { code: 'invalid_name' }
  return { phone: normalizePhone(phone), name, password }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

/** A short, safe description of what the database or Auth answered, so a failure can be traced. */
function why(step: string, status: number | null, text = ''): string {
  if (status === null) return `${step}: no response`
  let message = text
  try {
    const body = JSON.parse(text) as { message?: string; msg?: string; error_description?: string }
    message = body.message ?? body.msg ?? body.error_description ?? text
  } catch { /* not JSON */ }
  console.error(`[register] ${step} failed: ${status} ${text}`)
  return `${step} (${status}): ${message.slice(0, 160)}`
}

const REFUSALS: Record<string, number> = {
  not_invited: 403, not_active: 403, already_registered: 409, name_taken: 409,
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env, waitUntil }) => {
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !env.VITE_SUPABASE_URL) return json({ code: 'unavailable' }, 503)

  const parsed = parseRegistration(await request.json().catch(() => null))
  if ('code' in parsed) return json(parsed, 400)

  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
  }
  const call = (path: string, init: RequestInit) => fetch(`${env.VITE_SUPABASE_URL}${path}`, { ...init, headers })
  const rpc = (name: string, args: unknown) => call(`/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) })

  try {
    // 1. Only numbers FindHouse added, and not twice.
    const check = await rpc('broker_register_check', { check_phone: parsed.phone })
    if (!check.ok) return json({ code: 'unavailable', detail: why('check', check.status, await check.text()) }, 500)
    const status = (await check.json()) as string
    if (status !== 'invited') return json({ code: status }, REFUSALS[status] ?? 403)

    // 2. The login: the number as the name, the password they chose, no confirmation email.
    const created = await call('/auth/v1/admin/users', {
      method: 'POST',
      body: JSON.stringify({ email: brokerEmail(parsed.phone), password: parsed.password, email_confirm: true }),
    })
    if (!created.ok) {
      const raw = await created.text()
      const err = (() => { try { return JSON.parse(raw) as { error_code?: string } } catch { return {} as { error_code?: string } } })()
      if (err.error_code === 'email_exists') return json({ code: 'already_registered' }, 409)
      return json({ code: 'unavailable', detail: why('create login', created.status, raw) }, 500)
    }
    const user = (await created.json()) as { id: string }

    // 3. Attach it to the broker and save the name and site name. If that is refused, undo the login.
    const link = await rpc('broker_link_auth_user', { reg_phone: parsed.phone, reg_user_id: user.id, reg_name: parsed.name })
    const linkText = await link.text()
    const outcome = link.ok ? (JSON.parse(linkText) as string) : 'unavailable'
    if (outcome !== 'registered') {
      await call(`/auth/v1/admin/users/${user.id}`, { method: 'DELETE' })
      if (outcome === 'unavailable') return json({ code: 'unavailable', detail: why('link', link.status, linkText) }, 500)
      return json({ code: outcome }, REFUSALS[outcome] ?? 400)
    }
    waitUntil(sendWelcome(env, parsed.phone, parsed.name))
    return json({ ok: true, subdomain: subdomainFromName(parsed.name) }, 201)
  } catch (err) {
    console.error('[register] failed', err)
    return json({ code: 'unavailable', detail: `error: ${err instanceof Error ? err.message : 'unknown'}` }, 500)
  }
}
