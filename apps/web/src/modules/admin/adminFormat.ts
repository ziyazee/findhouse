import { titleCase } from '@/shared/format'

/** What a broker changed, as recorded by migration 023: property columns, or photos, videos, room and cover. */
const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  property_type: 'Type',
  listing_type: 'Rent or sale',
  price: 'Price',
  deposit: 'Deposit',
  location: 'Location',
  locality: 'Locality',
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  balconies: 'Balconies',
  built_up_area: 'Built-up area',
  carpet_area: 'Carpet area',
  furnishing: 'Furnishing',
  floor: 'Floor',
  total_floors: 'Total floors',
  parking: 'Parking',
  move_in_date: 'Move-in date',
  amenities: 'Amenities',
  description: 'Description',
  other: 'Extra details',
  photos: 'Photos',
  videos: 'Videos',
  room: 'Photo rooms',
  cover: 'Cover photo',
}

export function fieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? titleCase(field)
}

const LISTING_STATUS: Record<string, string> = { available: 'Active', rented: 'Rented', sold: 'Sold', deleted: 'Deleted' }

export function listingStatusLabel(status: string): string {
  return LISTING_STATUS[status] ?? titleCase(status)
}

/** "just now", "5 min", "3 h", "2 d", then the date. */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Never'
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h ago`
  if (minutes < 30 * 24 * 60) return `${Math.round(minutes / (24 * 60))} d ago`
  return shortDate(iso)
}

/** How long a listing lived before it was deleted: "40 min", "5 h", "3 d". */
export function lifetime(createdAt: string, deletedAt: string): string {
  const minutes = Math.max(0, Math.round((Date.parse(deletedAt) - Date.parse(createdAt)) / 60_000))
  if (minutes < 60) return `${minutes} min`
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)} h`
  return `${Math.round(minutes / (24 * 60))} d`
}

export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
}
