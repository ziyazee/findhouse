import type { ExtractedProperty } from './types.ts'

// Matches the shape returned by getSessionMessages (aliased column names)
interface SessionMessage {
  message_type: string
  content: string | null       // text_body aliased
  storage_path: string | null  // media_storage_path aliased
}

const EXTRACTION_PROMPT = `You are a real estate data extraction assistant. A property broker has sent you messages and media about a property via WhatsApp. Extract all available property information from the messages below and return it as valid JSON.

Rules:
- Never invent or guess missing information. Leave unavailable fields as null.
- If the broker did not mention a field, it must be null.
- Preserve the original values exactly (e.g. prices, area measurements).
- For amenities, return a flat array of strings (e.g. ["Swimming pool", "Gym", "Parking"]).
- For listingType: use "sale" if it's a property for sale/purchase, "rent" if it's for rent/lease.
- For description: write a concise 2-3 sentence summary using only information provided.
- propertyType examples: Apartment, Villa, Independent House, Plot, Commercial Space, Office, Shop, Warehouse.

Return ONLY valid JSON matching this exact schema. No other text:
{
  "title": "string — short descriptive title",
  "propertyType": "string",
  "listingType": "sale" | "rent",
  "price": number | null,
  "deposit": number | null,
  "location": "string — city or area" | null,
  "locality": "string — neighbourhood or street" | null,
  "bedrooms": number | null,
  "bathrooms": number | null,
  "balconies": number | null,
  "builtUpArea": number | null,
  "carpetArea": number | null,
  "furnishing": "unfurnished" | "semi-furnished" | "fully-furnished" | null,
  "floor": "string" | null,
  "totalFloors": number | null,
  "parking": "string" | null,
  "moveInDate": "string — e.g. 'immediate', 'flexible', '1st January', 'flexible from immediate to 1 month'" | null,
  "amenities": ["string"],
  "description": "string" | null,
  "other": { "key": "value" } | null — any additional property details not covered above (e.g. facing direction, age of property, water supply, maintenance charge)
}

For rentals, when the broker mentions them, put these terms in "other" under exactly these keys:
- "preferredTenants": who the home is for, e.g. "Family", "Bachelors", "Company lease", "Anyone"
- "petsAllowed": true | false
- "nonVegAllowed": true | false
- "lockInPeriod": e.g. "11 months"
- "noticePeriod": e.g. "1 month"
- "brokerage": e.g. "1 month rent", "No brokerage"`

/** Reads the broker's texts only: photos are sorted into rooms separately and don't add details. */
export async function extractPropertyData(messages: SessionMessage[]): Promise<ExtractedProperty> {
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set')

  const textMessages = messages
    .filter((m) => m.message_type === 'text' && m.content)
    .map((m) => m.content!)
    .join('\n\n')
  if (!textMessages) throw new Error('No text messages to extract from — session has no property information')

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 4096,
      system: EXTRACTION_PROMPT,
      messages: [{ role: 'user', content: [{ type: 'text', text: `Broker messages:\n${textMessages}` }] }],
    }),
  })

  if (!response.ok) {
    const err = await response.text()
    throw new Error(`Claude API error ${response.status}: ${err}`)
  }

  const result = await response.json()
  const textBlock = (result.content ?? []).find((b: { type: string }) => b.type === 'text')
  const rawText: string = textBlock?.text ?? ''

  try {
    // Strip any accidental markdown code fences
    const jsonText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
    return JSON.parse(jsonText) as ExtractedProperty
  } catch {
    throw new Error(`Failed to parse Claude response as JSON: ${rawText.slice(0, 200)}`)
  }
}
