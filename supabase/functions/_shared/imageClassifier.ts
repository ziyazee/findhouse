/**
 * OpenAI Vision room classifier, one photo per request.
 *
 * Each photo is judged on its own: in a batch, similar neighbours swayed the model and answers could land on the
 * wrong photo. Requests run in parallel, and the per-photo image cost is the same either way.
 *
 * Model: OPENAI_IMAGE_MODEL, default gpt-6-luna with reasoning off (a room label needs no deliberation).
 * Detail: "low" — the photo is downscaled to 512×512, enough to tell rooms apart.
 */

export type ImageCategory =
  | 'LIVING_ROOM'
  | 'DINING'
  | 'BEDROOM'
  | 'KITCHEN'
  | 'BATHROOM'
  | 'LAUNDRY'
  | 'BALCONY'
  | 'EXTERIOR'
  | 'FLOOR_PLAN'
  | 'AMENITIES'
  | 'PARKING'
  | 'OTHER'

export interface PhotoInput {
  bytes:    Uint8Array
  mimeType: string    // image/jpeg | image/png | image/webp
}

export interface Usage {
  prompt_tokens:     number
  completion_tokens: number
  total_tokens:      number
}

export interface PhotoRoom {
  category:    ImageCategory
  description: string   // short factual description — no invented details
  confidence:  number   // 0–1
  usage:       Usage
  model:       string
}

const DEFAULT_MODEL = 'gpt-6-luna'
const MAX_RETRIES = 2
const REQUEST_TIMEOUT_MS = 30_000

const VALID_CATEGORIES: ImageCategory[] = [
  'LIVING_ROOM', 'DINING', 'BEDROOM', 'KITCHEN', 'BATHROOM', 'LAUNDRY',
  'BALCONY', 'EXTERIOR', 'FLOOR_PLAN', 'AMENITIES', 'PARKING', 'OTHER',
]

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    category:    { type: 'string', enum: VALID_CATEGORIES },
    description: { type: 'string' },
    confidence:  { type: 'number' },
  },
  required: ['category', 'description', 'confidence'],
  additionalProperties: false,
}

const SYSTEM_PROMPT = `You are a real estate image classifier. You receive one property photo and return structured JSON.

CATEGORIES (use exactly one):
- BEDROOM: any room with a bed visible, even if a wardrobe, desk or window is the main subject
- LIVING_ROOM: living/sitting room (sofas, coffee table, TV area) with no bed
- DINING: dining table with chairs, including a dining corner of a living room
- KITCHEN: kitchen area; classify as KITCHEN even if only partially visible
- BATHROOM: any photo showing a toilet, shower, bathtub or wash basin in a tiled wet area
- LAUNDRY: washing machine, dryer or utility area
- BALCONY: balcony, terrace or outdoor area attached to a unit
- EXTERIOR: building facade, entrance, street view, garden, compound
- FLOOR_PLAN: architectural drawing or floor plan diagram
- AMENITIES: gym, pool, clubhouse, playground or shared facilities
- PARKING: parking space, garage, carport
- OTHER: last resort, only when the image shows none of the rooms above

Rules:
- Name the room from what is actually in the photo. A bed means BEDROOM; a sofa and TV without a bed mean LIVING_ROOM.
- The category must agree with the description: a description naming a bedroom means BEDROOM.
- Confidence is your probability estimate (0.0 to 1.0).
- Description must be factual and short (max 12 words). Do not invent details not visible.`

/** Base64 without a data-URI prefix, built in chunks so large photos don't stall. */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export function guessMimeType(storagePath: string): string {
  const ext = storagePath.split('.').pop()?.toLowerCase()
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg',
    png: 'image/png',  webp: 'image/webp',
  }
  return map[ext ?? ''] ?? 'image/jpeg'
}

export function imageModel(): string {
  return Deno.env.get('OPENAI_IMAGE_MODEL') || DEFAULT_MODEL
}

/** Older models take no reasoning setting; keeping them usable lets OPENAI_IMAGE_MODEL roll back to one. */
const takesReasoning = (model: string) => !/^gpt-4/.test(model)

/** The room one photo shows. Retries rate limits, server errors and timeouts; throws when it can't get an answer. */
export async function classifyPhoto(photo: PhotoInput): Promise<PhotoRoom> {
  const apiKey = Deno.env.get('OPENAI_API_KEY')
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set')
  const model = imageModel()

  const body = JSON.stringify({
    model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Classify this property photo.' },
          { type: 'image_url', image_url: { url: `data:${photo.mimeType};base64,${toBase64(photo.bytes)}`, detail: 'low' } },
        ],
      },
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'property_photo_room', strict: true, schema: RESPONSE_SCHEMA },
    },
    max_completion_tokens: 300,
    ...(takesReasoning(model) && { reasoning_effort: 'none' }),
  })

  let lastError: Error | null = null

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      // Exponential back-off: 2s, 4s
      await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)))
    }

    let res: Response
    try {
      res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch (err) {
      lastError = new Error(`OpenAI request failed: ${err instanceof Error ? err.message : err}`)
      continue
    }

    if (res.status === 429 || res.status >= 500) {
      lastError = new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 200)}`)
      continue
    }
    if (!res.ok) throw new Error(`OpenAI API error ${res.status}: ${(await res.text()).slice(0, 400)}`)

    const json = await res.json() as { model: string; usage: Usage; choices: Array<{ message: { content: string } }> }
    const raw = json.choices?.[0]?.message?.content ?? ''
    let parsed: { category: ImageCategory; description: string; confidence: number }
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error(`Failed to parse OpenAI response as JSON: ${raw.slice(0, 200)}`)
    }
    if (!VALID_CATEGORIES.includes(parsed.category)) throw new Error(`OpenAI returned an unknown room: ${parsed.category}`)

    return {
      category:    parsed.category,
      description: parsed.description,
      confidence:  Math.min(1, Math.max(0, Number(parsed.confidence) || 0)),
      usage:       json.usage,
      model:       json.model,
    }
  }

  throw lastError ?? new Error('OpenAI classification failed after retries')
}

/** USD per 1M tokens, by model name prefix. */
const PRICES: Array<[prefix: string, input: number, output: number]> = [
  ['gpt-6-luna', 0.10, 0.50],
  ['gpt-4o-mini', 0.15, 0.60],
]

/** An approximate USD cost for a run; 0 for a model without a known price. */
export function estimateCost(usage: Pick<Usage, 'prompt_tokens' | 'completion_tokens'>, model: string): number {
  const price = PRICES.find(([prefix]) => model.startsWith(prefix))
  if (!price) return 0
  const cost = (usage.prompt_tokens * price[1] + usage.completion_tokens * price[2]) / 1_000_000
  return parseFloat(cost.toFixed(6))
}
