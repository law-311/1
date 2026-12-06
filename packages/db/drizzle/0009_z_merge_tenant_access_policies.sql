DROP POLICY client_request_messages_client_access ON public.client_request_messages;
DROP POLICY client_request_messages_internal_access ON public.client_request_messages;
CREATE POLICY client_request_messages_tenant_access
ON public.client_request_messages
AS PERMISSIVE
FOR ALL
TO public
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND EXISTS (
      SELECT 1 FROM public.client_requests r
      WHERE r.id = client_request_messages.request_id
        AND r.client_id::text = (SELECT current_setting('app.client_id', true))
    )
  )
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND author_type = 'client'
    AND EXISTS (
      SELECT 1 FROM public.client_requests r
      WHERE r.id = client_request_messages.request_id
        AND r.client_id::text = (SELECT current_setting('app.client_id', true))
    )
  )
);

DROP POLICY client_requests_client_access ON public.client_requests;
DROP POLICY client_requests_internal_access ON public.client_requests;
CREATE POLICY client_requests_tenant_access
ON public.client_requests
AS PERMISSIVE
FOR ALL
TO public
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND client_id::text = (SELECT current_setting('app.client_id', true))
  )
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND client_id::text = (SELECT current_setting('app.client_id', true))
  )
);

DROP POLICY contract_annexes_client_access ON public.contract_annexes;
DROP POLICY contract_annexes_internal_access ON public.contract_annexes;
CREATE POLICY contract_annexes_tenant_access
ON public.contract_annexes
AS PERMISSIVE
FOR ALL
TO public
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND contract_id IN (
      SELECT c.id
      FROM public.contracts c
      WHERE c.client_id::text = (SELECT current_setting('app.client_id', true))
        AND c.status <> 'draft'::public.contract_status
        AND contract_annexes.status = 'approved'
    )
  )
)
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');
