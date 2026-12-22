-- 202610150004 was never installed in production and nothing calls these. A
-- database built from this repository now equals the deployed one.
drop function if exists public.reserve_docuseal_signing(jsonb);
drop function if exists public.claim_docuseal_submission(uuid,text);
drop function if exists public.commit_docuseal_invitation(jsonb);
drop function if exists public.complete_docuseal_signing(jsonb);
