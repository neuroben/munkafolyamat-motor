-- In-place data conversion for the supported legacy JSON closed flag.
-- Fresh databases and already migrated databases need no preparation.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'instance'
               AND column_name = 'is_closed' AND data_type IN ('json', 'jsonb')) THEN
    ALTER TABLE public.instance ALTER COLUMN is_closed DROP DEFAULT;
    ALTER TABLE public.instance ALTER COLUMN is_closed TYPE boolean
      USING COALESCE(is_closed::jsonb IN ('true'::jsonb, '"true"'::jsonb,
          '1'::jsonb, '"1"'::jsonb, '["true"]'::jsonb), false);
    ALTER TABLE public.instance ALTER COLUMN is_closed SET DEFAULT false;
    ALTER TABLE public.instance ALTER COLUMN is_closed SET NOT NULL;
    UPDATE public.directus_fields SET interface = 'boolean', options = NULL,
      special = 'cast-boolean' WHERE collection = 'instance' AND field = 'is_closed';
  END IF;
END $$;
COMMIT;
