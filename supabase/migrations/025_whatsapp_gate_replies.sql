-- One-time WhatsApp replies for numbers that are not onboarded, or onboarded but not registered.
-- The webhook claims a row before sending. A second message for the same phone and kind inserts nothing,
-- so the same reply never goes out twice. Run before deploying the whatsapp-webhook bundle that calls it.

CREATE TABLE public.whatsapp_gate_replies (
  phone   text NOT NULL,
  kind    text NOT NULL CHECK (kind IN ('not_onboarded', 'not_registered', 'welcome')),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (phone, kind)
);

ALTER TABLE public.whatsapp_gate_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_gate_replies FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.whatsapp_gate_replies TO service_role;

-- True only the first time this phone is claimed for this kind.
CREATE OR REPLACE FUNCTION public.claim_gate_reply(notice_phone text, notice_kind text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.whatsapp_gate_replies (phone, kind)
  VALUES (notice_phone, notice_kind)
  ON CONFLICT (phone, kind) DO NOTHING;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_gate_reply(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_gate_reply(text, text) TO service_role;
