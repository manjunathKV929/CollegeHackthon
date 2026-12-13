-- Phase 1: Private Storage Bucket & Tenant-Isolated Storage Policies
-- Files are private by default; SVG/HTML/executable uploads are explicitly disallowed.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'campus-private',
  'campus-private',
  false,
  5242880, -- 5 MiB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Path format: <college_id>/<category>/<owner_user_id>/<random_object_name>
-- Safe helper to extract UUID from path segment 1 without throwing cast errors
CREATE OR REPLACE FUNCTION public.try_parse_uuid(input_text text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
BEGIN
  IF input_text IS NULL OR input_text !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN NULL;
  END IF;
  RETURN input_text::uuid;
END;
$$;

REVOKE ALL ON FUNCTION public.try_parse_uuid(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.try_parse_uuid(text) TO authenticated;

CREATE POLICY "campus_private_read_active_college_member"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'campus-private'
    AND public.try_parse_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND public.is_active_college_member(public.try_parse_uuid((storage.foldername(name))[1]))
  );

CREATE POLICY "campus_private_insert_own_tenant_folder"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'campus-private'
    AND public.try_parse_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND public.is_active_college_member(public.try_parse_uuid((storage.foldername(name))[1]))
    AND (storage.foldername(name))[2] IN ('avatars', 'college-logos', 'attachments')
    AND (storage.foldername(name))[3] = auth.uid()::text
  );

CREATE POLICY "campus_private_delete_own_or_admin"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'campus-private'
    AND public.try_parse_uuid((storage.foldername(name))[1]) IS NOT NULL
    AND (
      (
        public.is_active_college_member(public.try_parse_uuid((storage.foldername(name))[1]))
        AND (storage.foldername(name))[3] = auth.uid()::text
      )
      OR public.has_college_permission(
        public.try_parse_uuid((storage.foldername(name))[1]),
        'college.update'
      )
    )
  );
