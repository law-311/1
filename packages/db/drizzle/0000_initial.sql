CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_status AS ENUM ('active','suspended','archived');
CREATE TYPE client_status AS ENUM ('lead','active','suspended','terminated');
CREATE TYPE role_scope AS ENUM ('internal','client');
CREATE TYPE contract_status AS ENUM ('draft','active','expiring','expired','terminated','renewed');
CREATE TYPE session_user_type AS ENUM ('internal','client');
CREATE TYPE audit_actor_type AS ENUM ('internal','client','system');
CREATE TYPE audit_action AS ENUM ('create','update','delete','approve','reject','deliver','login','export','download','permission_change');

CREATE TABLE organizations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name_ar text NOT NULL, name_en text, legal_form text,
 tax_id text, commercial_reg_no text, phone text, email text, website text, address_governorate text,
 address_city text, address_street text, fiscal_year_start_month integer NOT NULL DEFAULT 1,
 default_currency varchar(3) NOT NULL DEFAULT 'EGP', timezone text NOT NULL DEFAULT 'Africa/Cairo',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT organizations_fiscal_month_check CHECK (fiscal_year_start_month BETWEEN 1 AND 12)
);

CREATE TABLE departments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL,
 manager_id uuid, is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text NOT NULL, email text NOT NULL UNIQUE,
 phone text, password_hash text NOT NULL, department_id uuid REFERENCES departments(id) ON DELETE SET NULL,
 job_title text, status user_status NOT NULL DEFAULT 'active', must_change_password boolean NOT NULL DEFAULT false,
 failed_attempts integer NOT NULL DEFAULT 0, locked_until timestamptz, last_login_at timestamptz,
 client_scope uuid[], created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE departments ADD CONSTRAINT departments_manager_fk FOREIGN KEY (manager_id) REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX users_department_idx ON users(department_id);

CREATE TABLE roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL,
 scope role_scope NOT NULL, is_system boolean NOT NULL DEFAULT false, description text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE permissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, module text NOT NULL,
 action text NOT NULL, name_ar text NOT NULL, description text
);
CREATE TABLE role_permissions (
 role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
 permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
 PRIMARY KEY(role_id, permission_id)
);
CREATE TABLE user_roles (
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role_id uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
 PRIMARY KEY(user_id, role_id)
);

CREATE TABLE clients (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, legal_name_ar text NOT NULL,
 legal_name_en text, trade_name text NOT NULL, legal_form text NOT NULL, activity text,
 commercial_reg_no text, commercial_reg_expiry date, tax_card_no text, tax_reg_no text, vat_reg_no text,
 tax_office text, address_governorate text, address_city text, address_street text, phone text, email text,
 website text, status client_status NOT NULL DEFAULT 'lead', client_since date,
 account_manager_id uuid REFERENCES users(id) ON DELETE SET NULL, services_summary text, internal_notes text,
 created_by uuid REFERENCES users(id) ON DELETE SET NULL, deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX clients_status_idx ON clients(status);
CREATE INDEX clients_name_idx ON clients(legal_name_ar);

CREATE TABLE client_users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
 full_name text NOT NULL, username text NOT NULL UNIQUE, email text, phone text, password_hash text NOT NULL,
 is_primary boolean NOT NULL DEFAULT false, can_view_invoices boolean NOT NULL DEFAULT false,
 can_upload boolean NOT NULL DEFAULT false, can_view_cases boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'active', must_change_password boolean NOT NULL DEFAULT true, last_login_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_users_client_idx ON client_users(client_id);

CREATE TABLE services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name_ar text NOT NULL,
 department_id uuid REFERENCES departments(id) ON DELETE SET NULL, description text,
 default_price numeric(15,2), billing_unit text NOT NULL DEFAULT 'monthly', is_active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE contracts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contract_no text NOT NULL UNIQUE,
 client_id uuid NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, start_date date NOT NULL, end_date date NOT NULL,
 status contract_status NOT NULL DEFAULT 'draft', scope_of_work text NOT NULL, deliverables text,
 fees_amount numeric(15,2) NOT NULL DEFAULT 0, currency varchar(3) NOT NULL DEFAULT 'EGP',
 payment_method text, payment_frequency text, included_visits_count integer NOT NULL DEFAULT 0,
 extra_visit_terms text, mutual_obligations text, signed_at date,
 created_by uuid REFERENCES users(id) ON DELETE SET NULL, approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
 approved_at timestamptz, deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT contracts_date_check CHECK (end_date >= start_date),
 CONSTRAINT contracts_fees_check CHECK (fees_amount >= 0)
);
CREATE INDEX contracts_client_idx ON contracts(client_id);
CREATE INDEX contracts_status_idx ON contracts(status);
CREATE TABLE contract_services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
 service_id uuid NOT NULL REFERENCES services(id) ON DELETE RESTRICT, fee_amount numeric(15,2) NOT NULL DEFAULT 0,
 quantity numeric(12,3) NOT NULL DEFAULT 1, scope_note text, is_active boolean NOT NULL DEFAULT true,
 CONSTRAINT contract_services_pair_unique UNIQUE(contract_id, service_id),
 CONSTRAINT contract_services_values_check CHECK (fee_amount >= 0 AND quantity > 0)
);

CREATE TABLE documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), client_id uuid REFERENCES clients(id) ON DELETE RESTRICT,
 title text NOT NULL, category text NOT NULL, visibility text NOT NULL DEFAULT 'internal',
 confidentiality text NOT NULL DEFAULT 'normal', current_version_id uuid,
 uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL, deleted_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX documents_client_idx ON documents(client_id);
CREATE TABLE document_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
 version_no integer NOT NULL, storage_key text NOT NULL, original_name text NOT NULL, mime_type text NOT NULL,
 byte_size integer NOT NULL, checksum text NOT NULL, uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT document_versions_no_unique UNIQUE(document_id, version_no),
 CONSTRAINT document_versions_size_check CHECK (byte_size > 0)
);
ALTER TABLE documents ADD CONSTRAINT documents_current_version_fk FOREIGN KEY(current_version_id) REFERENCES document_versions(id) ON DELETE SET NULL;

CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_type session_user_type NOT NULL, user_id uuid NOT NULL,
 client_id uuid, token_hash text NOT NULL UNIQUE, ip text, user_agent text,
 created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions(user_type,user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_type audit_actor_type NOT NULL, actor_id uuid,
 actor_name text, client_id uuid, entity_type text NOT NULL, entity_id uuid, action audit_action NOT NULL,
 before jsonb, after jsonb, ip text, user_agent text, ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entity_idx ON audit_logs(entity_type,entity_id);
CREATE INDEX audit_client_idx ON audit_logs(client_id);
CREATE INDEX audit_ts_idx ON audit_logs(ts);

-- Defense in depth: portal sessions are restricted to their own client.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['client_users','contracts','documents'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (current_setting(''app.user_type'', true) = ''internal'' OR client_id::text = current_setting(''app.client_id'', true)) WITH CHECK (current_setting(''app.user_type'', true) = ''internal'' OR client_id::text = current_setting(''app.client_id'', true))',
      table_name || '_tenant_policy', table_name
    );
  END LOOP;
END $$;

ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients FORCE ROW LEVEL SECURITY;
CREATE POLICY clients_tenant_policy ON clients
  USING (current_setting('app.user_type', true) = 'internal' OR id::text = current_setting('app.client_id', true))
  WITH CHECK (current_setting('app.user_type', true) = 'internal' OR id::text = current_setting('app.client_id', true));
