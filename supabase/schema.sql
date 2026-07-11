-- Run this entire file once in Supabase Dashboard → SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  invite_code text not null unique default upper(encode(gen_random_bytes(6), 'hex')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  address text default '', postcode text default '', source_url text default '',
  rent_pcm numeric, bedrooms integer, bathrooms integer, deposit numeric,
  available_from text default '', furnished text default '', council_tax_band text default '',
  epc_rating text default '', floor text default '', building_age text default '', flooring text default '',
  size_sqft numeric, lift boolean not null default false, balcony boolean not null default false,
  status text not null default 'Shortlisted' check (status in ('Shortlisted','Contacted','Viewing booked','Viewed','Offer made','Rejected')),
  notes text default '', research_notes text default '', nearby jsonb not null default '[]'::jsonb,
  commutes jsonb not null default '{}'::jsonb, missing_fields jsonb not null default '[]'::jsonb,
  raw_text text default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);

create or replace function public.is_household_member(target uuid)
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.household_members where household_id = target and user_id = auth.uid()) $$;

create or replace function public.create_household(household_name text)
returns uuid language plpgsql security definer set search_path = public
as $$ declare new_id uuid; begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  insert into public.households(name, created_by) values (trim(household_name), auth.uid()) returning id into new_id;
  insert into public.household_members(household_id, user_id, role) values (new_id, auth.uid(), 'owner');
  return new_id;
end $$;

create or replace function public.join_household(code_input text)
returns uuid language plpgsql security definer set search_path = public
as $$ declare target_id uuid; begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select id into target_id from public.households where invite_code = upper(replace(trim(code_input), '-', ''));
  if target_id is null then raise exception 'Invite code not found'; end if;
  insert into public.household_members(household_id, user_id, role) values (target_id, auth.uid(), 'member') on conflict do nothing;
  return target_id;
end $$;

revoke all on function public.create_household(text) from public;
revoke all on function public.join_household(text) from public;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.join_household(text) to authenticated;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.listings enable row level security;

drop policy if exists "Members read household" on public.households;
create policy "Members read household" on public.households for select to authenticated using (public.is_household_member(id));
drop policy if exists "Members read memberships" on public.household_members;
create policy "Members read memberships" on public.household_members for select to authenticated using (public.is_household_member(household_id));
drop policy if exists "Members read listings" on public.listings;
create policy "Members read listings" on public.listings for select to authenticated using (public.is_household_member(household_id));
drop policy if exists "Members add listings" on public.listings;
create policy "Members add listings" on public.listings for insert to authenticated with check (created_by = auth.uid() and public.is_household_member(household_id));
drop policy if exists "Members update listings" on public.listings;
create policy "Members update listings" on public.listings for update to authenticated using (public.is_household_member(household_id)) with check (public.is_household_member(household_id));
drop policy if exists "Members delete listings" on public.listings;
create policy "Members delete listings" on public.listings for delete to authenticated using (public.is_household_member(household_id));

grant select on public.households, public.household_members to authenticated;
grant select, insert, update, delete on public.listings to authenticated;

do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='listings') then
    alter publication supabase_realtime add table public.listings;
  end if;
end $$;
