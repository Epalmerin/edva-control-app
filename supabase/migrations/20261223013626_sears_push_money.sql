-- Additive rollout. Existing sales and other chains are not backfilled or blocked.
-- After the catalog and new frontend are ready, enable the mandatory seller flag.
create table private.sears_push_settings (
  singleton boolean primary key default true check (singleton),
  require_seller boolean not null default false,
  exempt_store_id uuid references public.stores(id) on delete restrict
);
insert into private.sears_push_settings default values;
-- Only the consolidated, active Cuatro Caminos store may omit a seller.
update private.sears_push_settings set exempt_store_id=(
  select case when count(*)=1 then min(s.id::text)::uuid else null end
  from public.stores s join public.account_stores ast on ast.store_id=s.id
  join public.accounts a on a.id=ast.account_id
  where s.active is true and s.name='SEARS CUATRO CAMINOS'
    and s.chain_name='SEARS' and s.brand_name='SISTEMAS DE DESCANSO LORD'
    and a.active is true and a.name='Restonic · Sears'
) where singleton;
revoke all on private.sears_push_settings from public, anon, authenticated;
alter table private.sears_push_settings enable row level security;

create table public.sears_sellers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete restrict,
  seller_number text not null check (seller_number = btrim(seller_number) and length(seller_number) between 1 and 50),
  full_name text not null check (length(btrim(full_name)) between 1 and 200),
  seller_role text not null default 'VENDEDOR' check (seller_role in ('VENDEDOR','GERENTE')),
  bank_name text, bank_last4 text check (bank_last4 is null or bank_last4 ~ '^[0-9]{4}$'),
  active boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(store_id,seller_number)
);
create table public.sears_seller_bank_details (
  seller_id uuid primary key references public.sears_sellers(id) on delete restrict,
  clabe text not null check (clabe ~ '^[0-9]{18}$'),
  updated_at timestamptz not null default now(), updated_by uuid not null
);
create table public.sears_push_rates (
  id uuid primary key default gen_random_uuid(),
  model text not null check (model in ('MUGA','CASSAT','SECRET','LIPA','COLLINS','MACAO','NASTE')),
  product_type text not null check (product_type in ('COLCHON','BOX','JUEGO')),
  size text not null check (size in ('Individual','Matrimonial','Queen','King')),
  amount numeric(12,2) not null check (amount >= 0), valid_from date not null,
  created_at timestamptz not null default now(),
  unique(model,product_type,size,valid_from)
);
-- Exact supplied tabulator: no rows for empty cells. Dates become effective on installation.
insert into public.sears_push_rates(model,product_type,size,amount,valid_from)
select v.model,v.kind,s.size,s.amount,(now() at time zone 'America/Mexico_City')::date
from (values
 ('MUGA','JUEGO',100,120,130,185), ('CASSAT','COLCHON',80,105,120,155),
 ('CASSAT','BOX',75,85,100,null), ('SECRET','COLCHON',105,135,150,210), ('SECRET','BOX',75,85,100,null),
 ('LIPA','COLCHON',120,155,170,220), ('LIPA','BOX',75,85,100,null),
 ('COLLINS','COLCHON',135,180,195,250), ('COLLINS','BOX',75,85,100,null),
 ('MACAO','COLCHON',190,245,270,350), ('MACAO','BOX',75,85,100,null), ('NASTE','JUEGO',290,355,null,null)
) v(model,kind,ind,mat,qs,ks)
cross join lateral (values ('Individual',v.ind),('Matrimonial',v.mat),('Queen',v.qs),('King',v.ks)) s(size,amount)
where s.amount is not null;

alter table public.sales_records add column sears_seller_id uuid references public.sears_sellers(id) on delete restrict;
create index sales_records_sears_seller_idx on public.sales_records(sears_seller_id) where sears_seller_id is not null;
create table public.sears_push_payments (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.sears_sellers(id) on delete restrict,
  period_start date not null, amount numeric(14,2) not null check (amount >= 0),
  payment_reference text not null check (length(btrim(payment_reference)) between 1 and 200),
  bank_name text not null, bank_last4 text not null,
  paid_at timestamptz not null default now(), paid_by uuid not null,
  unique(seller_id,payment_reference)
);
create table public.sears_push_entries (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null unique references public.sales_records(id) on delete restrict,
  seller_id uuid not null references public.sears_sellers(id) on delete restrict,
  store_id uuid not null references public.stores(id) on delete restrict,
  seller_name text not null, seller_number text not null,
  sale_date date not null, ticket_number text not null, sku text not null,
  sale_model text not null, size text not null, quantity integer not null check(quantity > 0),
  model text, product_type text, rate_id uuid references public.sears_push_rates(id),
  unit_amount numeric(12,2), amount numeric(14,2),
  period_start date generated always as (make_date(extract(year from sale_date)::int,extract(month from sale_date)::int,case when extract(day from sale_date)<=15 then 1 else 16 end)) stored,
  status text not null check (status in ('NEEDS_RATE','REVIEW','APPROVED','PAID','CANCELLED')),
  reviewed_at timestamptz, reviewed_by uuid, reason text,
  payment_id uuid references public.sears_push_payments(id), created_at timestamptz not null default now(),
  check ((status='NEEDS_RATE' and amount is null and rate_id is null) or status='CANCELLED' or (rate_id is not null and unit_amount is not null and amount=quantity*unit_amount)),
  check ((status='PAID') = (payment_id is not null))
);
create unique index sears_push_unique_eligible_ticket on public.sears_push_entries(store_id,sale_date,upper(btrim(ticket_number)),upper(btrim(sku))) where status <> 'CANCELLED';
create index sears_push_period_idx on public.sears_push_entries(period_start,store_id,status);

-- No privileged API is granted to anon or PUBLIC. RLS scopes all data access.
create function private.sears_is_store(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.stores s join public.account_stores ast on ast.store_id=s.id join public.accounts a on a.id=ast.account_id
    where s.id=p_store and s.active is true and upper(btrim(s.chain_name))='SEARS' and upper(btrim(s.brand_name))='SISTEMAS DE DESCANSO LORD' and a.active is true and a.name='Restonic · Sears');
$$;
create function private.sears_can_manage_store(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.sears_is_store(p_store) and coalesce(private.current_active_role()='ADMIN' or (
    private.current_active_role() in ('SUPERVISOR','SUPERVISOR_VILLARREAL') and exists(
      select 1 from public.account_supervisors sp join public.accounts a on a.id=sp.account_id join public.account_stores ast on ast.account_id=a.id
      where sp.supervisor_id=auth.uid() and sp.active is true and a.active is true and a.name='Restonic · Sears' and ast.store_id=p_store)),false);
$$;
create function private.sears_can_select_store(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
  select private.sears_is_store(p_store) and coalesce(private.current_active_role()='PROMOTOR' and exists(
    select 1 from public.employee_store_assignments esa join public.account_employees ae on ae.employee_id=esa.employee_id
    join public.accounts a on a.id=ae.account_id join public.account_stores ast on ast.account_id=a.id and ast.store_id=esa.store_id
    where esa.employee_id=auth.uid() and esa.store_id=p_store and esa.active is true and ae.active is true and a.active is true and a.name='Restonic · Sears'),false);
$$;
revoke all on function private.sears_is_store(uuid),private.sears_can_manage_store(uuid),private.sears_can_select_store(uuid) from public,anon,authenticated;
grant execute on function private.sears_can_manage_store(uuid),private.sears_can_select_store(uuid) to authenticated;

alter table public.sears_sellers enable row level security;
alter table public.sears_seller_bank_details enable row level security;
alter table public.sears_push_rates enable row level security;
alter table public.sears_push_entries enable row level security;
alter table public.sears_push_payments enable row level security;
revoke all on public.sears_sellers,public.sears_seller_bank_details,public.sears_push_rates,public.sears_push_entries,public.sears_push_payments from public,anon,authenticated;
grant select on public.sears_sellers,public.sears_seller_bank_details,public.sears_push_rates,public.sears_push_entries,public.sears_push_payments to authenticated;
grant insert(model,product_type,size,amount,valid_from) on public.sears_push_rates to authenticated;
create policy sears_seller_read on public.sears_sellers for select to authenticated using (private.sears_can_manage_store(store_id) or (active and seller_role='VENDEDOR' and private.sears_can_select_store(store_id)));
create policy sears_bank_admin_read on public.sears_seller_bank_details for select to authenticated using ((select private.current_active_role())='ADMIN');
create policy sears_rates_admin_read on public.sears_push_rates for select to authenticated using ((select private.current_active_role())='ADMIN');
create policy sears_rates_admin_insert on public.sears_push_rates for insert to authenticated with check ((select private.current_active_role())='ADMIN');
create policy sears_entries_admin_read on public.sears_push_entries for select to authenticated using ((select private.current_active_role())='ADMIN');
create policy sears_payments_admin_read on public.sears_push_payments for select to authenticated using ((select private.current_active_role())='ADMIN');

-- Restricted seller catalog management. Supervisor may supply a new CLABE but cannot retrieve it.
create function private.sears_save_seller(p_id uuid,p_store uuid,p_number text,p_name text,p_bank text,p_clabe text,p_active boolean,p_role text default 'VENDEDOR')
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_old public.sears_sellers%rowtype; v_bank text; v_last4 text; v_clabe text:=nullif(btrim(p_clabe),'');
begin
  if not private.sears_can_manage_store(p_store) then raise exception 'No tienes autorización para gestionar esta sucursal'; end if;
  if p_role is null or p_role not in ('VENDEDOR','GERENTE') then raise exception 'Selecciona vendedor o gerente'; end if;
  if p_active is null or nullif(btrim(p_number),'') is null or nullif(btrim(p_name),'') is null then raise exception 'Completa el nombre, número y estado del vendedor'; end if;
  if v_clabe is not null and v_clabe !~ '^[0-9]{18}$' then raise exception 'La CLABE debe tener 18 dígitos'; end if;
  if p_id is not null then
    select * into v_old from public.sears_sellers where id=p_id for update;
    if not found or v_old.store_id<>p_store or v_old.seller_number<>btrim(p_number) then raise exception 'El número y la sucursal de un vendedor existente no se pueden cambiar'; end if;
    v_last4:=v_old.bank_last4;
    if v_clabe is not null and v_old.bank_last4 is not null and private.current_active_role() is distinct from 'ADMIN' then
      raise exception 'Solo administración puede modificar una CLABE registrada';
    end if;
  end if;
  -- Do not allow a bank to be changed independently of the CLABE.
  v_bank:=nullif(btrim(p_bank),'');
  if v_clabe is not null then
    if v_bank is null then raise exception 'Indica el banco de la CLABE'; end if;
    v_last4:=right(v_clabe,4);
  elsif p_id is not null then
    if v_old.bank_last4 is not null and v_bank is distinct from v_old.bank_name then raise exception 'Para cambiar el banco captura también la CLABE'; end if;
    if v_old.bank_last4 is not null then v_bank:=v_old.bank_name; end if;
  end if;
  if p_id is null then
    insert into public.sears_sellers(store_id,seller_number,full_name,bank_name,bank_last4,active,seller_role)
    values(p_store,btrim(p_number),btrim(p_name),v_bank,v_last4,p_active,p_role) returning id into v_id;
  else
    update public.sears_sellers set full_name=btrim(p_name),bank_name=v_bank,bank_last4=v_last4,active=p_active,seller_role=p_role,updated_at=now() where id=p_id returning id into v_id;
  end if;
  if v_clabe is not null then
    insert into public.sears_seller_bank_details(seller_id,clabe,updated_by) values(v_id,v_clabe,auth.uid())
    on conflict(seller_id) do update set clabe=excluded.clabe,updated_at=now(),updated_by=auth.uid();
  end if;
  return v_id;
end $$;
create function private.sears_managed_stores() returns table(id uuid,name text) language sql stable security definer set search_path='' as $$
 select s.id,s.name from public.stores s where private.sears_can_manage_store(s.id) order by s.name;
$$;
create function public.sears_save_seller(p_id uuid,p_store uuid,p_number text,p_name text,p_bank text,p_clabe text,p_active boolean,p_role text default 'VENDEDOR') returns uuid language sql security invoker set search_path='' as $$
 select private.sears_save_seller(p_id,p_store,p_number,p_name,p_bank,p_clabe,p_active,p_role);
$$;
create function public.sears_managed_stores() returns table(id uuid,name text) language sql stable security invoker set search_path='' as $$ select * from private.sears_managed_stores(); $$;
revoke all on function private.sears_save_seller(uuid,uuid,text,text,text,text,boolean,text),private.sears_managed_stores(),public.sears_save_seller(uuid,uuid,text,text,text,text,boolean,text),public.sears_managed_stores() from public,anon,authenticated;
grant execute on function private.sears_save_seller(uuid,uuid,text,text,text,text,boolean,text),private.sears_managed_stores(),public.sears_save_seller(uuid,uuid,text,text,text,text,boolean,text),public.sears_managed_stores() to authenticated;

-- Frontend may omit seller only for the configured store, and only if assigned to it.
create function private.sears_seller_exempt(p_store uuid) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(private.sears_can_select_store(p_store) and exists(select 1 from private.sears_push_settings s where s.singleton and s.exempt_store_id=p_store),false);
$$;
create function public.sears_seller_exempt(p_store uuid) returns boolean language sql stable security invoker set search_path='' as $$select private.sears_seller_exempt(p_store)$$;
revoke all on function private.sears_seller_exempt(uuid),public.sears_seller_exempt(uuid) from public,anon,authenticated;
grant execute on function private.sears_seller_exempt(uuid),public.sears_seller_exempt(uuid) to authenticated;

-- For new Sears sales, seller association and scoped access are checked in the DB.
-- The flag is OFF at migration time to preserve compatibility with older clients.
create function private.sears_validate_sale() returns trigger language plpgsql security definer set search_path='' as $$
declare v_sears boolean; v_required boolean; v_exempt uuid;
begin
  if tg_op='UPDATE' then
    if old.sears_seller_id is not null and (new.sears_seller_id,new.store_id,new.employee_id,new.sale_date,new.ticket_number,new.sku,new.model,new.size,new.quantity,new.product_catalog_id,new.sku_source,new.amount) is distinct from (old.sears_seller_id,old.store_id,old.employee_id,old.sale_date,old.ticket_number,old.sku,old.model,old.size,old.quantity,old.product_catalog_id,old.sku_source,old.amount) then
      raise exception 'Venta vinculada a Push Money: cancela el incentivo antes de registrar una corrección';
    end if;
    if old.sears_seller_id is null and new.sears_seller_id is not null then raise exception 'Las ventas históricas no se reasignan automáticamente'; end if;
    return new;
  end if;
  select exists(select 1 from public.stores s where s.id=new.store_id and upper(btrim(s.chain_name))='SEARS' and upper(btrim(s.brand_name))='SISTEMAS DE DESCANSO LORD') into v_sears;
  select require_seller,exempt_store_id into v_required,v_exempt from private.sears_push_settings where singleton;
  if not v_sears then
    if new.sears_seller_id is not null then raise exception 'El vendedor Sears no corresponde a esta cadena'; end if;
    return new;
  end if;
  if new.sears_seller_id is null then
    if v_required and new.store_id is distinct from v_exempt then raise exception 'Selecciona un vendedor activo de Sears'; end if;
    if v_required and auth.uid() is not null and (new.employee_id is distinct from auth.uid() or not private.sears_can_select_store(new.store_id)) then
      raise exception 'No tienes autorización para registrar ventas en esta tienda';
    end if;
    return new;
  end if;
  if not private.sears_is_store(new.store_id) then raise exception 'Selecciona un vendedor activo de esta tienda'; end if;
  perform v.id from public.sears_sellers v where v.id=new.sears_seller_id and v.store_id=new.store_id and v.active is true and v.seller_role='VENDEDOR' for share;
  if not found then raise exception 'Selecciona un vendedor activo de esta tienda'; end if;
  if auth.uid() is not null and (new.employee_id is distinct from auth.uid() or not private.sears_can_select_store(new.store_id)) then raise exception 'No tienes autorización para registrar ventas en esta tienda'; end if;
  if not exists(select 1 from public.profiles p join public.employee_store_assignments esa on esa.employee_id=p.id join public.account_employees ae on ae.employee_id=p.id join public.accounts a on a.id=ae.account_id join public.account_stores ast on ast.account_id=a.id and ast.store_id=esa.store_id where p.id=new.employee_id and p.active is true and p.role='PROMOTOR' and esa.store_id=new.store_id and esa.active is true and ae.active is true and a.active is true and a.name='Restonic · Sears') then raise exception 'Promotor sin asignación activa en esta tienda'; end if;
  if new.quantity<=0 or nullif(btrim(new.sku),'') is null or nullif(btrim(new.model),'') is null or nullif(btrim(new.size),'') is null or nullif(btrim(new.ticket_number),'') is null or new.amount<=0 then raise exception 'Completa los datos de la venta'; end if;
  return new;
end $$;
create trigger zz_sears_validate_sale before insert or update on public.sales_records for each row execute function private.sears_validate_sale();

create function private.sears_product_key(p_model text,p_size text) returns table(model text,kind text,size text) language sql immutable set search_path='' as $$
 with n as (select translate(upper(btrim(p_model)),'ÁÉÍÓÚÜÄ','AEIOUUA') as m)
 select case when n.m ~ '^(COLCHON|BOX|COLCHON Y BOX( CON BASE)?) (MUGA|CASSAT|SECRET|LIPA|COLLINS|MACAO|NASTE)( JGO)?$' then (regexp_match(n.m,'(MUGA|CASSAT|SECRET|LIPA|COLLINS|MACAO|NASTE)( JGO)?$'))[1] end,
 case when n.m like 'COLCHON Y BOX %' then 'JUEGO' when n.m like 'COLCHON %' then 'COLCHON' when n.m like 'BOX %' then 'BOX' end,
 case upper(btrim(p_size)) when 'INDIVIDUAL' then 'Individual' when 'MATRIMONIAL' then 'Matrimonial' when 'QUEEN' then 'Queen' when 'KING' then 'King' end from n;
$$;
create function private.sears_create_push_entry() returns trigger language plpgsql security definer set search_path='' as $$
declare v_seller public.sears_sellers%rowtype; v_rate public.sears_push_rates%rowtype; v_model text; v_kind text; v_size text;
begin
  if new.sears_seller_id is null then return new; end if;
  select * into v_seller from public.sears_sellers where id=new.sears_seller_id;
  select k.model,k.kind,k.size into v_model,v_kind,v_size from private.sears_product_key(new.model,new.size) k;
  select * into v_rate from public.sears_push_rates r where r.model=v_model and r.product_type=v_kind and r.size=v_size and r.valid_from<=new.sale_date order by r.valid_from desc limit 1;
  insert into public.sears_push_entries(sale_id,seller_id,store_id,seller_name,seller_number,sale_date,ticket_number,sku,sale_model,size,quantity,model,product_type,rate_id,unit_amount,amount,status)
  values(new.id,v_seller.id,new.store_id,v_seller.full_name,v_seller.seller_number,new.sale_date,new.ticket_number,new.sku,new.model,new.size,new.quantity,v_model,v_kind,v_rate.id,v_rate.amount,new.quantity*v_rate.amount,case when v_rate.id is null then 'NEEDS_RATE' else 'REVIEW' end);
  return new;
end $$;
create trigger sears_create_push_entry after insert on public.sales_records for each row execute function private.sears_create_push_entry();
revoke all on function private.sears_validate_sale(),private.sears_product_key(text,text),private.sears_create_push_entry() from public,anon,authenticated;

-- Administrative review/cancellation and explicit recalculation of missing tariffs.
create function private.sears_review_push(p_id uuid,p_action text,p_reason text default null) returns void language plpgsql security definer set search_path='' as $$
declare e public.sears_push_entries%rowtype; r public.sears_push_rates%rowtype;
begin
 if private.current_active_role() is distinct from 'ADMIN' then raise exception 'Solo administración'; end if;
 select * into e from public.sears_push_entries where id=p_id for update;
 if not found then raise exception 'Registro no encontrado'; end if;
 if p_action='approve' and e.status='REVIEW' then
   update public.sears_push_entries set status='APPROVED',reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
 elsif p_action='cancel' and e.status in ('REVIEW','APPROVED','NEEDS_RATE') then
   if nullif(btrim(p_reason),'') is null then raise exception 'Indica el motivo de cancelación'; end if;
   update public.sears_push_entries set status='CANCELLED',reason=btrim(p_reason),reviewed_at=now(),reviewed_by=auth.uid() where id=p_id;
 elsif p_action='recalculate' and e.status='NEEDS_RATE' then
   select * into r from public.sears_push_rates where model=e.model and product_type=e.product_type and size=(select k.size from private.sears_product_key(e.sale_model,e.size) k) and valid_from<=e.sale_date order by valid_from desc limit 1;
   if not found then raise exception 'No hay tarifa aplicable a la fecha y producto'; end if;
   update public.sears_push_entries set rate_id=r.id,unit_amount=r.amount,amount=r.amount*e.quantity,status='REVIEW' where id=p_id;
 else raise exception 'Operación no permitida para este estado'; end if;
end $$;
create function public.sears_review_push(p_id uuid,p_action text,p_reason text default null) returns void language sql security invoker set search_path='' as $$ select private.sears_review_push(p_id,p_action,p_reason); $$;

-- Record an actual transfer made outside EDVA, not a payment instruction. A single transaction
-- locks all selected entries and rejects duplicates, wrong sellers or mixed pay periods.
create function private.sears_record_payment(p_ids uuid[],p_reference text) returns uuid language plpgsql security definer set search_path='' as $$
declare v_count integer; v_seller uuid; v_period date; v_amt numeric; v_payment uuid; v_bank text; v_last4 text;
begin
 if private.current_active_role() is distinct from 'ADMIN' then raise exception 'Solo administración'; end if;
 if coalesce(cardinality(p_ids),0)=0 or nullif(btrim(p_reference),'') is null then raise exception 'Selecciona incentivos y captura la referencia de transferencia'; end if;
 perform id from public.sears_push_entries where id=any(p_ids) order by id for update;
 select count(*),min(seller_id::text)::uuid,min(period_start),sum(amount) into v_count,v_seller,v_period,v_amt from public.sears_push_entries where id=any(p_ids) and status='APPROVED';
 if v_count<>cardinality(p_ids) or exists(select 1 from public.sears_push_entries where id=any(p_ids) and (seller_id<>v_seller or period_start<>v_period)) then raise exception 'Los registros deben estar aprobados y corresponder al mismo vendedor y quincena'; end if;
 select s.bank_name,s.bank_last4 into v_bank,v_last4 from public.sears_sellers s join public.sears_seller_bank_details b on b.seller_id=s.id where s.id=v_seller for update of s,b;
 if not found or v_bank is null or v_last4 is null then raise exception 'El vendedor no tiene datos bancarios completos'; end if;
 insert into public.sears_push_payments(seller_id,period_start,amount,payment_reference,bank_name,bank_last4,paid_by)
 values(v_seller,v_period,v_amt,btrim(p_reference),v_bank,v_last4,auth.uid()) returning id into v_payment;
 update public.sears_push_entries set status='PAID',payment_id=v_payment where id=any(p_ids);
 return v_payment;
end $$;
create function public.sears_record_payment(p_ids uuid[],p_reference text) returns uuid language sql security invoker set search_path='' as $$ select private.sears_record_payment(p_ids,p_reference); $$;
revoke all on function private.sears_review_push(uuid,text,text),public.sears_review_push(uuid,text,text),private.sears_record_payment(uuid[],text),public.sears_record_payment(uuid[],text) from public,anon,authenticated;
grant execute on function private.sears_review_push(uuid,text,text),public.sears_review_push(uuid,text,text),private.sears_record_payment(uuid[],text),public.sears_record_payment(uuid[],text) to authenticated;

-- Admin-only audited batch entry. Existing catalog entries are never overwritten.
-- The supplied file remains in the browser; no import is performed by this migration.
create function private.sears_import_sellers(p_rows jsonb,p_activate boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; v_store uuid; v_number text; v_created integer:=0; v_skipped integer:=0;
begin
 if private.current_active_role() is distinct from 'ADMIN' then raise exception 'Solo administración'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 or p_activate is null then raise exception 'Selecciona de 1 a 500 vendedores'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
   v_store:=(r->>'store_id')::uuid; v_number:=btrim(r->>'seller_number');
   if not private.sears_can_manage_store(v_store) then raise exception 'Sucursal no autorizada'; end if;
   if exists(select 1 from public.sears_sellers where store_id=v_store and seller_number=v_number) then
     v_skipped:=v_skipped+1;
   else
     perform private.sears_save_seller(null,v_store,v_number,r->>'full_name',r->>'bank_name',r->>'clabe',p_activate,coalesce(r->>'seller_role','VENDEDOR'));
     v_created:=v_created+1;
   end if;
 end loop;
 return jsonb_build_object('created',v_created,'skipped',v_skipped);
end $$;
create function public.sears_import_sellers(p_rows jsonb,p_activate boolean default false) returns jsonb language sql security invoker set search_path='' as $$select private.sears_import_sellers(p_rows,p_activate)$$;
revoke all on function private.sears_import_sellers(jsonb,boolean),public.sears_import_sellers(jsonb,boolean) from public,anon,authenticated;
grant execute on function private.sears_import_sellers(jsonb,boolean),public.sears_import_sellers(jsonb,boolean) to authenticated;
