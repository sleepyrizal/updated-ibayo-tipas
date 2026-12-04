-- =====================================================================
-- Barangay Ibayo-Tipas Portal - RESIDENT LOG-IN add-on
-- Paste this WHOLE file into: Supabase Dashboard > SQL Editor > New query > Run
-- Run it AFTER schema.sql. It is safe to run more than once.
--
-- !! IMPORTANT: in step 2, change the email to your admin email BEFORE
-- !! you press Run, or you will be locked out of admin.html.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. STAFF TABLE
--    Before, ANY logged-in user counted as staff. Now that residents can
--    sign up, that would let every resident read everyone's requests.
--    From now on only users listed here are staff.
-- ---------------------------------------------------------------------
create table if not exists public.staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.staff enable row level security;
-- No policies on purpose: nobody can read/edit this table from the website.
-- Only you, from the SQL Editor.

create or replace function public.is_staff()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to authenticated;

-- ---------------------------------------------------------------------
-- 2. ADD YOUR EXISTING ADMIN ACCOUNT(S) AS STAFF
--    >>> Replace the email below with the email you use in admin.html <<<
-- ---------------------------------------------------------------------
insert into public.staff (user_id)
select id from auth.users
where email in ('PUT-YOUR-ADMIN-EMAIL-HERE@example.com')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 3. RESIDENT PROFILES
--    One row per resident account. Filled automatically at sign-up from
--    the form on residents.html (full name + 11-digit mobile number).
-- ---------------------------------------------------------------------
create table if not exists public.residents (
  id          uuid primary key references auth.users(id) on delete cascade,
  full_name   text not null check (length(full_name) between 2 and 120),
  phone       text check (phone is null or phone ~ '^[0-9]{11}$'),
  email       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz
);

alter table public.residents enable row level security;

-- Auto-create the profile when someone signs up
create or replace function public.handle_new_resident()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.residents (id, full_name, phone, email)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Resident'), 120),
    case when (new.raw_user_meta_data ->> 'phone') ~ '^[0-9]{11}$'
         then new.raw_user_meta_data ->> 'phone' else null end,
    new.email
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_resident();

-- Residents can see and edit ONLY their own profile
drop policy if exists "resident reads own profile" on public.residents;
create policy "resident reads own profile"
  on public.residents for select
  to authenticated
  using (id = auth.uid());

drop policy if exists "resident updates own profile" on public.residents;
create policy "resident updates own profile"
  on public.residents for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Staff can see all profiles
drop policy if exists "staff reads residents" on public.residents;
create policy "staff reads residents"
  on public.residents for select
  to authenticated
  using (public.is_staff());

-- Create profiles for any accounts that already exist (skips staff-only accounts too, harmless)
insert into public.residents (id, full_name, phone, email)
select u.id,
       left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), 'Resident'), 120),
       case when (u.raw_user_meta_data ->> 'phone') ~ '^[0-9]{11}$'
            then u.raw_user_meta_data ->> 'phone' else null end,
       u.email
from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 4. LOCK DOWN THE STAFF-ONLY TABLES
--    Replace the old "any logged-in user" policies with "staff only".
-- ---------------------------------------------------------------------
drop policy if exists "staff full access applications" on public.applications;
create policy "staff full access applications"
  on public.applications for all
  to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff full access reklamo" on public.reklamo;
create policy "staff full access reklamo"
  on public.reklamo for all
  to authenticated
  using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff full access announcements" on public.announcements;
create policy "staff full access announcements"
  on public.announcements for all
  to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ---------------------------------------------------------------------
-- 5. LINK REQUESTS TO THE LOGGED-IN RESIDENT (optional but useful)
--    If a resident is logged in when they submit a document request or an
--    e-Reklamo, remember who sent it. Visitors who are NOT logged in can
--    still submit exactly as before (user_id just stays empty).
--    Your existing submit_application / submit_reklamo functions are not
--    changed.
-- ---------------------------------------------------------------------
alter table public.applications
  add column if not exists user_id uuid references auth.users(id) on delete set null;
alter table public.reklamo
  add column if not exists user_id uuid references auth.users(id) on delete set null;

create or replace function public.set_request_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.user_id := auth.uid();   -- null for anonymous visitors
  return new;
end;
$$;

drop trigger if exists applications_set_owner on public.applications;
create trigger applications_set_owner
  before insert on public.applications
  for each row execute function public.set_request_owner();

drop trigger if exists reklamo_set_owner on public.reklamo;
create trigger reklamo_set_owner
  before insert on public.reklamo
  for each row execute function public.set_request_owner();

-- Residents can view their OWN requests (read-only)
drop policy if exists "resident reads own applications" on public.applications;
create policy "resident reads own applications"
  on public.applications for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "resident reads own reklamo" on public.reklamo;
create policy "resident reads own reklamo"
  on public.reklamo for select
  to authenticated
  using (user_id = auth.uid());
