DROP POLICY IF EXISTS articles_public_read_published ON public.articles;
CREATE POLICY articles_public_read_published
ON public.articles
FOR SELECT
TO anon
USING (
  visibility = 'public'
  AND published_at IS NOT NULL
  AND published_at <= now()
);

DROP POLICY IF EXISTS articles_authenticated_read_public_or_admin ON public.articles;
CREATE POLICY articles_authenticated_read_public_or_admin
ON public.articles
FOR SELECT
TO authenticated
USING (
  (SELECT is_admin())
  OR (
    visibility = 'public'
    AND published_at IS NOT NULL
    AND published_at <= now()
  )
);
