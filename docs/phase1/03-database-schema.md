# المرحلة الأولى: مخطط قاعدة البيانات والعلاقات
## منصة إدارة الخدمات المتكاملة

**تاريخ الوثيقة:** 5 ديسمبر 2026.
**قاعدة البيانات:** PostgreSQL 16.
**المبدأ:** كل جدول يخص شركة عميلة يحمل `client_id` إلزاميًا. لا استثناء.

---

## 1. قواعد التصميم العامة

| القاعدة | التفصيل |
|---|---|
| المفاتيح | `uuid` (v7 للترتيب الزمني) لكل الجداول الرئيسية، وأرقام بشرية منفصلة (`case_no`, `contract_no`) للعرض |
| التوقيت | كل الجداول تحمل `created_at`, `updated_at` بنوع `timestamptz` |
| الحذف | حذف منطقي `deleted_at` للكيانات المهمة (عملاء، عقود، مستندات، مهام)، وحذف فعلي للجداول الفرعية المؤقتة |
| المال | `numeric(15,2)` دائمًا، ولا `float`، مع `currency char(3)` حيث يلزم |
| النسب | `numeric(7,4)` لتخزين النسب الضريبية بدقة |
| التعدد | `client_id` في كل جدول تشغيلي، ومفتاح أجنبي مع `ON DELETE RESTRICT` |
| الترقيم | `number_sequences` (نوع المستند + السنة + آخر رقم)، ويُولَّد داخل معاملة مع قفل |
| السجلات | `audit_logs` يحفظ `before` و`after` بصيغة `jsonb` |
| الحالات | `enum` في قاعدة البيانات (لا نصوص حرة)، ومطابقة تامة للقوائم في البرومبت |
| البحث | `tsvector` مولّد + فهارس `gin`، و`pg_trgm` للبحث الجزئي |
| البيانات الوصفية | `jsonb` فقط لما هو مرن فعلًا (إعدادات، قوالب، حقول إضافية)، لا للأعمدة الأساسية |

---

## 2. وحدة الهوية والصلاحيات

### `organizations` المؤسسة (صف واحد في النسخة الأولى)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| name_ar | text | الاسم العربي |
| name_en | text | الاسم الإنجليزي |
| legal_form | text | شكل قانوني للمؤسسة |
| tax_id | text | الرقم الضريبي |
| commercial_reg_no | text | السجل التجاري |
| phone / email / website | text | بيانات الاتصال |
| address_governorate / address_city / address_street | text | العنوان |
| logo_document_id | uuid FK → documents | الشعار |
| fiscal_year_start_month | smallint | 1-12، افتراضي 1 |
| default_currency | char(3) | EGP |
| timezone | text | Africa/Cairo |

### `org_branches` فروع المؤسسة
`id`, `org_id` FK, `name`, `governorate`, `address`, `phone`, `is_main`, `is_active`.

### `departments` الأقسام
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| code | text UNIQUE | legal, accounting, tax, admin, visits, marketing, management |
| name_ar | text | |
| manager_id | uuid FK → users | مدير القسم |
| is_active | boolean | |

### `users` المستخدمون الداخليون
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| full_name | text | |
| email | citext UNIQUE | اسم الدخول |
| phone | text | |
| password_hash | text | Argon2id |
| department_id | uuid FK → departments | |
| job_title | text | |
| status | enum | active, suspended, archived |
| must_change_password | boolean | |
| totp_secret | text NULL | للتحقق بخطوتين |
| failed_attempts | int | |
| locked_until | timestamptz NULL | |
| last_login_at | timestamptz | |
| client_scope | uuid[] NULL | تقييد اختياري على عملاء محددين |

### `roles` الأدوار
`id`, `code` UNIQUE, `name_ar`, `scope` enum(internal, client), `is_system` boolean, `description`.

### `permissions` الصلاحيات
`id`, `code` UNIQUE (مثل `legal.cases.approve`), `module`, `action`, `name_ar`, `description`.

### `role_permissions`
`role_id` FK, `permission_id` FK، مفتاح مركب أساسي.

### `user_roles`
`user_id` FK, `role_id` FK، مفتاح مركب. يسمح بأكثر من دور للمستخدم عند الحاجة.

### `client_users` مستخدمو البوابة
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK → clients | الشركة |
| full_name | text | |
| username | citext UNIQUE | |
| email | citext NULL | |
| phone | text | |
| password_hash | text | |
| is_primary | boolean | المسؤول الرئيسي |
| can_view_invoices | boolean | صلاحية داخل البوابة |
| can_upload | boolean | |
| status | enum | active, suspended, expired |
| must_change_password | boolean | |
| last_login_at | timestamptz | |

### `sessions` الجلسات
`id`, `user_type` enum(internal, client), `user_id` uuid, `token_hash` text UNIQUE, `ip`, `user_agent`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`.

### `login_events`
`id`, `user_type`, `user_id` NULL, `identifier_attempted`, `success` boolean, `ip`, `user_agent`, `ts`.

### `audit_logs`
`id`, `actor_type` enum(internal, client, system), `actor_id`, `actor_name`, `client_id` NULL, `entity_type`, `entity_id`, `action` enum(create, update, delete, approve, reject, deliver, login, export, download, permission_change), `before` jsonb, `after` jsonb, `ip`, `user_agent`, `ts`.

### `settings`
`id`, `org_id`, `key` UNIQUE, `value` jsonb, `group`, `updated_by`, `updated_at`.

### `number_sequences`
`id`, `doc_type`, `year`, `prefix`, `next_value`, `padding`, فريد على (doc_type, year).

---

## 3. العملاء والعقود

### `clients` الشركات العميلة (الكيان المحوري)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | مفتاح العزل |
| code | text UNIQUE | كود داخلي مثل CL-0001 |
| legal_name_ar | text | الاسم القانوني |
| legal_name_en | text NULL | |
| trade_name | text | الاسم التجاري |
| legal_form | enum | llc, joint_stock, simple_partnership, sole, other |
| activity | text | النشاط |
| commercial_reg_no | text | السجل التجاري |
| commercial_reg_expiry | date | |
| tax_card_no | text | البطاقة الضريبية |
| tax_reg_no | text | الرقم الضريبي |
| vat_reg_no | text NULL | رقم تسجيل القيمة المضافة |
| tax_office | text | المأمورية |
| address_governorate / address_city / address_street | text | |
| phone / email / website | text | |
| status | enum | lead, active, suspended, terminated |
| client_since | date | بداية التعامل |
| account_manager_id | uuid FK → users | مسؤول الحساب |
| services_summary | text NULL | وصف مختصر للخدمات |
| internal_notes | text | لا تظهر في البوابة أبدًا |
| created_by | uuid FK → users | |
| deleted_at | timestamptz NULL | |

### `client_branches`
`id`, `client_id` FK, `name`, `governorate`, `address`, `phone`, `is_main`, `notes`.

### `client_contacts` المسؤولون
`id`, `client_id` FK, `full_name`, `position`, `phone`, `email`, `is_primary`, `notes`.

### `leads` العملاء المحتملون
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| company_name | text | |
| contact_name / phone / email | text | |
| activity | text | |
| source | enum | referral, visit, website, social, event, other |
| stage | enum | new, contacted, meeting, proposal, negotiation, won, lost |
| owner_id | uuid FK → users | مسؤولة التسويق |
| expected_value | numeric(15,2) | |
| next_follow_up | date | |
| converted_client_id | uuid FK → clients NULL | |
| lost_reason | text NULL | |

### `lead_activities`
`id`, `lead_id` FK, `type` enum(call, visit, meeting, email, other), `scheduled_at`, `done_at`, `outcome`, `notes`, `created_by`.

### `services` الخدمات
`id`, `code`, `name_ar`, `department_id` FK, `description`, `default_price` numeric, `billing_unit` enum(monthly, quarterly, annual, one_time, per_visit, percentage), `is_active`.

### `contracts` العقود
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| contract_no | text UNIQUE | مثل CN-2026-0007 |
| client_id | uuid FK → clients | |
| start_date / end_date | date | |
| status | enum | draft, active, expiring, expired, terminated, renewed |
| scope_of_work | text | نطاق العمل |
| deliverables | text | المخرجات |
| fees_amount | numeric(15,2) | الأتعاب |
| currency | char(3) | |
| payment_method | enum | cash, bank_transfer, cheque, instapay, other |
| payment_frequency | enum | monthly, quarterly, semi_annual, annual, one_time, milestone |
| included_visits_count | int | الزيارات المشمولة |
| extra_visit_terms | text | شروط الزيارات الإضافية |
| mutual_obligations | text | الالتزامات المتبادلة |
| signed_at | date | |
| document_id | uuid FK → documents | نسخة العقد |
| created_by / approved_by | uuid FK → users | |
| terminated_reason | text NULL | |

### `contract_services`
`id`, `contract_id` FK, `service_id` FK, `fee_amount`, `quantity`, `scope_note`, `is_active`، فريد على (contract_id, service_id).

### `contract_annexes` الملاحق
`id`, `contract_id` FK, `annex_no`, `title`, `effective_date`, `change_summary`, `fees_delta`, `document_id`, `created_by`, `approved_by`, `approved_at`.

### `contract_renewals`
`id`, `contract_id` FK, `new_start_date`, `new_end_date`, `decided_at`, `decision` enum(renewed, renegotiated, ended), `notes`, `created_by`.

---

## 4. القسم القانوني

### `legal_cases` القضايا
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK | |
| case_no | text | رقم القضية الداخلي |
| court_case_no | text NULL | رقم القضية بالمحكمة |
| case_year | int | السنة القضائية |
| case_type | enum | civil, commercial, criminal, labor, administrative, family, tax, economic, other |
| court_name | text | المحكمة |
| circuit | text | الدائرة |
| subject | text | الموضوع |
| claim_amount | numeric(15,2) NULL | |
| opponent_name | text | الخصم |
| opponent_lawyer | text NULL | محامي الخصم |
| responsible_lawyer_id | uuid FK → users | |
| filed_date | date | تاريخ القيد |
| status | enum | filed, active, reserved_for_judgment, first_instance_judgment, appeal, cassation, closed_won, closed_lost, suspended |
| next_hearing_at | timestamptz NULL | يُحدَّث آليًا |
| contract_id | uuid FK → contracts NULL | |
| portal_visible | boolean | |
| internal_notes | text | |
| closed_at | timestamptz NULL | |

### `case_parties` أطراف الدعوى
`id`, `case_id` FK, `party_type` enum(client, opponent, other), `name`, `role` enum(plaintiff, defendant, third_party), `id_number`, `lawyer_name`, `notes`.

### `hearings` الجلسات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| case_id | uuid FK | |
| hearing_at | timestamptz | |
| court_name / circuit | text | |
| judge_name | text NULL | |
| purpose | text | الغرض |
| result | enum | postponed, reserved, struck_off, judgment, attended, other |
| result_notes | text | |
| next_action | text | الإجراء التالي |
| next_hearing_at | timestamptz NULL | |
| attending_lawyer_id | uuid FK → users | |
| status | enum | scheduled, held, postponed, canceled |
| portal_visible | boolean | |

### `legal_documents` المذكرات والعقود القانونية
`id`, `client_id` FK, `case_id` FK NULL, `doc_type` enum(memo, contract, notice, power_of_attorney, judgment, legal_opinion, other), `title`, `document_id` FK → documents, `status` enum(draft, under_review, approved, delivered), `prepared_by`, `reviewed_by`, `approved_by`, `approved_at`, `portal_visible`.

### `consultations` الاستشارات القانونية
`id`, `client_id` FK, `request_id` FK → portal_requests NULL, `assigned_lawyer_id`, `question`, `legal_opinion`, `status` enum(new, assigned, drafting, under_review, approved, delivered), `due_date`, `approved_by`, `delivered_at`, `report_document_id`.

### `claims` المطالبات والتحصيل
`id`, `client_id` FK, `case_id` FK NULL, `debtor_name`, `amount`, `currency`, `claim_type` enum(financial, notice, amicable, judicial), `stage`, `status` enum(open, in_progress, settled, escalated, closed), `follow_up_notes`, `next_action_date`.

### `labor_matters` شؤون العمل والتأمينات
`id`, `client_id` FK, `type` enum(contract_review, investigation, violation, labor_dispute, social_insurance), `employee_name`, `description`, `status`, `outcome`, `related_case_id` FK NULL.

### `legal_library` المكتبة القانونية
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| item_type | enum | legislation, regulation, judgment, principle, template |
| title | text | |
| reference_no | text | الرقم المرجعي |
| issuing_body | text | الجهة المُصدِرة |
| issue_date | date | |
| effective_date | date NULL | تاريخ السريان |
| **source_reference** | text | المصدر، إلزامي |
| **source_url** | text NULL | رابط المصدر |
| verified_by / verified_at | uuid / timestamptz | من راجعه ومتى |
| file_document_id | uuid FK NULL | |
| tags | text[] | تصنيف وبحث |

**قيد قاعدة بيانات:** `CHECK (source_reference <> '')`، ويُظهر التطبيق علامة «مصدر غير موثق» عند غياب الرابط، تنفيذًا لقاعدة BR-LEG-01.

---

## 5. القسم المحاسبي

### `chart_of_accounts` دليل الحسابات (لكل عميل)
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK | |
| code | text | مثل 1101 |
| name_ar / name_en | text | |
| account_type | enum | asset, liability, equity, revenue, expense |
| parent_id | uuid FK → نفسه NULL | |
| level | smallint | |
| is_postable | boolean | يقبل القيود |
| cost_center_required | boolean | |
| is_active | boolean | |

فريد على (client_id, code).

### `fiscal_periods` الفترات المحاسبية
`id`, `client_id`, `year`, `period_no`, `start_date`, `end_date`, `status` enum(open, closed, locked), `closed_by`, `closed_at`.

### `cost_centers` مراكز التكلفة
`id`, `client_id`, `code`, `name`, `parent_id`, `is_active`.

### `journal_entries` القيود اليومية
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK | |
| entry_no | text | تسلسل داخلي |
| entry_date | date | |
| fiscal_period_id | uuid FK | |
| description | text | البيان |
| reference | text NULL | |
| source_type | enum | manual, opening, adjustment, invoice, payment, payroll, closing |
| status | enum | draft, pending_review, approved, posted, reversed |
| total_debit / total_credit | numeric(15,2) | |
| created_by / reviewed_by / approved_by | uuid FK → users | |
| posted_at | timestamptz NULL | |
| reversal_of_id | uuid FK NULL | |

**قيد قاعدة بيانات:** `CHECK (total_debit = total_credit)`، ولا يُسمح بالحالة `posted` قبل تطابقهما (فحص إضافي في الخدمة يمنع أي فرق قبل الوصول للقاعدة).

### `journal_entry_lines` سطور القيد
`id`, `entry_id` FK, `line_no`, `account_id` FK → chart_of_accounts, `cost_center_id` FK NULL, `debit` numeric, `credit` numeric, `description`, `trade_party_id` FK NULL.
**قيد:** `CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))`.

### `trade_parties` عملاء وموردو العميل (لدفاتره)
`id`, `client_id`, `type` enum(customer, supplier, both), `name`, `tax_id`, `commercial_reg_no`, `phone`, `email`, `opening_balance`, `current_balance` (مُحدَّث آليًا).

### `trade_invoices` فواتير العميل لعملائه ومورديه
`id`, `client_id`, `party_id` FK, `direction` enum(sale, purchase), `invoice_no`, `invoice_date`, `due_date`, `subtotal`, `discount`, `tax_rate`, `tax_amount`, `total`, `status` enum(draft, issued, paid, partially_paid, void), `journal_entry_id` FK NULL.

### `trade_invoice_lines`
`id`, `invoice_id`, `description`, `quantity`, `unit_price`, `tax_rate`, `line_total`, `item_id` FK NULL.

### `warehouses` و`items`
`warehouses`: `id`, `client_id`, `name`, `location`, `is_active`.
`items`: `id`, `client_id`, `code`, `name`, `unit`, `category`, `min_stock`, `cost_method` enum(fifo, weighted_average), `is_active`.

### `stock_movements` حركات المخزون
`id`, `client_id`, `item_id`, `warehouse_id`, `movement_type` enum(in, out, transfer, adjustment, damage), `quantity`, `unit_cost`, `movement_date`, `reference`, `notes`, `created_by`.

### `inventory_counts` و`inventory_count_lines` الجرد
`inventory_counts`: `id`, `client_id`, `warehouse_id`, `count_date`, `status` enum(draft, counting, posted), `posted_by`.
`inventory_count_lines`: `id`, `count_id`, `item_id`, `system_qty`, `counted_qty`, `difference`, `unit_cost`.

### `account_balances` أرصدة مُجمَّعة
`client_id`, `account_id`, `fiscal_period_id`, `opening_debit`, `opening_credit`, `period_debit`, `period_credit`, `closing_debit`, `closing_credit`.
**ملاحظة:** تُحدَّث آليًا عند ترحيل قيد أو إلغائه، مع اختبار دوري يثبت تطابقها مع مجموع القيود (تنفيذ BR-ACC-03). التقارير تقرأ منها للسرعة، وتقرير «ميزان المراجعة التفصيلي» يقرأ من القيود مباشرة للتحقق.

---

## 6. القسم الضريبي

### `tax_files` الملفات الضريبية
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK | |
| tax_type | enum | income, vat, payroll, withholding, stamp, other |
| tax_office | text | المأمورية |
| file_no | text | رقم الملف |
| registration_date | date | |
| periodicity | enum | monthly, quarterly, annual |
| assigned_officer_id | uuid FK → users | |
| status | enum | active, inactive, under_inspection |
| notes | text | |

### `tax_obligations` الالتزامات والمواعيد
`id`, `client_id`, `tax_file_id` FK, `tax_type`, `period_start`, `period_end`, `due_date`, `status` enum(upcoming, due, submitted, late, exempt, waived), `assigned_to`, `rule_id` FK → tax_rules NULL, `notes`.

### `tax_returns` الإقرارات
`id`, `client_id`, `tax_file_id` FK, `obligation_id` FK NULL, `tax_type`, `period_start`, `period_end`, `status` enum(draft, ready_for_review, approved, submitted, accepted, amended, rejected), `amount_due`, `amount_paid`, `submitted_at`, `submission_ref`, `prepared_by`, `reviewed_by`, `approved_by`, `document_id`, `missing_data_note` text NULL.

**BR-TAX-02:** لا تُقبل الحالة `approved` مع `missing_data_note` غير فارغ إلا بموافقة المدير العام، وتُسجَّل الموافقة في `audit_logs`.

### `tax_rules` القواعد الضريبية القابلة للتحديث
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| tax_type | enum | |
| code | text | مثل vat_standard_rate |
| description | text | |
| rate | numeric(7,4) NULL | |
| threshold_amount | numeric(15,2) NULL | |
| due_day_offset | int NULL | عدد الأيام بعد نهاية الفترة |
| effective_from | date | تاريخ السريان |
| effective_to | date NULL | |
| source_reference | text | القرار أو القانون |
| source_url | text NULL | |
| verified_by / verified_at | uuid / timestamptz | |
| is_active | boolean | |

**قاعدة:** لا تُحسب أي قيمة ضريبية إلا باختيار القاعدة السارية على تاريخ الفترة، وتُعرض مع النتيجة (تنفيذ BR-TAX-01 وBR-TAX-03).

### `tax_assessments` الفحص والتسويات
`id`, `client_id`, `tax_file_id`, `tax_type`, `fiscal_year`, `authority`, `inspector_name`, `start_date`, `end_date`, `findings`, `proposed_adjustment`, `settled_amount`, `status` enum(open, in_progress, settled, appealed, closed), `decision_ref`, `document_id`.

### `tax_notices` الإخطارات والمطالبات
`id`, `client_id`, `tax_type`, `notice_no`, `notice_date`, `notice_type`, `amount`, `response_deadline`, `status` enum(received, under_review, responded, closed), `response_document_id`, `notes`.

---

## 7. المهام والزيارات

### `tasks` المهام
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| task_no | text UNIQUE | TK-2026-000123 |
| client_id | uuid FK | |
| department_id | uuid FK | |
| service_id | uuid FK NULL | |
| contract_id | uuid FK NULL | |
| visit_id | uuid FK NULL | |
| title / description | text | |
| assignee_id | uuid FK → users | المنفّذ |
| reviewer_id | uuid FK → users NULL | المراجع |
| priority | enum | low, normal, high, urgent |
| status | enum | new, assigned, in_progress, waiting_client_docs, pending_review, needs_revision, approved, delivered, deferred, canceled |
| due_date | date | |
| started_at / completed_at / approved_at / delivered_at | timestamptz NULL | |
| portal_visible | boolean | افتراضي false |
| portal_status_label | text NULL | نص مبسط للعميل |
| internal_notes | text | لا تظهر أبدًا |
| created_by | uuid FK | |

### `task_status_history`
`id`, `task_id`, `from_status`, `to_status`, `changed_by`, `note`, `created_at`.

### `task_comments`
`id`, `task_id`, `author_id`, `author_type` enum(internal, client), `body`, `is_internal` boolean (افتراضي true), `created_at`.

### `visits` الزيارات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| visit_no | text UNIQUE | |
| client_id | uuid FK | |
| assigned_employee_id | uuid FK → users | |
| visit_date | date | |
| start_time / end_time | time | |
| visit_type | enum | marketing, documents_collection, follow_up, admin_meeting, internal_review, stock_count, documents_check, legal, tax |
| purpose | text | |
| required_documents | text | |
| notes | text | |
| result_summary | text NULL | |
| next_visit_date | date NULL | |
| status | enum | planned, done, canceled, missed |
| contract_id | uuid FK NULL | |
| portal_visible | boolean | |

---

## 8. البوابة والمستندات والتقارير

### `portal_requests` طلبات العميل واستفساراته
`id`, `request_no`, `client_id`, `created_by_client_user_id`, `department_id` FK NULL, `request_type` enum(request, inquiry, complaint, document_request), `subject`, `body`, `priority`, `status` enum(new, assigned, in_progress, waiting_client, resolved, closed), `assigned_to` FK → users NULL, `closed_at`, `closed_by`.

### `request_messages` رسائل الطلب (تغطي جدول Messages في البرومبت)
`id`, `request_id`, `author_type` enum(client, internal), `author_id`, `body`, `attachment_document_id` NULL, `read_at`, `created_at`.

### `documents` المستندات
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| client_id | uuid FK | |
| title | text | |
| category | enum | contract, legal, accounting, tax, report, client_upload, correspondence, official, other |
| department_id | uuid FK NULL | |
| entity_type / entity_id | text / uuid NULL | ربط اختياري بقضية أو مهمة أو فاتورة |
| current_version_id | uuid FK → document_versions NULL | |
| visibility | enum | internal, client |
| status | enum | draft, in_review, approved, archived |
| confidentiality | enum | normal, restricted |
| uploaded_by_type / uploaded_by_id | enum / uuid | |
| archive_year | smallint | للأرشفة |
| deleted_at | timestamptz NULL | |

### `document_versions`
`id`, `document_id`, `version_no`, `file_key`, `file_name`, `mime_type`, `byte_size`, `checksum_sha256`, `uploaded_by_type`, `uploaded_by_id`, `uploaded_at`, `is_current`, `notes`.

### `document_requests` مستندات مطلوبة من العميل
`id`, `client_id`, `title`, `description`, `requested_by`, `task_id` NULL, `due_date`, `status` enum(requested, uploaded, accepted, rejected), `fulfilled_document_id` NULL, `client_user_id` NULL.

### `reports` التقارير
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| report_no | text | |
| client_id | uuid FK | |
| department_id | uuid FK | |
| report_type | enum | legal, accounting, financial, tax, visit, completed_work, ad_hoc |
| period_start / period_end | date | |
| title | text | |
| summary | text | |
| status | enum | draft, in_review, approved, published, withdrawn |
| prepared_by / reviewed_by / approved_by | uuid FK | |
| approved_at / published_at | timestamptz | |
| document_id | uuid FK → documents | نسخة PDF |
| portal_visible | boolean | |

### `report_templates`
`id`, `code`, `name`, `department_id`, `body_html`, `variables` jsonb, `is_active`, `updated_by`.

---

## 9. الفواتير والمالية

### `invoices` فواتير المؤسسة للعميل
| العمود | النوع | ملاحظات |
|---|---|---|
| id | uuid PK | |
| invoice_no | text UNIQUE | |
| client_id | uuid FK | |
| contract_id | uuid FK NULL | |
| issue_date / due_date | date | |
| period_start / period_end | date NULL | |
| subtotal | numeric(15,2) | |
| discount | numeric(15,2) | |
| tax_rate | numeric(7,4) | من قاعدة ضريبية |
| tax_amount | numeric(15,2) | |
| total | numeric(15,2) | |
| paid_amount | numeric(15,2) | |
| status | enum | draft, issued, partially_paid, paid, overdue, void |
| notes | text | |
| pdf_document_id | uuid FK NULL | |
| created_by / approved_by | uuid FK | |

### `invoice_lines`
`id`, `invoice_id`, `description`, `service_id` NULL, `quantity`, `unit_price`, `tax_rate`, `line_total`.

### `payments` المدفوعات
`id`, `payment_no`, `client_id`, `invoice_id` NULL, `amount`, `currency`, `method` enum(cash, bank_transfer, cheque, instapay, card, other), `reference`, `paid_at`, `recorded_by`, `receipt_document_id`, `notes`.

### `credit_notes`
`id`, `credit_no`, `client_id`, `invoice_id`, `amount`, `reason`, `created_by`, `approved_by`, `issued_at`.

### `firm_accounts` خزائن المؤسسة وحساباتها
`id`, `name`, `type` enum(cash, bank), `bank_name`, `account_no`, `iban`, `opening_balance`, `currency`, `is_active`.

### `firm_transactions` حركة أموال المؤسسة
`id`, `account_id` FK, `direction` enum(inflow, outflow), `category` enum(revenue, expense, salary, commission, operating, other), `amount`, `tx_date`, `description`, `client_id` NULL, `contract_id` NULL, `invoice_id` NULL, `payment_id` NULL, `department_id` NULL, `created_by`, `approved_by`, `attachment_document_id`.

**BR-FIN-01:** `firm_transactions` و`journal_entries` لا تتشاركان صفًا ولا مفتاحًا. أموال المؤسسة في جداول `firm_*`، ودفاتر العميل في جداول المحاسبة. أي خلط يُرفض في مراجعة الكود.

### `expenses`
`id`, `client_id` NULL (مصروف مؤسسة), `category`, `vendor_name`, `amount`, `tax_amount`, `expense_date`, `description`, `payment_method`, `receipt_document_id`, `approved_by`, `firm_transaction_id` NULL.

---

## 10. الموارد البشرية

### `employees`
`id`, `user_id` FK NULL, `full_name`, `national_id`, `job_title`, `department_id`, `hire_date`, `employment_type` enum(full_time, part_time, contract, freelance), `basic_salary`, `allowances`, `social_insurance_no`, `phone`, `email`, `emergency_contact`, `status` enum(active, on_leave, terminated).

### `leave_requests`
`id`, `employee_id`, `leave_type` enum(annual, sick, unpaid, other), `start_date`, `end_date`, `days`, `status` enum(pending, approved, rejected), `approved_by`, `notes`.

### `attendance` (اختياري، يُفعَّل بإعداد)
`id`, `employee_id`, `work_date`, `check_in`, `check_out`, `source` enum(manual, device), `notes`، فريد على (employee_id, work_date).

### `performance_reviews`
`id`, `employee_id`, `period_start`, `period_end`, `quality_score` numeric(5,2), `timeliness_score`, `complexity_factor`, `final_score`, `reviewer_id`, `notes`, `created_at`.

### `notifications`
`id`, `recipient_type` enum(internal, client), `recipient_id`, `category` enum(hearing, tax_obligation, contract_expiry, task_overdue, document_request, new_report, invoice, message, visit, approval, subscription), `title`, `body`, `entity_type`, `entity_id`, `channel` enum(in_app, email, sms), `status` enum(unread, read, sent, failed), `created_at`, `read_at`, `sent_at`.

---

## 11. نموذج عزل بيانات العملاء

### 11.1 القواعد

1. **`client_id` إلزامي** في 34 جدولًا تشغيليًا، مع مفتاح أجنبي إلى `clients(id)` وسياسة `ON DELETE RESTRICT`.
2. **لا يُقبل `client_id` من المتصفح** في أي طلب. يُشتق من الجلسة على الخادم، وأي معرّف قادم من الواجهة يُتجاهل.
3. **طبقة وصول واحدة:** كل استعلام يخص العميل يمر عبر `scopedToClient(session)` التي تُضيف الشرط. لا استعلام عميل مكتوب يدويًا.
4. **RLS دفاعًا ثانيًا:** لكل جدول به `client_id`:

```sql
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY tasks_client_isolation ON tasks
  USING (client_id = current_setting('app.client_id', true)::uuid);
```

ويُضبط `app.client_id` في بداية كل معاملة من طبقة الاتصال، ويُمسح عند الإغلاق.

5. **جلسة العميل لا ترى إلا العرض المخصص:** البوابة تقرأ من عروض (`portal_*_view`) تحتوي الأعمدة المسموحة فقط، وليس من الجداول مباشرة. هكذا لا يصل `internal_notes` إلى طبقة العرض أصلًا.
6. **الاختبار:** لكل جدول به `client_id`، اختبار آلي: إنشاء صف لشركة (أ)، محاولة قراءته وتعديله بجلسة (ب)، توقّع 404، واختبار بجلسة (أ) توقّع نجاحًا.

### 11.2 ما لا يظهر في البوابة أبدًا (على مستوى القاعدة)

| الحقل/الجدول | السبب |
|---|---|
| `clients.internal_notes` | ملاحظات داخلية |
| `tasks.internal_notes`, `task_comments.is_internal = true` | تعليقات الفريق |
| `contracts.fees_amount` لعميل آخر | بيانات تجارية |
| `tax_returns` بحالة قبل `approved` | غير معتمد |
| `legal_cases` بحالة `draft` | غير جاهز |
| `documents.visibility = internal` | مستند داخلي |
| `documents.confidentiality = restricted` | مقيد |
| `audit_logs`, `login_events`, `sessions` | سجلات داخلية |
| `employees`, `performance_reviews` | بيانات موظفين |
| `firm_transactions`, `expenses` | أموال المؤسسة |

---

## 12. الفهارس المطلوبة

| الجدول | الفهرس | الغرض |
|---|---|---|
| `clients` | `(status)`, `(account_manager_id)`, `gin(name_ar gin_trgm_ops)` | بحث وتصفية |
| `tasks` | `(client_id, status)`, `(assignee_id, due_date)`, `(due_date) where status not in ('delivered','canceled')` | شاشات المهام والتنبيهات |
| `hearings` | `(hearing_at)`, `(case_id)` | تقويم الجلسات |
| `tax_obligations` | `(due_date, status)`, `(client_id)` | تقويم الالتزامات |
| `journal_entries` | `(client_id, entry_date)`, `(fiscal_period_id, status)` | التقارير |
| `journal_entry_lines` | `(entry_id)`, `(account_id)` | ميزان المراجعة |
| `documents` | `(client_id, category, archive_year)`, `(entity_type, entity_id)` | الأرشيف |
| `notifications` | `(recipient_type, recipient_id, status)` | عدّاد غير المقروء |
| `audit_logs` | `(entity_type, entity_id)`, `(ts)` | سجل العمليات |
| `invoices` | `(client_id, status)`, `(due_date)` | المستحقات |
| كل جدول بعميل | `(client_id)` | العزل |
| البحث | `gin` على `tsvector` مولّد في `clients`, `legal_cases`, `tasks`, `documents`, `reports` | البحث الموحد |

---

## 13. مخطط العلاقات (ERD)

مخطط مبسط للكيانات المحورية والعلاقات الأساسية. الجداول الفرعية التفصيلية مذكورة أعلاه.

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ DEPARTMENTS : has
    ORGANIZATIONS ||--o{ USERS : employs
    DEPARTMENTS ||--o{ USERS : groups
    USERS }o--o{ ROLES : assigned
    ROLES }o--o{ PERMISSIONS : grants

    CLIENTS ||--o{ CLIENT_USERS : "portal accounts"
    CLIENTS ||--o{ CLIENT_CONTACTS : has
    CLIENTS ||--o{ CLIENT_BRANCHES : has
    CLIENTS ||--o{ CONTRACTS : signs
    SERVICES ||--o{ CONTRACT_SERVICES : "included in"
    CONTRACTS ||--o{ CONTRACT_SERVICES : covers
    CONTRACTS ||--o{ CONTRACT_ANNEXES : amended_by

    CLIENTS ||--o{ LEGAL_CASES : owns
    LEGAL_CASES ||--o{ HEARINGS : schedules
    LEGAL_CASES ||--o{ CASE_PARTIES : has
    CLIENTS ||--o{ CONSULTATIONS : requests
    CLIENTS ||--o{ CLAIMS : files
    CLIENTS ||--o{ LEGAL_DOCUMENTS : holds

    CLIENTS ||--o{ CHART_OF_ACCOUNTS : defines
    CHART_OF_ACCOUNTS ||--o{ JOURNAL_ENTRY_LINES : posted_to
    CLIENTS ||--o{ JOURNAL_ENTRIES : records
    JOURNAL_ENTRIES ||--o{ JOURNAL_ENTRY_LINES : contains
    CLIENTS ||--o{ FISCAL_PERIODS : divides
    FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : groups
    CLIENTS ||--o{ TRADE_PARTIES : deals_with
    CLIENTS ||--o{ TRADE_INVOICES : issues

    CLIENTS ||--o{ TAX_FILES : registered
    TAX_FILES ||--o{ TAX_OBLIGATIONS : generates
    TAX_FILES ||--o{ TAX_RETURNS : files
    TAX_OBLIGATIONS ||--o| TAX_RETURNS : fulfilled_by
    TAX_RULES ||--o{ TAX_OBLIGATIONS : governs
    TAX_FILES ||--o{ TAX_ASSESSMENTS : inspected
    TAX_FILES ||--o{ TAX_NOTICES : receives

    CLIENTS ||--o{ TASKS : has
    CONTRACTS ||--o{ TASKS : authorizes
    SERVICES ||--o{ TASKS : of_type
    TASKS ||--o{ TASK_STATUS_HISTORY : logs
    TASKS ||--o{ TASK_COMMENTS : discusses
    CLIENTS ||--o{ VISITS : receives
    VISITS ||--o{ TASKS : produces

    CLIENTS ||--o{ DOCUMENTS : stores
    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versioned
    CLIENTS ||--o{ REPORTS : receives
    REPORTS ||--o| DOCUMENTS : rendered_as
    CLIENTS ||--o{ DOCUMENT_REQUESTS : asked_for

    CLIENTS ||--o{ INVOICES : billed
    INVOICES ||--o{ INVOICE_LINES : contains
    INVOICES ||--o{ PAYMENTS : settled_by
    CLIENTS ||--o{ PAYMENTS : pays
    INVOICES ||--o{ CREDIT_NOTES : adjusted_by

    CLIENTS ||--o{ PORTAL_REQUESTS : submits
    PORTAL_REQUESTS ||--o{ REQUEST_MESSAGES : thread
    CLIENT_USERS ||--o{ PORTAL_REQUESTS : creates

    FIRM_ACCOUNTS ||--o{ FIRM_TRANSACTIONS : records
    EMPLOYEES ||--o{ LEAVE_REQUESTS : requests
    EMPLOYEES ||--o{ PERFORMANCE_REVIEWS : evaluated
    USERS ||--o{ NOTIFICATIONS : receives
    CLIENT_USERS ||--o{ NOTIFICATIONS : receives
    LEADS ||--o| CLIENTS : converts_to
```

**ملاحظة على المخطط:** `ORGANIZATIONS` هو المؤسسة (صف واحد)، و`CLIENTS` هو الشركة العميلة (مفتاح العزل). هذا الفصل مقصود حتى لا تختلط هوية المكتب ببيانات عملائه.

---

## 14. من الجداول المذكورة في البرومبت إلى جداولنا

| المذكور في القسم 18 | المقابل |
|---|---|
| Users | `users` |
| Roles | `roles` |
| Permissions | `permissions` |
| Organizations | `organizations` (المؤسسة) + `clients` (الشركات) |
| Clients | `clients` |
| ClientUsers | `client_users` |
| Contracts | `contracts` |
| ContractServices | `contract_services` |
| Services | `services` |
| LegalCases | `legal_cases` |
| Hearings | `hearings` |
| LegalDocuments | `legal_documents` + `documents` |
| AccountingEntries | `journal_entries` |
| AccountingEntryLines | `journal_entry_lines` |
| ChartOfAccounts | `chart_of_accounts` |
| TaxFiles | `tax_files` |
| TaxObligations | `tax_obligations` |
| Tasks | `tasks` |
| Visits | `visits` |
| Reports | `reports` |
| Documents | `documents` + `document_versions` |
| Invoices | `invoices` (+ `trade_invoices` لدفاتر العميل) |
| Payments | `payments` |
| Expenses | `expenses` (+ `firm_transactions`) |
| Employees | `employees` |
| Notifications | `notifications` |
| Messages | `request_messages` + `portal_requests` |
| AuditLogs | `audit_logs` |

---

## 15. حجم البيانات المتوقع بعد 3 سنوات

| الجدول | الصفوف المتوقعة |
|---|---|
| clients | 300 |
| client_users | 700 |
| tasks | 60,000 |
| hearings | 25,000 |
| journal_entries | 400,000 |
| journal_entry_lines | 2,400,000 |
| documents | 200,000 |
| document_versions | 260,000 |
| notifications | 500,000 |
| audit_logs | 2,000,000 |

هذا الحجم داخل قدرة PostgreSQL على سيرفر واحد بسهولة، مع تقسيم سنوي (`partition`) لجدولي `audit_logs` و`notifications` عند الحاجة، وفهرسة مناسبة. لا حاجة لأي قاعدة بيانات أخرى في النسخة الأولى.

---

*نهاية وثيقة قاعدة البيانات.*
