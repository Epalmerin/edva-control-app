-- Acumulado Sears: una transferencia externa puede liquidar incentivos
-- aprobados del mismo vendedor y sucursal, aunque pertenezcan a distintos cortes.
-- No altera importes, tarifas, estados ni pagos existentes.
create or replace function private.sears_record_payment(p_ids uuid[], p_reference text)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_count integer;
  v_updated integer;
  v_seller uuid;
  v_store uuid;
  v_period date;
  v_amt numeric;
  v_payment uuid;
  v_bank text;
  v_last4 text;
begin
  if auth.uid() is null or private.current_active_role() is distinct from 'ADMIN' then
    raise exception 'Solo administración';
  end if;
  if coalesce(cardinality(p_ids), 0) = 0 or
     nullif(btrim(p_reference), '') is null or length(btrim(p_reference)) > 200 then
    raise exception 'Selecciona incentivos y captura una referencia de transferencia válida';
  end if;

  -- Serializar intentos concurrentes y validar todos los IDs antes de escribir.
  perform id from public.sears_push_entries where id = any(p_ids) order by id for update;
  select count(*), min(seller_id::text)::uuid, min(store_id::text)::uuid,
         min(period_start), sum(amount)
    into v_count, v_seller, v_store, v_period, v_amt
    from public.sears_push_entries
   where id = any(p_ids) and status = 'APPROVED' and payment_id is null and amount is not null and amount >= 0;

  if v_count <> cardinality(p_ids) or v_amt is null or v_amt < 0
     or exists (
       select 1 from public.sears_push_entries
       where id = any(p_ids) and (seller_id <> v_seller or store_id <> v_store)
     ) then
    raise exception 'Los registros deben estar aprobados y corresponder al mismo vendedor y sucursal';
  end if;

  -- La CLABE completa sigue sin salir de la capa de administración.
  select s.bank_name, s.bank_last4 into v_bank, v_last4
    from public.sears_sellers s
    join public.sears_seller_bank_details b on b.seller_id = s.id
   where s.id = v_seller and s.store_id = v_store
     and b.clabe ~ '^[0-9]{18}$' and right(b.clabe,4) = s.bank_last4
   for update of s,b;
  if not found or nullif(btrim(v_bank), '') is null or v_last4 is null then
    raise exception 'El vendedor no tiene datos bancarios completos';
  end if;

  -- period_start se conserva como el primer corte incluido por compatibilidad
  -- histórica. Los periodos reales siguen en cada incentivo vinculado al pago.
  insert into public.sears_push_payments(seller_id,period_start,amount,payment_reference,bank_name,bank_last4,paid_by)
    values(v_seller,v_period,v_amt,btrim(p_reference),v_bank,v_last4,auth.uid())
    returning id into v_payment;

  update public.sears_push_entries
     set status = 'PAID', payment_id = v_payment
   where id = any(p_ids) and status = 'APPROVED' and payment_id is null;
  get diagnostics v_updated = row_count;
  if v_updated <> cardinality(p_ids) then
    raise exception 'Los incentivos cambiaron durante el registro; actualiza y revisa el saldo';
  end if;
  return v_payment;
end;
$function$;

comment on column public.sears_push_payments.period_start is
  'Primer corte de venta incluido en la transferencia externa; las fechas originales se conservan en sears_push_entries.';
