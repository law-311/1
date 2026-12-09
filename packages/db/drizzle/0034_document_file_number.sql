-- Additive: automatic public file number for documents (DOC-YYYY-NNNN,
-- sequential per client within the calendar year). New uploads receive a
-- number from the application; pre-existing rows keep NULL until numbered.
-- No data is deleted or rewritten.

ALTER TABLE public.documents ADD COLUMN file_no text;
CREATE UNIQUE INDEX documents_file_no_unique ON public.documents(file_no) WHERE file_no IS NOT NULL;

COMMENT ON COLUMN public.documents.file_no IS 'Public file register number assigned automatically on upload (DOC-YYYY-NNNN per client).';
