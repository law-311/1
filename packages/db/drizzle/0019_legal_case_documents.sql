-- Link case files to the existing document store without duplicating file storage.
CREATE UNIQUE INDEX IF NOT EXISTS documents_id_client_unique ON public.documents(id, client_id);
CREATE UNIQUE INDEX IF NOT EXISTS legal_cases_id_client_unique ON public.legal_cases(id, client_id);

CREATE TABLE public.legal_case_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL,
  client_id uuid NOT NULL,
  document_id uuid NOT NULL,
  client_visible boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legal_case_documents_case_document_unique UNIQUE (case_id, document_id),
  CONSTRAINT legal_case_documents_case_fk FOREIGN KEY (case_id, client_id)
    REFERENCES public.legal_cases(id, client_id) ON DELETE CASCADE,
  CONSTRAINT legal_case_documents_document_fk FOREIGN KEY (document_id, client_id)
    REFERENCES public.documents(id, client_id) ON DELETE RESTRICT
);
CREATE INDEX legal_case_documents_client_case_idx ON public.legal_case_documents(client_id, case_id);

ALTER TABLE public.legal_case_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.legal_case_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY legal_case_documents_internal_all ON public.legal_case_documents
  FOR ALL USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY legal_case_documents_client_published_read ON public.legal_case_documents
  FOR SELECT USING (
    current_setting('app.user_type', true) = 'client'
    AND client_id = current_setting('app.client_id', true)::uuid
    AND client_visible = true
    AND EXISTS (
      SELECT 1 FROM public.legal_cases c
      WHERE c.id = legal_case_documents.case_id
        AND c.client_id = legal_case_documents.client_id
        AND c.client_visible = true
    )
    AND EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.id = legal_case_documents.document_id
        AND d.client_id = legal_case_documents.client_id
        AND d.visibility = 'client'
        AND d.confidentiality = 'normal'
        AND d.deleted_at IS NULL
        AND d.current_version_id IS NOT NULL
    )
  );
REVOKE ALL PRIVILEGES ON TABLE public.legal_case_documents FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.legal_case_documents IS
  'Tenant-scoped links between legal case files and the existing document store; client reads require explicit publication of both case and document.';
