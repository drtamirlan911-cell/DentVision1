-- Keep patient consent texts distinct from general privacy and AI policies.
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'PATIENT_DATA_CONSENT';
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'PATIENT_AI_CONSENT';
ALTER TYPE "TemplateType" ADD VALUE IF NOT EXISTS 'PATIENT_AI_IMAGE_CONSENT';
