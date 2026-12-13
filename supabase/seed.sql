-- Synthetic Two-Tenant Seed Fixtures for Local Development & RLS Testing
-- NEVER include real student personal data or production credentials.

-- Fixed synthetic UUIDs for deterministic College A & College B test fixtures
-- College Alpha: 11111111-1111-4111-8111-111111111111
-- College Beta:  22222222-2222-4222-8222-222222222222

INSERT INTO public.colleges (id, name, slug, official_website, status, signup_policy, timezone, verified_at)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'Alpha Institute of Technology (Demo)',
    'alpha-tech-demo',
    'https://alpha.edu.test',
    'verified',
    'both',
    'Asia/Kolkata',
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'Beta College of Engineering (Demo)',
    'beta-eng-demo',
    'https://beta.edu.test',
    'verified',
    'invitation_only',
    'Asia/Kolkata',
    now()
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.college_domains (college_id, domain, status, verified_at)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'alpha.edu.test', 'verified', now()),
  ('22222222-2222-4222-8222-222222222222', 'beta.edu.test', 'verified', now())
ON CONFLICT (college_id, domain) DO NOTHING;

INSERT INTO public.departments (id, college_id, name, slug, description, status)
VALUES
  (
    '11111111-aaaa-4111-8111-111111111101',
    '11111111-1111-4111-8111-111111111111',
    'Computer Science & Engineering',
    'cse',
    'Department of Computer Science and Engineering (Demo)',
    'active'
  ),
  (
    '22222222-bbbb-4222-8222-222222222201',
    '22222222-2222-4222-8222-222222222222',
    'Mechanical Engineering',
    'mech',
    'Department of Mechanical Engineering (Demo)',
    'active'
  )
ON CONFLICT (college_id, slug) DO NOTHING;
