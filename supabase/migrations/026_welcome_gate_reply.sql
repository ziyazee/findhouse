-- Lets the webhook send the one-time welcome (kind 'welcome') the first time a registered broker says hi.
-- Safe if 025 was already applied with the shorter list. Run before deploying the whatsapp-webhook bundle.

ALTER TABLE public.whatsapp_gate_replies DROP CONSTRAINT IF EXISTS whatsapp_gate_replies_kind_check;
ALTER TABLE public.whatsapp_gate_replies
  ADD CONSTRAINT whatsapp_gate_replies_kind_check
  CHECK (kind IN ('not_onboarded', 'not_registered', 'welcome'));
