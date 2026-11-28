import { describe, expect, it } from 'vitest'
import { fieldLabel, lifetime, listingStatusLabel, timeAgo } from './adminFormat'

describe('fieldLabel', () => {
  it('names recorded fields the way the app does', () => {
    expect(fieldLabel('built_up_area')).toBe('Built-up area')
    expect(fieldLabel('room')).toBe('Photo rooms')
    expect(fieldLabel('some_new_column')).toBe('Some new column')
  })
})

describe('listingStatusLabel', () => {
  it('never shows database values', () => {
    expect(listingStatusLabel('available')).toBe('Active')
    expect(listingStatusLabel('deleted')).toBe('Deleted')
  })
})

describe('timeAgo', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')

  it('counts up from minutes to days', () => {
    expect(timeAgo(null, now)).toBe('Never')
    expect(timeAgo('2026-11-29T11:59:50Z', now)).toBe('Just now')
    expect(timeAgo('2026-11-29T11:15:00Z', now)).toBe('45 min ago')
    expect(timeAgo('2026-11-29T07:00:00Z', now)).toBe('5 h ago')
    expect(timeAgo('2026-11-25T12:00:00Z', now)).toBe('4 d ago')
  })
})

describe('lifetime', () => {
  it('says how long a deleted listing lasted', () => {
    expect(lifetime('2026-11-29T10:00:00Z', '2026-11-29T10:40:00Z')).toBe('40 min')
    expect(lifetime('2026-11-29T00:00:00Z', '2026-11-29T05:00:00Z')).toBe('5 h')
    expect(lifetime('2026-11-20T00:00:00Z', '2026-11-23T00:00:00Z')).toBe('3 d')
  })
})
