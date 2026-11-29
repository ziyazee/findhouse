import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import type { Plan } from './conversation.ts'

export type BrokerStatus = 'ACTIVE' | 'INACTIVE' | 'BLOCKED'

export interface ResolvedBroker {
  id: string
  status: BrokerStatus
  plan: Plan
  trialUsed: boolean
  /** True once the broker has finished registration (brokers.auth_user_id is set). */
  registered: boolean
  /** Name chosen at registration. Empty until then. */
  name: string
  /** Public site label, for https://<subdomain>.<SITE_DOMAIN>. */
  subdomain: string | null
}

/**
 * Looks up a broker by WhatsApp phone number. Invite-only: brokers are added by FindHouse staff in the admin page.
 * A number that isn't there returns null. The caller sends the one-time "not onboarded" reply.
 * A broker with no auth user is returned with registered false. The caller sends the one-time registration reply
 * and does not take a listing until they register.
 *
 * INACTIVE and BLOCKED brokers are returned as-is — the caller decides whether to reject the message.
 */
export async function resolveBroker(
  db: SupabaseClient,
  phone: string,
): Promise<ResolvedBroker | null> {
  const { data, error } = await db
    .from('brokers')
    .select('id, status, plan, trial_used_at, auth_user_id, name, subdomain')
    .eq('phone', phone)
    .maybeSingle()

  if (error) throw new Error(`[brokerManager] Could not read broker for ${phone}: ${error.message}`)
  if (!data) return null

  return {
    id: data.id as string,
    status: data.status as BrokerStatus,
    plan: data.plan === 'trial' ? 'trial' : 'paid',
    trialUsed: data.trial_used_at != null,
    registered: data.auth_user_id != null,
    name: typeof data.name === 'string' ? data.name.trim() : '',
    subdomain: typeof data.subdomain === 'string' && data.subdomain ? data.subdomain : null,
  }
}
