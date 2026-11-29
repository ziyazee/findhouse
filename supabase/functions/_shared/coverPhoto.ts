export interface CoverCandidate {
  id: string
  category: string | null
  confidence: number | null
  displayOrder: number
}

/** Rooms that make a good first impression, best first. */
const COVER_ROOMS = ['LIVING_ROOM', 'EXTERIOR', 'BEDROOM', 'KITCHEN', 'DINING', 'BALCONY']

/**
 * The listing's cover photo: the most confident photo of the best room on offer, the broker's first photo among
 * equals, or simply the first photo when none shows one of those rooms. Null when there are no photos.
 */
export function pickCover(photos: CoverCandidate[]): string | null {
  const rank = (p: CoverCandidate) => {
    const i = COVER_ROOMS.indexOf(p.category?.toUpperCase() ?? '')
    return i >= 0 ? i : COVER_ROOMS.length
  }
  const confidence = (p: CoverCandidate) => (rank(p) < COVER_ROOMS.length ? p.confidence ?? 0 : 0)
  const best = [...photos].sort(
    (a, b) => rank(a) - rank(b) || confidence(b) - confidence(a) || a.displayOrder - b.displayOrder,
  )[0]
  return best?.id ?? null
}
