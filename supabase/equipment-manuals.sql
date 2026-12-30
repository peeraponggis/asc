-- ============================================================================
--  ASC · ตาราง equipment_manuals (คู่มืออุปกรณ์) — public schema
--
--  สำหรับโปรเจกต์ aisolar.dev (rcaslesvgilknupqmwrp) ซึ่ง expose เฉพาะ public
--
--  วิธีใช้  เปิด Supabase Dashboard > SQL Editor > New query
--          วางทั้งไฟล์นี้ แล้วกด Run (รันซ้ำได้ปลอดภัย)
--
--  ตาราง: public.equipment_manuals — เก็บคู่มือ PDF + doc jsonb (ManualDoc)
--  RLS: read = authenticated, write = admin (public.is_admin())
--  Storage: bucket equipment-manuals private (PDF เท่านั้น ไม่เกิน 50 MB)
-- ============================================================================

create table if not exists public.equipment_manuals (
    id             uuid        primary key default gen_random_uuid(),
    category       text        not null check (category in ('PV','INV','ESS','OPT','EV')),
    brand          text        not null,
    model          text        not null,
    series         text,
    manual_version text,
    source_file    text,
    source_url     text,
    storage_path   text,
    mime_type      text,
    size_bytes     bigint,
    sha256         text,
    doc            jsonb       not null default '{}'::jsonb,
    uploaded_by    uuid        references auth.users(id) on delete set null,
    hidden_in_ascs boolean     not null default false,
    uploaded_at    timestamptz not null default now(),
    updated_at     timestamptz not null default now()
);

create unique index if not exists equipment_manuals_key
    on public.equipment_manuals (category, brand, model);
create index if not exists equipment_manuals_browse
    on public.equipment_manuals (category, brand, model);

alter table public.equipment_manuals enable row level security;

drop policy if exists equipment_manuals_select on public.equipment_manuals;
create policy equipment_manuals_select on public.equipment_manuals
    for select to authenticated using (true);

drop policy if exists equipment_manuals_write on public.equipment_manuals;
create policy equipment_manuals_write on public.equipment_manuals
    for all to authenticated
    using (public.is_admin()) with check (public.is_admin());

-- Storage: bucket equipment-manuals private (PDF ไม่เกิน 50 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('equipment-manuals', 'equipment-manuals', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

update storage.buckets
set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf']
where id = 'equipment-manuals';

drop policy if exists "Authenticated can read manuals" on storage.objects;
create policy "Authenticated can read manuals"
    on storage.objects for select to authenticated
    using (bucket_id = 'equipment-manuals' and auth.uid() is not null);

drop policy if exists "Admin can manage manuals" on storage.objects;
create policy "Admin can manage manuals"
    on storage.objects for all to authenticated
    using (bucket_id = 'equipment-manuals' and public.is_admin())
    with check (bucket_id = 'equipment-manuals' and public.is_admin());
