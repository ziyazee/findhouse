import type { BadgeVariant } from '@/shared/components/Badge'
import { titleCase } from '@/shared/format'

export const brokerPath = (id: string) => `/admin/brokers/${id}`

export const BROKER_STATUS_VARIANT: Record<string, BadgeVariant> = { ACTIVE: 'green', INACTIVE: 'grey', BLOCKED: 'red' }
export const LISTING_STATUS_VARIANT: Record<string, BadgeVariant> = { available: 'green', rented: 'blue', sold: 'blue', deleted: 'red' }

/** 919876543210 → "+91 98765 43210"; anything else just gets its plus sign. */
export function formatPhone(phone: string): string {
  const m = /^91(\d{5})(\d{5})$/.exec(phone)
  return m ? `+91 ${m[1]} ${m[2]}` : `+${phone}`
}

/** 0 → "0 MB", 734003 → "0.7 MB", 52428800 → "50 MB", 2147483648 → "2 GB". */
export function formatBytes(bytes: number): string {
  const mb = bytes / 1024 / 1024
  if (mb >= 1024) return `${Number((mb / 1024).toFixed(1))} GB`
  if (mb >= 10) return `${Math.round(mb)} MB`
  return `${Number(mb.toFixed(1))} MB`
}

export function planLabel(plan: string): string {
  return plan === 'trial' ? 'Free trial' : plan === 'paid' ? 'Paid' : titleCase(plan)
}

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
