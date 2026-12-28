-- Fills instance.participant_refs for instances created before the field.
-- Same value as buildParticipantRefs in workflowAccess.ts. Only empty values
-- are written, and date_updated stays as it is.
UPDATE public.instance AS i
SET participant_refs = '|' || COALESCE((
  SELECT string_agg(ref || '|', '')
  FROM (
    SELECT 'user:' || btrim(actor #>> '{}') AS ref
    FROM jsonb_path_query(i.actors::jsonb, '$.states[*].actor[*]') AS actor
    WHERE jsonb_typeof(actor) = 'string' AND btrim(actor #>> '{}') <> ''
    UNION
    SELECT 'user:' || btrim(actor #>> '{}')
    FROM jsonb_path_query(i.actors::jsonb, '$.states[*].roleActors.*[*]') AS actor
    WHERE jsonb_typeof(actor) = 'string' AND btrim(actor #>> '{}') <> ''
    UNION
    SELECT (source ->> 'type') || ':' || btrim(source ->> 'sourceId')
    FROM jsonb_path_query(i.actors::jsonb, '$.states[*].roleAssignmentSources.*') AS source
    WHERE source ->> 'type' IN ('user', 'group', 'department', 'project')
      AND btrim(COALESCE(source ->> 'sourceId', '')) <> ''
  ) AS refs
), '')
WHERE i.participant_refs IS NULL;
