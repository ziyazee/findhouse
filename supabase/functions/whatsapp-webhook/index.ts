import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { classifyMessage, isHello } from '../_shared/messageClassifier.ts'
import {
  getOpenSession,
  recordMessage,
  setMediaResult,
  saveArrivalRoom,
  finalizeSession,
  isDuplicate,
} from '../_shared/sessionManager.ts'
import { classifyPhoto } from '../_shared/imageClassifier.ts'
import {
  verifyWebhookSignature,
  downloadWAMedia,
  mimeToExtension,
  sendWAMessage,
} from '../_shared/whatsappClient.ts'
import { resolveBroker } from '../_shared/brokerManager.ts'
import { decide, type SessionState } from '../_shared/conversation.ts'
import { uploadToR2 } from '../_shared/r2Client.ts'
import type { WAWebhookPayload, WAMessage, WALocation, WAStatus, ParsedMessage } from '../_shared/types.ts'

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

/** Keeps the function alive for work that outlasts the response (media downloads and uploads). */
function runInBackground(task: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
  runtime?.waitUntil(task)
}

Deno.serve(async (req: Request) => {
  // ── GET: Meta webhook verification handshake ──────────────────────────────
  if (req.method === 'GET') {
    const url = new URL(req.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')

    if (mode === 'subscribe' && token === Deno.env.get('WHATSAPP_VERIFY_TOKEN')) {
      console.log('[webhook] Verification handshake accepted')
      return new Response(challenge ?? '', { status: 200 })
    }
    return new Response('Forbidden', { status: 403 })
  }

  // ── POST: Incoming message ────────────────────────────────────────────────
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  // Always respond 200 to Meta immediately — process async
  const rawBody = await req.text()

  // Verify HMAC signature
  const signature = req.headers.get('x-hub-signature-256')
  const valid = await verifyWebhookSignature(rawBody, signature)
  if (!valid) {
    console.warn('[webhook] Invalid signature — rejecting request')
    return new Response('Unauthorized', { status: 401 })
  }

  // Process in background so Meta gets the 200 fast
  runInBackground(processWebhook(rawBody).catch((err) =>
    console.error('[webhook] Background processing error:', err),
  ))

  return new Response('OK', { status: 200 })
})

async function processWebhook(rawBody: string) {
  let payload: WAWebhookPayload
  try {
    payload = JSON.parse(rawBody)
  } catch {
    console.error('[webhook] Failed to parse payload')
    return
  }

  if (payload.object !== 'whatsapp_business_account') return

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue
      for (const s of change.value.statuses ?? []) logDeliveryStatus(s)
      for (const msg of change.value.messages ?? []) {
        await handleMessage(msg).catch((err) =>
          console.error(`[webhook] Error handling message ${msg.id}:`, err),
        )
      }
    }
  }
}

const NOT_ONBOARDED = `Hi, thanks for visiting *FindHouse*.

Your number is not onboarded yet. Please contact us to get it added first:

7975948093

Team FindHouse`

const NOT_REGISTERED = `Hi, your number is onboarded on *FindHouse*.

Please complete your registration first:
https://findhouse.in/register

Team FindHouse`

/**
 * Sends this notice the first time only. The claim is released if WhatsApp rejects the send,
 * so a later message can try again. A second message after a successful send stays silent.
 */
async function replyOnce(phone: string, kind: 'not_onboarded' | 'not_registered' | 'welcome', text: string) {
  const { data, error } = await db.rpc('claim_gate_reply', { notice_phone: phone, notice_kind: kind })
  if (error) throw new Error(`[webhook] Could not claim ${kind} for ${phone}: ${error.message}`)
  if (data !== true) {
    console.log(`[webhook] ${kind} already sent to ${phone}`)
    return
  }
  try {
    await sendWAMessage(phone, text, false)
    console.log(`[webhook] Sent ${kind} to ${phone}`)
  } catch (err) {
    await db.from('whatsapp_gate_replies').delete().eq('phone', phone).eq('kind', kind)
    throw err
  }
}

/** The broker's public page. Subdomain when they have one, otherwise the /b/<id> fallback. */
function brokerPageUrl(broker: { id: string; subdomain: string | null }): string {
  const domain = Deno.env.get('SITE_DOMAIN') || 'findhouse.in'
  if (broker.subdomain) return `https://${broker.subdomain}.${domain}`
  const app = (Deno.env.get('APP_URL') || `https://${domain}`).replace(/\/+$/, '')
  return `${app}/b/${broker.id}`
}

function welcomeText(broker: { name: string; id: string; subdomain: string | null }): string {
  const name = broker.name || 'there'
  return `Hi ${name}!

Welcome to *FindHouse* 🏡

We're excited to have you on board!

Your account is all set. Creating a listing takes just a minute:

📸 Step 1: Send the media
Photos and videos of the property.

📝 Step 2: Send the details
A rough message is fine: rent or price, location, size, furnishing, floor and anything else.

✅ Step 3: Send "done"
Once everything has finished uploading.

We will reply with your listing page link and a link to manage it.

⚠️ Important: wait until all your photos show as sent before you type "done", so none are missed.

🌐 Your FindHouse Page: ${brokerPageUrl(broker)}

Team FindHouse 🏡`
}

function logDeliveryStatus(s: WAStatus) {
  const why = (s.errors ?? []).map((e) => `${e.code} ${e.title}${e.error_data?.details ? ` — ${e.error_data.details}` : ''}`).join('; ')
  const line = `[webhook] Reply ${s.id} to ${s.recipient_id}: ${s.status}${why ? ` (${why})` : ''}`
  if (s.status === 'failed') console.error(line)
  else console.log(line)
}

async function handleMessage(msg: WAMessage) {
  const fromNumber = msg.from  // E.164 format

  console.log(`[webhook] Message from ${fromNumber} — type: ${msg.type}, id: ${msg.id}`)

  // ── 1. Resolve broker (invite-only: numbers added in the admin page) ──────
  const broker = await resolveBroker(db, fromNumber)

  if (!broker) {
    await replyOnce(fromNumber, 'not_onboarded', NOT_ONBOARDED)
    return
  }

  if (broker.status !== 'ACTIVE') {
    console.log(`[webhook] Broker ${fromNumber} is ${broker.status} — message rejected`)
    return
  }

  if (!broker.registered) {
    await replyOnce(fromNumber, 'not_registered', NOT_REGISTERED)
    return
  }

  const brokerId: string = broker.id

  // ── 2. Deduplicate ────────────────────────────────────────────────────────
  if (await isDuplicate(db, msg.id)) {
    console.log(`[webhook] Duplicate message skipped: ${msg.id}`)
    return
  }

  // ── 3. Classify ──────────────────────────────────────────────────────────
  const classification = classifyMessage(msg)
  console.log(`[webhook] Classification: ${classification}`)

  // First hello from a registered broker. A later hi does not send it again, and the hello is not a listing.
  if (isHello(msg.text?.body ?? '')) await replyOnce(fromNumber, 'welcome', welcomeText(broker))

  // ── 4. Decide: keep it, build, or ignore (see _shared/conversation.ts) ───
  const open = await getOpenSession(db, brokerId)
  const session: SessionState = !open ? 'none' : open.status === 'PROCESSING' ? 'processing' : 'collecting'
  const state = { plan: broker.plan, trialUsed: broker.trialUsed }
  const decision = decide(state, classification, session)
  console.log(`[webhook] ${broker.plan} broker, session ${session}:`, decision)

  if (!decision.store) return

  // ── 5. Record it at once, before fetching any photo, so a build in progress knows it is coming ───────────────
  const waMediaId = getMediaId(msg)
  const parsed: ParsedMessage = {
    waMessageId: msg.id,
    fromNumber,
    type: msg.location ? 'text' : msg.type,
    classification,
    textContent: msg.location ? locationText(msg.location) : msg.text?.body ?? null,
    caption:     msg.image?.caption ?? null,
    waMediaId,
    mimeType: getMediaMime(msg),
    receivedAt: new Date(parseInt(msg.timestamp) * 1000),
  }

  // The submission can close between the lookup above and now; the message then opens the next one, if it may.
  const recorded = await recordMessage(db, brokerId, fromNumber, decide(state, classification, 'none').store, parsed)
  if (!recorded) {
    console.log(`[webhook] Message ${msg.id} not recorded (already recorded, or nothing open to add it to)`)
    return
  }
  console.log(`[webhook] Message ${msg.id} recorded in ${recorded.status} submission ${recorded.id}`)

  // ── 6. Fetch the photo or video, then sort a photo into its room ─────────
  if (waMediaId) {
    const stored = await storeMedia(msg.id, recorded.id, waMediaId)
    if (stored && msg.type === 'image') runInBackground(sortPhoto(msg.id, stored))
  }

  // ── 7. "done": build now. The submission keeps taking messages until the reply goes out ─────────────────────
  if (decision.finalize && recorded.status === 'COLLECTING') await buildListing(recorded.id)
}

interface StoredMedia { path: string; data: Uint8Array; mimeType: string }

/**
 * Copies a photo or video from WhatsApp to storage, trying twice. Its message is marked ready or failed either way.
 * Returns the stored file, still in memory, so a photo can be sorted without downloading it again.
 */
async function storeMedia(waMessageId: string, sessionId: string, waMediaId: string): Promise<StoredMedia | null> {
  let stored: StoredMedia | null = null
  for (let attempt = 1; attempt <= 2 && !stored; attempt++) {
    try {
      const { bytes, mimeType } = await downloadWAMedia(waMediaId)
      const path = `submissions/${sessionId}/${waMessageId}.${mimeToExtension(mimeType)}`
      const result = await uploadToR2(path, bytes, mimeType)
      if (result.success) stored = { path, data: bytes, mimeType }
      else console.warn(`[webhook] Media upload failed (attempt ${attempt}): ${result.error}`)
    } catch (err) {
      console.warn(`[webhook] Media download failed (attempt ${attempt}): ${err}`)
    }
  }
  await setMediaResult(db, waMessageId, stored && { path: stored.path, bytes: stored.data.length })
  console.log(`[webhook] Media for ${waMessageId} ${stored ? `stored at ${stored.path} (${stored.data.length} bytes)` : 'failed'}`)
  return stored
}

/**
 * Sorts a stored photo into its room. Never throws: if it fails, the photo stays without a room and classify-images
 * sorts it at the end of the build or in its next sweep.
 */
async function sortPhoto(waMessageId: string, photo: StoredMedia) {
  try {
    const room = await classifyPhoto({ bytes: photo.data, mimeType: photo.mimeType })
    await saveArrivalRoom(db, waMessageId, photo.path, room)
    console.log(`[webhook] Photo ${waMessageId} is ${room.category} (${room.confidence})`)
  } catch (err) {
    console.warn(`[webhook] Could not sort photo ${waMessageId}, left for classify-images: ${err}`)
  }
}

/** Moves the submission to PROCESSING and starts process-submission, which builds the listing and replies. */
async function buildListing(sessionId: string) {
  if (!(await finalizeSession(db, sessionId))) {
    console.log(`[webhook] Session ${sessionId} was already finalized — not building it twice`)
    return
  }
  console.log(`[webhook] Session ${sessionId} finalized — triggering processing`)

  // Awaited so the function isn't shut down before the request goes out. process-submission answers at once and
  // builds in the background.
  const processUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/process-submission`
  const res = await fetch(processUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
    },
    body: JSON.stringify({ sessionId }),
  }).catch((err) => { console.error('[webhook] Failed to invoke process-submission:', err); return null })
  if (res) console.log(`[webhook] process-submission answered ${res.status} for session ${sessionId}`)
}

/**
 * A location pin as text with a Google Maps link, so the extractor reads it and process-submission
 * saves the link on the property, where the public page shows it as a map.
 */
function locationText(loc: WALocation): string {
  const place = [loc.name, loc.address].filter(Boolean).join(', ')
  return `Location: https://www.google.com/maps?q=${loc.latitude},${loc.longitude}${place ? ` (${place})` : ''}`
}

function getMediaId(msg: WAMessage): string | null {
  return msg.image?.id ?? msg.video?.id ?? msg.document?.id ?? msg.audio?.id ?? null
}

function getMediaMime(msg: WAMessage): string | null {
  return (
    msg.image?.mime_type ??
    msg.video?.mime_type ??
    msg.document?.mime_type ??
    msg.audio?.mime_type ??
    null
  )
}
