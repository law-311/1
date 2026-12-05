-- Client request inbox and conversation foundation.
CREATE TABLE client_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no text NOT NULL UNIQUE,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  subject text NOT NULL CHECK (length(trim(subject)) BETWEEN 3 AND 180),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 5 AND 10000),
  department text NOT NULL CHECK (department IN ('legal','accounting','tax','general')),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','waiting_client','resolved','closed')),
  created_by_client_user_id uuid REFERENCES client_users(id) ON DELETE SET NULL,
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_requests_client_idx ON client_requests(client_id, created_at DESC);
CREATE INDEX client_requests_status_idx ON client_requests(status, created_at DESC);

CREATE TABLE client_request_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES client_requests(id) ON DELETE CASCADE,
  author_type text NOT NULL CHECK (author_type IN ('internal','client')),
  author_id uuid,
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_request_messages_request_idx ON client_request_messages(request_id, created_at);

ALTER TABLE client_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY client_requests_internal_access ON client_requests
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_requests_client_access ON client_requests
  USING (current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true))
  WITH CHECK (current_setting('app.user_type', true) = 'client'
    AND client_id::text = current_setting('app.client_id', true));

ALTER TABLE client_request_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE client_request_messages FORCE ROW LEVEL SECURITY;
CREATE POLICY client_request_messages_internal_access ON client_request_messages
  USING (current_setting('app.user_type', true) = 'internal')
  WITH CHECK (current_setting('app.user_type', true) = 'internal');
CREATE POLICY client_request_messages_client_access ON client_request_messages
  USING (current_setting('app.user_type', true) = 'client'
    AND EXISTS (SELECT 1 FROM client_requests r
      WHERE r.id = request_id
        AND r.client_id::text = current_setting('app.client_id', true)))
  WITH CHECK (current_setting('app.user_type', true) = 'client'
    AND author_type = 'client'
    AND EXISTS (SELECT 1 FROM client_requests r
      WHERE r.id = request_id
        AND r.client_id::text = current_setting('app.client_id', true)));
