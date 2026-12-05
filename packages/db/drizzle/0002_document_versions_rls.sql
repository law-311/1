-- Restrict document versions through their parent document's tenant.
ALTER TABLE document_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_versions FORCE ROW LEVEL SECURITY;

CREATE POLICY document_versions_tenant_policy ON document_versions
  USING (
    current_setting('app.user_type', true) = 'internal'
    OR EXISTS (
      SELECT 1 FROM documents d
      WHERE d.id = document_versions.document_id
        AND d.client_id::text = current_setting('app.client_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.user_type', true) = 'internal'
    OR EXISTS (
      SELECT 1 FROM documents d
      WHERE d.id = document_versions.document_id
        AND d.client_id::text = current_setting('app.client_id', true)
    )
  );
