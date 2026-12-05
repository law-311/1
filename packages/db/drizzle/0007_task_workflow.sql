-- Operational task workflow: ten states, independent reviewer, tenant-safe visibility and audit timeline.
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_no text NOT NULL UNIQUE,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE RESTRICT,
  contract_service_id uuid NOT NULL REFERENCES contract_services(id) ON DELETE RESTRICT,
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  title text NOT NULL,
  description text NOT NULL,
  assignee_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  due_date date,
  priority text NOT NULL DEFAULT 'normal',
  status text NOT NULL DEFAULT 'new',
  client_visible boolean NOT NULL DEFAULT false,
  client_status_label text,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tasks_priority_check CHECK (priority IN ('low','normal','high','urgent')),
  CONSTRAINT tasks_status_check CHECK (status IN ('new','assigned','in_progress','waiting_client','review','needs_revision','approved','delivered','postponed','cancelled')),
  CONSTRAINT tasks_client_label_check CHECK (client_status_label IS NULL OR length(client_status_label) <= 120),
  CONSTRAINT tasks_title_check CHECK (length(trim(title)) BETWEEN 2 AND 200),
  CONSTRAINT tasks_description_check CHECK (length(trim(description)) BETWEEN 2 AND 10000)
);
CREATE INDEX tasks_client_due_idx ON tasks(client_id,due_date);
CREATE INDEX tasks_assignee_status_idx ON tasks(assignee_id,status);
CREATE INDEX tasks_department_status_idx ON tasks(department_id,status);
CREATE INDEX tasks_contract_idx ON tasks(contract_id);

CREATE TABLE task_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  from_status text,
  to_status text NOT NULL,
  note text,
  changed_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_status_history_task_idx ON task_status_history(task_id,created_at);

CREATE TABLE task_documents (
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE RESTRICT,
  added_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(task_id,document_id)
);

ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY tasks_tenant_policy ON tasks
  USING (
    current_setting('app.user_type',true) = 'internal'
    OR (
      current_setting('app.user_type',true) = 'client'
      AND client_id::text = current_setting('app.client_id',true)
      AND client_visible = true
    )
  )
  WITH CHECK (current_setting('app.user_type',true) = 'internal');

ALTER TABLE task_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_status_history FORCE ROW LEVEL SECURITY;
CREATE POLICY task_status_history_internal_policy ON task_status_history
  USING (current_setting('app.user_type',true) = 'internal')
  WITH CHECK (current_setting('app.user_type',true) = 'internal');

ALTER TABLE task_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE task_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY task_documents_internal_policy ON task_documents
  USING (current_setting('app.user_type',true) = 'internal')
  WITH CHECK (current_setting('app.user_type',true) = 'internal');
