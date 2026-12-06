ALTER POLICY client_request_messages_client_access ON public.client_request_messages
USING (
  (SELECT current_setting('app.user_type', true)) = 'client'
  AND EXISTS (
    SELECT 1 FROM public.client_requests r
    WHERE r.id = client_request_messages.request_id
      AND r.client_id::text = (SELECT current_setting('app.client_id', true))
  )
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'client'
  AND author_type = 'client'
  AND EXISTS (
    SELECT 1 FROM public.client_requests r
    WHERE r.id = client_request_messages.request_id
      AND r.client_id::text = (SELECT current_setting('app.client_id', true))
  )
);

ALTER POLICY client_request_messages_internal_access ON public.client_request_messages
USING ((SELECT current_setting('app.user_type', true)) = 'internal')
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY client_requests_client_access ON public.client_requests
USING (
  (SELECT current_setting('app.user_type', true)) = 'client'
  AND client_id::text = (SELECT current_setting('app.client_id', true))
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'client'
  AND client_id::text = (SELECT current_setting('app.client_id', true))
);

ALTER POLICY client_requests_internal_access ON public.client_requests
USING ((SELECT current_setting('app.user_type', true)) = 'internal')
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY client_users_tenant_policy ON public.client_users
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
);

ALTER POLICY clients_tenant_policy ON public.clients
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR id::text = (SELECT current_setting('app.client_id', true))
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR id::text = (SELECT current_setting('app.client_id', true))
);

ALTER POLICY contract_annexes_client_access ON public.contract_annexes
USING (
  (SELECT current_setting('app.user_type', true)) = 'client'
  AND contract_id IN (
    SELECT c.id
    FROM public.contracts c
    WHERE c.client_id::text = (SELECT current_setting('app.client_id', true))
      AND c.status <> 'draft'::public.contract_status
      AND contract_annexes.status = 'approved'
  )
);

ALTER POLICY contract_annexes_internal_access ON public.contract_annexes
USING ((SELECT current_setting('app.user_type', true)) = 'internal')
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY contracts_tenant_policy ON public.contracts
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
);

ALTER POLICY document_versions_tenant_policy ON public.document_versions
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_versions.document_id
      AND d.client_id::text = (SELECT current_setting('app.client_id', true))
  )
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_versions.document_id
      AND d.client_id::text = (SELECT current_setting('app.client_id', true))
  )
);

ALTER POLICY documents_tenant_policy ON public.documents
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
)
WITH CHECK (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR client_id::text = (SELECT current_setting('app.client_id', true))
);

ALTER POLICY legal_cases_tenant_policy ON public.legal_cases
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND client_id::text = (SELECT current_setting('app.client_id', true))
    AND client_visible = true
  )
)
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY legal_hearings_tenant_policy ON public.legal_hearings
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND client_id::text = (SELECT current_setting('app.client_id', true))
    AND client_visible = true
    AND EXISTS (
      SELECT 1 FROM public.legal_cases c
      WHERE c.id = legal_hearings.case_id
        AND c.client_id = legal_hearings.client_id
        AND c.client_visible = true
    )
  )
)
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY task_documents_internal_policy ON public.task_documents
USING ((SELECT current_setting('app.user_type', true)) = 'internal')
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY task_status_history_internal_policy ON public.task_status_history
USING ((SELECT current_setting('app.user_type', true)) = 'internal')
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');

ALTER POLICY tasks_tenant_policy ON public.tasks
USING (
  (SELECT current_setting('app.user_type', true)) = 'internal'
  OR (
    (SELECT current_setting('app.user_type', true)) = 'client'
    AND client_id::text = (SELECT current_setting('app.client_id', true))
    AND client_visible = true
  )
)
WITH CHECK ((SELECT current_setting('app.user_type', true)) = 'internal');
