import { describe, expect, it } from 'vitest'
import { isAuthorized, parseNewNumber, toAdminBroker, toAdminListing, type BrokerRow, type StatsRow } from './brokers'

describe('isAuthorized', () => {
  it('accepts only the exact secret', async () => {
    expect(await isAuthorized('Bearer s3cret', 's3cret')).toBe(true)
    expect(await isAuthorized('Bearer s3cret ', 's3cret')).toBe(false)
    expect(await isAuthorized('Bearer nope', 's3cret')).toBe(false)
    expect(await isAuthorized('s3cret', 's3cret')).toBe(false)
    expect(await isAuthorized(null, 's3cret')).toBe(false)
  })

  it('refuses everything when no secret is configured', async () => {
    expect(await isAuthorized('Bearer ', undefined)).toBe(false)
    expect(await isAuthorized('Bearer anything', '')).toBe(false)
  })
})

describe('parseNewNumber', () => {
  it('stores numbers the way brokers are looked up', () => {
    expect(parseNewNumber({ phone: '+91 98765-43210' })).toBe('919876543210')
    expect(parseNewNumber({ phone: '09876543210' })).toBe('919876543210')
  })

  it.each([{ phone: '12345' }, { phone: '' }, {}, null, { phone: 9876543210 }])('rejects %j', (body) => {
    expect(parseNewNumber(body)).toBeNull()
  })
})

describe('toAdminBroker', () => {
  const row: BrokerRow = {
    id: 'b1', phone: '919876543210', name: ' Rubbing ', subdomain: 'rubbing', status: 'ACTIVE', plan: 'trial',
    created_at: '2026-11-23T00:00:00Z', auth_user_id: null,
  }

  it('marks a broker registered once they have a login', () => {
    expect(toAdminBroker(row).registered).toBe(false)
    expect(toAdminBroker({ ...row, auth_user_id: 'u1' }).registered).toBe(true)
  })

  it('trims the name and leaves it empty when there is none', () => {
    expect(toAdminBroker(row).name).toBe('Rubbing')
    expect(toAdminBroker({ ...row, name: '  ' }).name).toBeNull()
  })

  it('gives a broker without activity zeros', () => {
    expect(toAdminBroker(row).stats).toMatchObject({ listingsCreated: 0, edits: 0, quickDeletes: 0, lastSubmissionAt: null, topFields: [] })
  })

  it('carries the broker’s activity', () => {
    const stats: StatsRow = {
      broker_id: 'b1', listings_created: 3, from_whatsapp: 2, from_dashboard: 1, listings_7d: 1, listings_30d: 3, live_listings: 2,
      whatsapp_edited: 1, edits: 4, deleted: 1, quick_deletes: 1, last_submission_at: '2026-11-28T10:00:00Z',
      top_fields: [{ field: 'price', count: 2 }], photo_bytes: '52428800', video_bytes: 1048576,
    }
    expect(toAdminBroker(row, stats).stats).toEqual({
      listingsCreated: 3, fromWhatsapp: 2, fromDashboard: 1, listings7d: 1, listings30d: 3, liveListings: 2,
      whatsappEdited: 1, edits: 4, deleted: 1, quickDeletes: 1, lastSubmissionAt: '2026-11-28T10:00:00Z',
      topFields: [{ field: 'price', count: 2 }], photoBytes: 52428800, videoBytes: 1048576,
    })
  })
})

describe('toAdminListing', () => {
  it('fills gaps in a deleted listing', () => {
    expect(toAdminListing({
      id: 'p1', title: null, source: 'whatsapp', status: 'deleted', created_at: 'a', deleted_at: 'b',
      photos: null, videos: null, edits: 0, edited_fields: null,
    })).toMatchObject({ title: 'Untitled', photos: 0, videos: 0, editedFields: [], deletedAt: 'b', photoBytes: 0, videoBytes: 0 })
  })
})
