-- Everwell platform schema
-- Apply in Supabase SQL Editor after creating the dedicated Everwell project.
create extension if not exists pgcrypto;

create type public.app_role as enum ('member','moderator','admin');
create type public.activity_status as enum ('planned','completed','skipped');
create type public.event_status as enum ('draft','published','cancelled');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Everwell member',
  birth_year smallint check (birth_year between 1900 and extract(year from now())::int),
  bio text not null default '',
  city text not null default '',
  avatar_url text,
  role public.app_role not null default 'member',
  interests text[] not null default '{}',
  accessibility text[] not null default '{}',
  preferred_activity_level text not null default 'gentle' check (preferred_activity_level in ('gentle','moderate','varied')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (category in ('movement','creativity','connection','learning','nature','volunteering','wellbeing')),
  description text not null,
  duration_minutes integer not null default 15 check (duration_minutes between 1 and 480),
  difficulty text not null default 'gentle' check (difficulty in ('gentle','moderate','varied')),
  safety_note text not null default '',
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  activity_id uuid references public.activities(id) on delete set null,
  activity_title text not null,
  status public.activity_status not null default 'planned',
  scheduled_for date not null default current_date,
  completed_at timestamptz,
  reflection text not null default '',
  created_at timestamptz not null default now()
);

create table public.community_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  category text not null default 'social',
  venue text not null default '',
  online_url text,
  starts_at timestamptz not null,
  ends_at timestamptz,
  capacity integer check (capacity is null or capacity > 0),
  status public.event_status not null default 'draft',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.event_registrations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.community_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'registered' check (status in ('registered','cancelled','attended')),
  created_at timestamptz not null default now(),
  unique(event_id,user_id)
);

create table public.community_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1200),
  category text not null default 'general',
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 600),
  created_at timestamptz not null default now()
);

create table public.post_reactions (
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null default 'heart' check (reaction in ('heart','celebrate','support')),
  created_at timestamptz not null default now(),
  primary key(post_id,user_id,reaction)
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  remind_at timestamptz not null,
  repeat_rule text not null default 'none' check (repeat_rule in ('none','daily','weekly')),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  kind text not null default 'general',
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.platform_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create view public.community_member_names with (security_barrier=true) as select id,display_name from public.profiles;
grant select on public.community_member_names to anon,authenticated;

insert into public.activities(id,title,category,description,duration_minutes,difficulty,safety_note,is_active) values
('10000000-0000-4000-8000-000000000001','A gentle walk','movement','Enjoy fresh air and notice three lovely things around you.',15,'gentle','Choose a familiar, safe route and move at your own pace.',true),
('10000000-0000-4000-8000-000000000002','Creative moment','creativity','Draw, write a few lines, or try a simple craft.',20,'gentle','Choose materials that are comfortable and safe to handle.',true),
('10000000-0000-4000-8000-000000000003','Reach out','connection','Call someone you care about and share a little moment.',10,'gentle','Use a communication method you feel comfortable with.',true),
('10000000-0000-4000-8000-000000000004','Care for a plant','nature','Water a plant or spend a few minutes observing nature.',10,'gentle','Avoid lifting heavy pots or using tools beyond your comfort.',true),
('10000000-0000-4000-8000-000000000005','Learn one new thing','learning','Explore a topic, language, or skill that interests you.',15,'gentle','Take breaks whenever you need them.',true),
('10000000-0000-4000-8000-000000000006','Offer a helping hand','volunteering','Find a small, safe way to help someone or your community.',20,'gentle','Choose an activity that fits your energy and abilities.',true)
on conflict(id) do nothing;

create index activity_logs_user_date_idx on public.activity_logs(user_id,scheduled_for desc);
create index events_published_date_idx on public.community_events(status,starts_at);
create index posts_created_idx on public.community_posts(created_at desc);
create index notifications_user_unread_idx on public.notifications(user_id,created_at desc) where read_at is null;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and role in ('moderator','admin')) $$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.profiles where id=auth.uid() and role='admin') $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  insert into public.profiles(id,display_name)
  values(new.id, coalesce(nullif(new.raw_user_meta_data->>'display_name',''), split_part(new.email,'@',1), 'Everwell member'))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql
as $$ begin new.updated_at=now(); return new; end $$;

create trigger profiles_updated_at before update on public.profiles
for each row execute procedure public.touch_updated_at();
create trigger posts_updated_at before update on public.community_posts
for each row execute procedure public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.activities enable row level security;
alter table public.activity_logs enable row level security;
alter table public.community_events enable row level security;
alter table public.event_registrations enable row level security;
alter table public.community_posts enable row level security;
alter table public.post_comments enable row level security;
alter table public.post_reactions enable row level security;
alter table public.reminders enable row level security;
alter table public.notifications enable row level security;
alter table public.platform_settings enable row level security;

create policy "Members read own profile and staff read profiles" on public.profiles for select to authenticated using (id=auth.uid() or public.is_staff());
create policy "Members update own profile" on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());
create or replace function public.prevent_profile_role_change() returns trigger language plpgsql security definer set search_path=public as $ begin if new.role is distinct from old.role and not public.is_admin() then raise exception 'Only an administrator can change account roles'; end if; return new; end $;
create trigger protect_profile_role before update on public.profiles for each row execute procedure public.prevent_profile_role_change();
create policy "Admins manage profiles" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Active activities readable" on public.activities for select to anon,authenticated using (is_active or public.is_staff());
create policy "Staff manage activities" on public.activities for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "Members read own activity logs" on public.activity_logs for select to authenticated using (user_id=auth.uid() or public.is_staff());
create policy "Members create own activity logs" on public.activity_logs for insert to authenticated with check (user_id=auth.uid());
create policy "Members update own activity logs" on public.activity_logs for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "Members delete own activity logs" on public.activity_logs for delete to authenticated using (user_id=auth.uid() or public.is_admin());

create policy "Published events visible" on public.community_events for select to anon,authenticated using (status='published' or public.is_staff());
create policy "Staff manage events" on public.community_events for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "Registrations visible to owner or staff" on public.event_registrations for select to authenticated using (user_id=auth.uid() or public.is_staff());
create policy "Members register themselves" on public.event_registrations for insert to authenticated with check (user_id=auth.uid());
create policy "Members cancel own registration" on public.event_registrations for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "Staff manage registrations" on public.event_registrations for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "Visible community posts readable" on public.community_posts for select to anon,authenticated using (not is_hidden or public.is_staff());
create policy "Signed-in members create posts" on public.community_posts for insert to authenticated with check (author_id=auth.uid());
create policy "Authors edit own posts" on public.community_posts for update to authenticated using (author_id=auth.uid() or public.is_staff()) with check (author_id=auth.uid() or public.is_staff());
create policy "Authors or staff delete posts" on public.community_posts for delete to authenticated using (author_id=auth.uid() or public.is_staff());

create policy "Comments readable" on public.post_comments for select to anon,authenticated using (true);
create policy "Members comment as themselves" on public.post_comments for insert to authenticated with check (author_id=auth.uid());
create policy "Authors or staff delete comments" on public.post_comments for delete to authenticated using (author_id=auth.uid() or public.is_staff());

create policy "Reactions readable" on public.post_reactions for select to anon,authenticated using (true);
create policy "Members react as themselves" on public.post_reactions for insert to authenticated with check (user_id=auth.uid());
create policy "Members remove own reactions" on public.post_reactions for delete to authenticated using (user_id=auth.uid());

create policy "Members manage own reminders" on public.reminders for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "Members read own notifications" on public.notifications for select to authenticated using (user_id=auth.uid() or public.is_staff());
create policy "Members mark own notifications" on public.notifications for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
create policy "Admins manage notifications" on public.notifications for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Public settings readable" on public.platform_settings for select to anon,authenticated using (key in ('platform_name','community_guidelines','activity_categories'));
create policy "Admins manage settings" on public.platform_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant usage on schema public to anon,authenticated;
grant select on public.activities,public.community_events,public.community_posts,public.post_comments,public.post_reactions to anon,authenticated;
grant select,insert,update,delete on public.profiles,public.activity_logs,public.event_registrations,public.post_comments,public.post_reactions,public.reminders,public.notifications to authenticated;
grant select,insert,update,delete on public.activities,public.community_events,public.community_posts,public.platform_settings to authenticated;
grant select on public.platform_settings to anon;
