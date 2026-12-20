-- ============================================================
-- BẢNG LƯU TRỮ ĐÁM MÂY SUPABASE CHO HỆ THỐNG QUẢN LÝ NGÀNH EMS
-- Dán toàn bộ đoạn SQL này vào Supabase -> SQL Editor -> Run
-- ============================================================

-- 1. Bảng dữ liệu Hiệu suất / Ca cứu / Băng gạc theo từng ngày
create table if not exists public.ems_daily_records (
  date text primary key,
  overview jsonb not null default '{"caCuu":0,"caBang":0,"vienPhi":0,"gioTruc":0}'::jsonb,
  staff jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Bảng Lịch sử các lần chạy AI (kèm đầy đủ bản chụp bảng hiệu suất)
create table if not exists public.ems_scan_history (
  id text primary key,
  record_date text not null,
  created_at timestamptz not null default now(),
  media_type text not null default 'image',
  file_name text not null default '',
  save_mode text default 'replace',
  model_used text default '',
  summary text default '',
  detailed_description text default '',
  detected_items jsonb not null default '[]'::jsonb,
  overview jsonb,
  staff_snapshot jsonb not null default '[]'::jsonb,
  extracted_count integer not null default 0
);

create index if not exists idx_ems_scan_history_date
  on public.ems_scan_history (record_date desc, created_at desc);

-- 3. Bảng cấu hình dùng chung (Danh sách tên Excel theo STT, thông tin ngành)
create table if not exists public.ems_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Cấp quyền schema + bảng đầy đủ
grant usage on schema public to anon, authenticated, service_role;
grant all on table public.ems_daily_records to anon, authenticated, service_role;
grant all on table public.ems_scan_history to anon, authenticated, service_role;
grant all on table public.ems_settings to anon, authenticated, service_role;

-- Tạo Policy cho phép đọc/ghi/xóa (hoạt động dù Supabase bật hay tắt RLS)
alter table public.ems_daily_records enable row level security;
drop policy if exists "allow_all_ems_daily_records" on public.ems_daily_records;
create policy "allow_all_ems_daily_records" on public.ems_daily_records
  for all to anon, authenticated, service_role using (true) with check (true);

alter table public.ems_scan_history enable row level security;
drop policy if exists "allow_all_ems_scan_history" on public.ems_scan_history;
create policy "allow_all_ems_scan_history" on public.ems_scan_history
  for all to anon, authenticated, service_role using (true) with check (true);

alter table public.ems_settings enable row level security;
drop policy if exists "allow_all_ems_settings" on public.ems_settings;
create policy "allow_all_ems_settings" on public.ems_settings
  for all to anon, authenticated, service_role using (true) with check (true);

-- 4. Kho lưu trữ Video theo Role trên Supabase Storage (tối đa 50MB/gói, tự ghép mượt)
insert into storage.buckets (id, name, public, file_size_limit)
values ('ems-videos', 'ems-videos', false, 52428800)
on conflict (id) do update set file_size_limit = 52428800;

drop policy if exists "allow_all_ems_videos_objects" on storage.objects;
create policy "allow_all_ems_videos_objects"
  on storage.objects for all to anon, authenticated, service_role
  using (bucket_id = 'ems-videos')
  with check (bucket_id = 'ems-videos');

-- Làm mới cache schema API ngay lập tức
notify pgrst, 'reload schema';
