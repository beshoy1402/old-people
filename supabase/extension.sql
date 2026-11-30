-- Run after schema.sql. Adds moderated groups and opt-in caregiver access.
create table if not exists public.community_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  topic text not null default 'general',
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.group_memberships (
  group_id uuid not null references public.community_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key(group_id,user_id)
);
create table if not exists public.caregiver_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  caregiver_email text not null,
  caregiver_id uuid references public.profiles(id) on delete set null,
  invite_code uuid not null default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending','accepted','revoked')),
  created_at timestamptz not null default now(),
  unique(owner_id,caregiver_email)
);
alter table public.community_posts add column if not exists group_id uuid references public.community_groups(id) on delete cascade;
alter table public.community_groups enable row level security;
alter table public.group_memberships enable row level security;
alter table public.caregiver_connections enable row level security;

create or replace function public.is_group_member(p_group_id uuid)
returns boolean language sql stable security definer set search_path=public
as $fn$ select exists(select 1 from public.group_memberships where group_id=p_group_id and user_id=auth.uid()) $fn$;

insert into public.community_groups(name,description,topic) values
('Gardening Circle','Share plant care tips, garden stories, and nature moments.','nature'),
('Curious Learners','Explore new topics and share what you discover.','learning'),
('Gentle Movement','Encourage comfortable movement at your own pace.','movement'),
('Creative Corner','Share crafts, writing, art, and creative ideas.','creativity'),
('Kind Connections','Friendly conversations and encouragement.','connection')
on conflict(name) do nothing;

create policy "Active groups readable" on public.community_groups for select to authenticated using (is_active or public.is_staff());
create policy "Staff manage groups" on public.community_groups for all to authenticated using (public.is_staff()) with check (public.is_staff());
create policy "Members read group memberships" on public.group_memberships for select to authenticated using (user_id=auth.uid() or public.is_staff() or public.is_group_member(group_id));
create policy "Members join active groups themselves" on public.group_memberships for insert to authenticated with check (user_id=auth.uid() and exists(select 1 from public.community_groups g where g.id=group_memberships.group_id and g.is_active));
create policy "Members leave groups" on public.group_memberships for delete to authenticated using (user_id=auth.uid() or public.is_staff());

create policy "Owners and invitees read caregiver connections" on public.caregiver_connections for select to authenticated using (owner_id=auth.uid() or caregiver_id=auth.uid() or lower(caregiver_email)=lower(auth.jwt()->>'email') or public.is_admin());
create policy "Members create caregiver invitations" on public.caregiver_connections for insert to authenticated with check (owner_id=auth.uid());
create policy "Invitee accepts caregiver connection" on public.caregiver_connections for update to authenticated using (lower(caregiver_email)=lower(auth.jwt()->>'email')) with check (lower(caregiver_email)=lower(auth.jwt()->>'email') and caregiver_id=auth.uid() and status='accepted');
create policy "Owner revokes caregiver connection" on public.caregiver_connections for update to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy "Accepted caregivers read activity logs" on public.activity_logs for select to authenticated using (exists(select 1 from public.caregiver_connections cc where cc.owner_id=activity_logs.user_id and cc.caregiver_id=auth.uid() and cc.status='accepted'));

drop policy if exists "Visible community posts readable" on public.community_posts;
drop policy if exists "Signed-in members create posts" on public.community_posts;
create policy "Visible community posts readable" on public.community_posts for select to anon,authenticated using (not is_hidden and (group_id is null or public.is_group_member(group_id)) or public.is_staff());
create policy "Signed-in members create posts" on public.community_posts for insert to authenticated with check (author_id=auth.uid() and (group_id is null or public.is_group_member(group_id)));

drop policy if exists "Comments readable" on public.post_comments;
drop policy if exists "Comments readable to post audience" on public.post_comments;
drop policy if exists "Members comment as themselves" on public.post_comments;
create policy "Comments readable to post audience" on public.post_comments for select to anon,authenticated using (
  exists(select 1 from public.community_posts p where p.id=post_comments.post_id and (p.group_id is null or public.is_group_member(p.group_id) or public.is_staff()))
);
create policy "Members comment as themselves" on public.post_comments for insert to authenticated with check (
  author_id=auth.uid() and exists(select 1 from public.community_posts p where p.id=post_comments.post_id and (p.group_id is null or public.is_group_member(p.group_id)))
);

create or replace function public.check_event_capacity()
returns trigger language plpgsql security definer set search_path=public
as $fn$
declare v_capacity integer; v_status public.event_status; v_count integer;
begin
  select capacity,status into v_capacity,v_status from public.community_events where id=new.event_id for update;
  if not found or v_status <> 'published' then raise exception 'This event is not available for registration'; end if;
  if new.status='registered' and v_capacity is not null then
    select count(*) into v_count from public.event_registrations where event_id=new.event_id and status='registered' and id<>new.id;
    if v_count >= v_capacity then raise exception 'This event is full'; end if;
  end if;
  return new;
end
$fn$;
drop trigger if exists enforce_event_capacity on public.event_registrations;
create trigger enforce_event_capacity before insert or update of status,event_id on public.event_registrations for each row execute procedure public.check_event_capacity();

grant select,insert,update,delete on public.community_groups to authenticated;
grant select,insert,delete on public.group_memberships to authenticated;
grant select,insert,update,delete on public.caregiver_connections to authenticated;
create policy "Members create own notifications" on public.notifications for insert to authenticated with check (user_id=auth.uid());
grant insert on public.notifications to authenticated;

create or replace function public.notify_caregiver_accepted()
returns trigger language plpgsql security definer set search_path=public
as $fn$
begin
  if old.status='pending' and new.status='accepted' then
    insert into public.notifications(user_id,title,message,kind)
    values(old.owner_id,'Caregiver connection accepted','A trusted person accepted your activity-sharing invitation. You can revoke access from your Caregiver tab.','caregiver');
  end if;
  return new;
end
$fn$;
drop trigger if exists caregiver_accepted_notification on public.caregiver_connections;
create trigger caregiver_accepted_notification after update of status on public.caregiver_connections for each row execute procedure public.notify_caregiver_accepted();
create or replace function public.guard_caregiver_connection_update()
returns trigger language plpgsql security definer set search_path=public
as $fn$
begin
  if auth.uid()=old.owner_id then
    if new.owner_id is distinct from old.owner_id or new.caregiver_email is distinct from old.caregiver_email or new.caregiver_id is distinct from old.caregiver_id or new.invite_code is distinct from old.invite_code or new.status <> 'revoked' then
      raise exception 'Owners may only revoke a caregiver connection';
    end if;
  elsif lower(old.caregiver_email)=lower(auth.jwt()->>'email') then
    if new.owner_id is distinct from old.owner_id or new.caregiver_email is distinct from old.caregiver_email or new.invite_code is distinct from old.invite_code or old.status <> 'pending' or new.caregiver_id is distinct from auth.uid() or new.status <> 'accepted' then
      raise exception 'Invalid caregiver invitation acceptance';
    end if;
  elsif not public.is_admin() then
    raise exception 'Not authorized to update caregiver connection';
  end if;
  return new;
end
$fn$;
drop trigger if exists guard_caregiver_connection on public.caregiver_connections;
create trigger guard_caregiver_connection before update on public.caregiver_connections for each row execute procedure public.guard_caregiver_connection_update();

create or replace function public.prevent_last_admin_demotion()
returns trigger language plpgsql security definer set search_path=public
as $fn$
declare admin_count integer;
begin
  if old.role='admin' and new.role<>'admin' then
    select count(*) into admin_count from public.profiles where role='admin';
    if admin_count<=1 then raise exception 'The last administrator cannot be demoted'; end if;
  end if;
  return new;
end
$fn$;
drop trigger if exists prevent_last_admin_demotion on public.profiles;
create trigger prevent_last_admin_demotion before update of role on public.profiles for each row execute procedure public.prevent_last_admin_demotion();
