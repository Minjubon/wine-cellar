-- 우리집 와인 셀러: Supabase 설정
-- Supabase 대시보드 > SQL Editor에 전체를 붙여 넣고 Run 하세요.
-- 맨 아래 두 이메일을 본인과 남편의 로그인 이메일로 바꾼 뒤 실행해야 합니다.

-- 1. 셀러 멤버(볼 수 있고 고칠 수 있는 사람) 목록
create table if not exists public.cellar_members (
  email text primary key
);
alter table public.cellar_members enable row level security;
-- 정책을 두지 않으므로 웹페이지(API)로는 이 표를 읽거나 바꿀 수 없고, 대시보드에서만 관리합니다.

create or replace function public.is_cellar_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cellar_members
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_cellar_member() from public, anon;
grant execute on function public.is_cellar_member() to authenticated;

-- 2. 와인 표
create table if not exists public.wines (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  producer    text,
  vintage     int  check (vintage between 1900 and 2100),
  type        text not null default 'red' check (type in ('red','white','rose','sparkling','dessert')),
  grape       text,
  region      text,
  qty         int  not null default 1 check (qty between 0 and 999),
  shop        text,
  price       int  check (price >= 0),
  bought      date,
  body        smallint check (body between 1 and 5),
  acid        smallint check (acid between 1 and 5),
  tannin      smallint check (tannin between 1 and 5),
  sweet       smallint check (sweet between 1 and 5),
  notes       text,
  pair        text,
  drink_from  int  check (drink_from between 1900 and 2150),
  drink_to    int  check (drink_to between 1900 and 2150),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check (drink_from is null or drink_to is null or drink_from <= drink_to)
);

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists wines_touch on public.wines;
create trigger wines_touch before update on public.wines
  for each row execute function public.touch_updated_at();

-- 3. 보안: 로그인했고 멤버 목록에 있는 사람만 읽고 쓸 수 있음
alter table public.wines enable row level security;
revoke all on public.wines from anon;
grant select, insert, update, delete on public.wines to authenticated;

drop policy if exists "members read"   on public.wines;
drop policy if exists "members insert" on public.wines;
drop policy if exists "members update" on public.wines;
drop policy if exists "members delete" on public.wines;
create policy "members read"   on public.wines for select to authenticated using (public.is_cellar_member());
create policy "members insert" on public.wines for insert to authenticated with check (public.is_cellar_member());
create policy "members update" on public.wines for update to authenticated using (public.is_cellar_member()) with check (public.is_cellar_member());
create policy "members delete" on public.wines for delete to authenticated using (public.is_cellar_member());

-- 4. 실시간 반영(한 사람이 고치면 다른 사람 화면도 바로 바뀜)
do $$ begin
  alter publication supabase_realtime add table public.wines;
exception when duplicate_object then null; end $$;

-- 5. 멤버 등록: 아래 두 이메일을 실제 로그인 이메일로 바꾸세요
insert into public.cellar_members (email) values
  ('me@example.com'),
  ('husband@example.com')
on conflict do nothing;
