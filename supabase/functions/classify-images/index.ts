/**
 * classify-images — Edge Function
 *
 * Sorts photos that still have no room. Most WhatsApp photos are sorted by the webhook as they arrive; this catches
 * the rest, so no photo is left unsorted:
 *   POST { propertyId }  — that listing's photos; process-submission calls it once at the end of a build.
 *   POST { sweep: true } — any listing's photos, oldest first; the cron job in migration 027 calls it every 5 minutes.
 *                          Answers at once and works in the background.
 *
 * Only photos with no room are sorted, so a room the broker picked is never replaced and no photo is sent twice.
 * A photo that fails is tried again by later runs, up to MAX_ATTEMPTS failures.
 */

import { createClient }   from 'https://esm.sh/@supabase/supabase-js@2'
import { classifyPhoto, estimateCost, guessMimeType, imageModel, type Usage } from '../_shared/imageClassifier.ts'

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
)

const R2_PUBLIC_URL = Deno.env.get('R2_PUBLIC_URL')!
const CONCURRENCY   = parseInt(Deno.env.get('CLASSIFY_CONCURRENCY') ?? '6')

/** A photo that has failed this many times is left as it is. */
const MAX_ATTEMPTS = 5
/** A run that started this long ago and never finished has crashed: another may take the listing over. */
const STALE_RUN_MS = 5 * 60 * 1000
/** The sweep leaves photos this new alone: the webhook or a build may still be sorting them. */
const SWEEP_MIN_AGE_MS = 2 * 60 * 1000
/** Sweep stops starting new listings after this, well inside the edge function's time limit. */
const SWEEP_BUDGET_MS = 100_000
const SWEEP_BATCH = 200

/** Keeps the function alive for the sweep after it has answered. */
function runInBackground(task: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
  runtime?.waitUntil(task)
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 })

  let body: { propertyId?: string; sweep?: boolean }
  try {
    body = await req.json()
  } catch (err) {
    return new Response(String(err), { status: 400 })
  }

  if (body.sweep) {
    runInBackground(sweep().catch((err) => console.error('[classify-images] Sweep crashed:', err)))
    return json({ ok: true, sweeping: true }, 202)
  }
  if (!body.propertyId) return new Response('propertyId is required', { status: 400 })

  try {
    return json({ ok: true, ...(await classifyListing(body.propertyId)) })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    console.error(`[classify-images] Fatal error for ${body.propertyId}: ${reason}`)
    return json({ ok: false, error: reason }, 500)
  }
})

// ── Sweep ─────────────────────────────────────────────────────────────────────

async function sweep(): Promise<void> {
  const startedAt = Date.now()
  const { data, error } = await db
    .from('property_media')
    .select('property_id')
    .eq('media_type', 'image')
    .is('category', null)
    .lt('classify_attempts', MAX_ATTEMPTS)
    .lt('created_at', new Date(Date.now() - SWEEP_MIN_AGE_MS).toISOString())
    .order('created_at', { ascending: true })
    .limit(SWEEP_BATCH)
  if (error) throw new Error(`Failed to find unsorted photos: ${error.message}`)

  const listings = [...new Set((data ?? []).map((r) => r.property_id as string))]
  if (!listings.length) return
  console.log(`[classify-images] Sweep: ${listings.length} listing(s) with unsorted photos`)

  for (const propertyId of listings) {
    if (Date.now() - startedAt > SWEEP_BUDGET_MS) {
      console.log('[classify-images] Sweep out of time — the rest go in the next one')
      return
    }
    await classifyListing(propertyId).catch((err) =>
      console.error(`[classify-images] Sweep failed for ${propertyId}: ${err instanceof Error ? err.message : err}`),
    )
  }
}

// ── One listing ───────────────────────────────────────────────────────────────

interface ListingResult {
  status:     'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED' | 'SKIPPED'
  classified: number
  failed:     number
}

async function classifyListing(propertyId: string): Promise<ListingResult> {
  const { data: photos, error } = await db
    .from('property_media')
    .select('id, storage_path, classify_attempts')
    .eq('property_id', propertyId)
    .eq('media_type', 'image')
    .is('category', null)
    .lt('classify_attempts', MAX_ATTEMPTS)
    .order('display_order', { ascending: true })
  if (error) throw new Error(`Failed to fetch photos: ${error.message}`)
  if (!photos?.length) return { status: 'COMPLETED', classified: 0, failed: 0 }

  if (!(await claim(propertyId))) {
    console.log(`[classify-images] ${propertyId} is being sorted by another run — skipping`)
    return { status: 'SKIPPED', classified: 0, failed: 0 }
  }

  const startedAt = Date.now()
  const usage: Usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }
  const errors: string[] = []
  let classified = 0

  await runBounded(photos, async (photo) => {
    try {
      const res = await fetch(`${R2_PUBLIC_URL}/${photo.storage_path}`)
      if (!res.ok) throw new Error(`download failed: ${res.status}`)
      const room = await classifyPhoto({
        bytes: new Uint8Array(await res.arrayBuffer()),
        mimeType: res.headers.get('content-type')?.startsWith('image/')
          ? res.headers.get('content-type')!
          : guessMimeType(photo.storage_path),
      })
      usage.prompt_tokens += room.usage?.prompt_tokens ?? 0
      usage.completion_tokens += room.usage?.completion_tokens ?? 0
      usage.total_tokens += room.usage?.total_tokens ?? 0

      // Only if still without a room: the broker may have picked one meanwhile.
      const { error: saveError } = await db
        .from('property_media')
        .update({ category: room.category, ai_description: room.description, ai_confidence: room.confidence })
        .eq('id', photo.id)
        .is('category', null)
      if (saveError) throw new Error(`save failed: ${saveError.message}`)
      classified++
    } catch (err) {
      errors.push(`${photo.storage_path}: ${err instanceof Error ? err.message : err}`)
      await db.from('property_media').update({ classify_attempts: photo.classify_attempts + 1 }).eq('id', photo.id)
    }
  }, CONCURRENCY)

  const failed = photos.length - classified
  const status = failed === 0 ? 'COMPLETED' : classified === 0 ? 'FAILED' : 'PARTIAL_FAILURE'
  const model = imageModel()
  await db.from('properties').update({
    image_classification_status: status,
    image_classification_metadata: {
      model,
      classified_images:  classified,
      failed_images:      failed,
      prompt_tokens:      usage.prompt_tokens,
      completion_tokens:  usage.completion_tokens,
      total_tokens:       usage.total_tokens,
      estimated_cost_usd: estimateCost(usage, model),
      duration_ms:        Date.now() - startedAt,
      processed_at:       new Date().toISOString(),
      errors:             errors.slice(0, 10),
    },
  }).eq('id', propertyId)

  console.log(`[classify-images] ${propertyId}: ${status} — ${classified}/${photos.length} in ${Date.now() - startedAt}ms`)
  return { status, classified, failed }
}

/** Marks the listing as being sorted, unless a run that is still alive already has (claim_photo_sorting, migration 027). */
async function claim(propertyId: string): Promise<boolean> {
  const { data, error } = await db.rpc('claim_photo_sorting', {
    p_property_id: propertyId,
    p_stale_seconds: STALE_RUN_MS / 1000,
  })
  if (error) throw new Error(`Failed to claim listing: ${error.message}`)
  return data === true
}

// ── Bounded concurrency helper ────────────────────────────────────────────────

async function runBounded<T>(items: T[], fn: (item: T) => Promise<void>, concurrency: number): Promise<void> {
  let idx = 0
  async function worker() {
    while (idx < items.length) await fn(items[idx++])
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}
