-- Prevent more than one year-end closing journal per fiscal year and currency.
CREATE UNIQUE INDEX client_journal_entries_one_year_end_close_currency
ON public.client_journal_entries(fiscal_year_id, currency_code)
WHERE source_type = 'year_end_close';
