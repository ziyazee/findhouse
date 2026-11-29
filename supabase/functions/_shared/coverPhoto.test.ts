import { describe, expect, it } from 'vitest'
import { pickCover, type CoverCandidate } from './coverPhoto.ts'

const photo = (id: string, category: string | null, confidence: number | null, displayOrder: number): CoverCandidate =>
  ({ id, category, confidence, displayOrder })

describe('pickCover', () => {
  it('prefers the living room, then the outside of the building', () => {
    expect(pickCover([photo('bed', 'BEDROOM', 0.99, 0), photo('liv', 'LIVING_ROOM', 0.8, 1)])).toBe('liv')
    expect(pickCover([photo('bed', 'BEDROOM', 0.99, 0), photo('ext', 'EXTERIOR', 0.7, 1)])).toBe('ext')
  })

  it('takes the most confident photo of a room, then the broker’s order', () => {
    expect(pickCover([photo('a', 'LIVING_ROOM', 0.8, 0), photo('b', 'LIVING_ROOM', 0.95, 1)])).toBe('b')
    expect(pickCover([photo('a', 'KITCHEN', 0.9, 3), photo('b', 'KITCHEN', 0.9, 1)])).toBe('b')
  })

  it('falls back to the first photo when no good room is shown, and to nothing without photos', () => {
    expect(pickCover([photo('plan', 'FLOOR_PLAN', 0.99, 1), photo('wc', 'BATHROOM', 0.9, 0), photo('new', null, null, 2)])).toBe('wc')
    expect(pickCover([])).toBeNull()
  })
})
