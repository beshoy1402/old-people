# Everwell platform setup

## Current deployment
- GitHub: https://github.com/beshoy1402/old-people
- Production website: https://old-people-eight.vercel.app

## Supabase backend
1. Create a **dedicated** Supabase project for Everwell. Do not reuse the Traffic Light, Khaled Math, VELTRIX, or SAT English projects.
2. In Supabase SQL Editor, run `supabase/schema.sql`, then run `supabase/extension.sql`.
3. In Project Settings → API, copy the Project URL and the anon/publishable key.
4. Set these in `config.js` as `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then commit/deploy. The anon key is designed for browser use only with the included RLS policies. Never expose the service-role key.
5. Confirm email authentication settings, password reset redirect URL, and allowed site URLs include the production domain.
6. Create the first administrator securely: register your own account, then promote its profile using the SQL editor as the project owner:
   `update public.profiles set role='admin' where id='<your auth user UUID>';`
   Never add public admin registration.
7. Test signup/login, profile ownership, activity log ownership, event registrations, and staff-only admin actions using separate member/admin accounts.

## Feature status and limitations
- Frontend has guest/local mode; guest records stay on the current browser.
- Supabase-backed accounts, profiles, activities, posts, events, registrations, reminders, and notifications require a configured project and applied schema.
- Email confirmations and password reset emails depend on Supabase Auth SMTP configuration and redirect allow-list.
- Browser reminders can notify only while the website is open and permission is granted. Reliable scheduled push/email reminders require a separate scheduled server/Edge Function and provider.
- Community moderation tools are staff-only through database RLS.
- Do not treat activity selection as proof of completing an exercise. Activities are suggestions; users should choose what feels safe and consult their care team when needed.
