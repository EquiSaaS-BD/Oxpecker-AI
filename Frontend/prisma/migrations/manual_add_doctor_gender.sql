-- Idempotent: the voice assistant's female-doctor preference reads Doctor.gender.
-- Production was missing this column, which made every doctor query throw.
ALTER TABLE "Doctor" ADD COLUMN IF NOT EXISTS "gender" TEXT;
