-- Migration already applied to the EDVA Supabase project; schema only.
create table public.employee_cellphone_details (
 employee_id uuid primary key references public.profiles(id) on delete cascade,
 imei text check (imei is null or imei ~ '^[0-9]{15}$'),
 secondary_imei text check (secondary_imei is null or secondary_imei ~ '^[0-9]{15}$'),
 imei_letter_text text,
 brand_model text check (brand_model is null or length(btrim(brand_model)) > 0),
 color text check (color is null or length(btrim(color)) > 0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint cellphone_distinct_imeis check (secondary_imei is null or (imei is not null and secondary_imei <> imei)),
 constraint cellphone_letter_requires_imei check (imei_letter_text is null or imei is not null)
);
comment on table public.employee_cellphone_details is 'Current employee device information for internal Sears access letters; accessible only to active ADMIN and RH users.';
comment on column public.employee_cellphone_details.imei_letter_text is 'Original validated IMEI notation from approved letter source (may include IMEI software-version suffix and second IMEI). Never store incomplete identifiers here.';
alter table public.employee_cellphone_details enable row level security;
revoke all on table public.employee_cellphone_details from anon, authenticated;
grant select, insert, update on table public.employee_cellphone_details to authenticated;
grant select, insert, update, delete on table public.employee_cellphone_details to service_role;
create policy cellphone_admin_rh_read on public.employee_cellphone_details for select to authenticated using ((select private.current_active_role()) in ('ADMIN','RH'));
create policy cellphone_admin_rh_insert on public.employee_cellphone_details for insert to authenticated with check ((select private.current_active_role()) in ('ADMIN','RH'));
create policy cellphone_admin_rh_update on public.employee_cellphone_details for update to authenticated using ((select private.current_active_role()) in ('ADMIN','RH')) with check ((select private.current_active_role()) in ('ADMIN','RH'));
