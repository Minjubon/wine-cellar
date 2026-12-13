-- 우리집 와인 셀러: 마신 와인 기록 + 라벨 사진 저장
-- schema.sql을 이미 실행한 뒤, 이 파일 전체를 SQL Editor에 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다. 기존 와인 데이터는 그대로 남습니다.

-- 1. 와인 표에 라벨 사진 경로 추가
alter table public.wines add column if not exists label_path text;
alter table public.wines add column if not exists ai_filled boolean not null default false;

-- 2. 마신 와인(시음 기록) 표
create table if not exists public.tastings (
  id          uuid primary key default gen_random_uuid(),
  wine_id     uuid references public.wines(id) on delete set null,
  wine_name   text not null check (char_length(wine_name) between 1 and 120),
  vintage     int,
  wine_type   text,
  label_path  text,
  drunk_on    date not null default current_date,
  rating      smallint check (rating between 1 and 5),
  notes       text check (char_length(notes) <= 2000),
  food        text check (char_length(food) <= 300),
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists tastings_touch on public.tastings;
create trigger tastings_touch before update on public.tastings
  for each row execute function public.touch_updated_at();

alter table public.tastings enable row level security;
revoke all on public.tastings from anon;
grant select, insert, update, delete on public.tastings to authenticated;

drop policy if exists "members read"   on public.tastings;
drop policy if exists "members insert" on public.tastings;
drop policy if exists "members update" on public.tastings;
drop policy if exists "members delete" on public.tastings;
create policy "members read"   on public.tastings for select to authenticated using (public.is_cellar_member());
create policy "members insert" on public.tastings for insert to authenticated with check (public.is_cellar_member());
create policy "members update" on public.tastings for update to authenticated using (public.is_cellar_member()) with check (public.is_cellar_member());
create policy "members delete" on public.tastings for delete to authenticated using (public.is_cellar_member());

do $$ begin
  alter publication supabase_realtime add table public.tastings;
exception when duplicate_object then null; end $$;

-- 3. 라벨 사진 저장소(비공개, 멤버만 접근, 사진 한 장 5MB까지)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('labels', 'labels', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "labels members read"   on storage.objects;
drop policy if exists "labels members insert" on storage.objects;
drop policy if exists "labels members update" on storage.objects;
drop policy if exists "labels members delete" on storage.objects;
create policy "labels members read"   on storage.objects for select to authenticated using (bucket_id = 'labels' and public.is_cellar_member());
create policy "labels members insert" on storage.objects for insert to authenticated with check (bucket_id = 'labels' and public.is_cellar_member());
create policy "labels members update" on storage.objects for update to authenticated using (bucket_id = 'labels' and public.is_cellar_member());
create policy "labels members delete" on storage.objects for delete to authenticated using (bucket_id = 'labels' and public.is_cellar_member());
