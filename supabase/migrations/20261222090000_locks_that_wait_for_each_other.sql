begin;
-- Two contracts for the same product, created at the same moment, stopped each
-- other. Inserting a contract holds a key share on its product. At commit these
-- checks asked for the product FOR UPDATE, which waits for every other key
-- share, so both waited for the other. The API retries a deadlock by itself and
-- the retry took a new key share first: the loop never ended and used up every
-- database connection.
--
-- FOR NO KEY UPDATE is enough. It still makes contracts, price changes and new
-- terms for one product take turns, and it does not conflict with a key share.
create or replace function public.assert_contract_readiness(p_tenant uuid, p_product uuid, p_title text, p_body text, p_terms text, p_price jsonb DEFAULT NULL::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_price jsonb := p_price;
  v_name text;
  v_terms text := btrim(regexp_replace(coalesce(p_terms,''),'<[^>]*>',' ','g'));
begin
  perform 1 from public.products where tenant_id=p_tenant and id=p_product and active for no key update;
  if not found then raise exception 'contract_active_product_required'; end if;
  if nullif(btrim(regexp_replace(coalesce(p_title,''),'<[^>]*>',' ','g')),'') is null
    or nullif(btrim(regexp_replace(coalesce(p_body,''),'<[^>]*>',' ','g')),'') is null then
    raise exception 'contract_complete_content_required';
  end if;
  if v_terms='' or v_terms ~* '(här[[:space:]]+ska|\mTODO\M|\mTBD\M|\[fyll[[:space:]]+i)' then
    raise exception 'contract_final_terms_required';
  end if;
  if v_price is null then
    select to_jsonb(p) into v_price from public.product_price_versions p
      where p.tenant_id=p_tenant and p.product_id=p_product and p.active
        and p.valid_from<=current_date and (p.valid_to is null or p.valid_to>=current_date)
      order by p.version desc limit 1 for share;
  end if;
  if v_price is null or jsonb_typeof(v_price)<>'object' then raise exception 'contract_effective_price_required'; end if;
  -- Exact same required syntax as the renderer: ?fallback is optional. A field
  -- used both optionally and required is still required. Numeric zero is valid.
  for v_name in select distinct m[1] from regexp_matches(
    coalesce(p_title,'')||E'\n'||coalesce(p_body,'')||E'\n'||coalesce(p_terms,''),
    '\{\{[[:space:]]*price\.([a-zA-Z0-9_.-]+)[[:space:]]*\}\}', 'g') as m
  loop
    if v_price->v_name is null or v_price->v_name='null'::jsonb or v_price->>v_name='' then
      raise exception 'contract_required_price_value_missing:%',v_name;
    end if;
  end loop;
end $function$;

create or replace function public.enforce_new_contract_current_price()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v public.contract_versions%rowtype; c public.contracts%rowtype; v_current uuid;
begin
 select * into v from public.contract_versions where tenant_id=new.tenant_id and id=new.id;
 if not found or v.version<>1 or v.template_version_id is null or v.price_version_id is null then return null; end if;
 select * into c from public.contracts where tenant_id=v.tenant_id and id=v.contract_id;
 if not found or c.product_id is null then return null; end if;
 perform 1 from public.products where tenant_id=c.tenant_id and id=c.product_id for no key update;
 -- Leave missing/expired/cross-product failures to the canonical readiness guard.
 if not exists(select 1 from public.product_price_versions where tenant_id=c.tenant_id and product_id=c.product_id
   and id=v.price_version_id and active and valid_from<=current_date and (valid_to is null or valid_to>=current_date)) then return null; end if;
 select id into v_current from public.product_price_versions where tenant_id=c.tenant_id and product_id=c.product_id
   and active and valid_from<=current_date and (valid_to is null or valid_to>=current_date) order by version desc limit 1;
 if v.price_version_id is distinct from v_current then raise exception 'contract_current_price_required'; end if;
 return null;
end $function$;

create or replace function public.revise_product_contract_terms(p_product_id uuid, p_expected_price_id uuid, p_binding_months integer, p_notice_months integer, p_payment_terms_days integer, p_request_key uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare v_tenant uuid:=public.current_tenant_id(); v_actor uuid:=auth.uid();
 v_base public.product_price_versions%rowtype; v_request private.product_price_revision_requests%rowtype;
 v_new uuid; v_version integer;
begin
 if v_tenant is null or v_actor is null then raise exception 'authentication_required'; end if;
 if not public.has_current_role(array['owner','admin']) then raise exception 'product_manage_permission_required'; end if;
 if p_request_key is null then raise exception 'price_revision_request_key_required'; end if;
 if p_binding_months<0 or p_binding_months>240 or p_notice_months<0 or p_notice_months>120
   or p_payment_terms_days is null or p_payment_terms_days<0 or p_payment_terms_days>365 then raise exception 'product_contract_terms_invalid'; end if;
 perform 1 from public.products where tenant_id=v_tenant and id=p_product_id for no key update;
 if not found then raise exception 'product_not_found'; end if;
 select * into v_request from private.product_price_revision_requests where tenant_id=v_tenant and request_key=p_request_key;
 if found then
   if row(v_request.product_id,v_request.base_price_id,v_request.binding_months,v_request.notice_months,v_request.payment_terms_days)
     is distinct from row(p_product_id,p_expected_price_id,p_binding_months,p_notice_months,p_payment_terms_days) then
     raise exception 'price_revision_idempotency_conflict';
   end if;
   return v_request.new_price_id;
 end if;
 select * into v_base from public.product_price_versions where tenant_id=v_tenant and product_id=p_product_id and active
   and valid_from<=current_date and (valid_to is null or valid_to>=current_date) order by version desc limit 1 for share;
 if not found then raise exception 'product_effective_price_required'; end if;
 if p_expected_price_id is distinct from v_base.id then raise exception 'price_version_changed_reload'; end if;
 if exists(select 1 from public.product_price_versions where tenant_id=v_tenant and product_id=p_product_id and active and valid_from>current_date) then
   raise exception 'scheduled_price_version_requires_review';
 end if;
 select coalesce(max(version),0)+1 into v_version from public.product_price_versions where tenant_id=v_tenant and product_id=p_product_id;
 insert into public.product_price_versions(tenant_id,product_id,version,currency,setup_fee,recurring_fee,recurring_interval,
  variable_fees,discounts,binding_months,notice_months,payment_terms_days,terms,valid_from,valid_to,active)
 values(v_tenant,p_product_id,v_version,v_base.currency,v_base.setup_fee,v_base.recurring_fee,v_base.recurring_interval,
  v_base.variable_fees,v_base.discounts,p_binding_months,p_notice_months,p_payment_terms_days,v_base.terms,current_date,v_base.valid_to,true)
 returning id into v_new;
 insert into private.product_price_revision_requests(tenant_id,request_key,product_id,base_price_id,new_price_id,binding_months,notice_months,payment_terms_days)
 values(v_tenant,p_request_key,p_product_id,v_base.id,v_new,p_binding_months,p_notice_months,p_payment_terms_days);
 insert into public.audit_logs(tenant_id,actor_user_id,action,entity_type,entity_id,before_data,after_data)
 values(v_tenant,v_actor,'product.contract_terms_revised','product',p_product_id::text,
  jsonb_build_object('price_version_id',v_base.id,'binding_months',v_base.binding_months,'notice_months',v_base.notice_months,'payment_terms_days',v_base.payment_terms_days),
  jsonb_build_object('price_version_id',v_new,'version',v_version,'binding_months',p_binding_months,'notice_months',p_notice_months,'payment_terms_days',p_payment_terms_days));
 return v_new;
end $function$;

-- The same with two receipts for one e-mail: the receipt is saved first, which
-- holds a key share on the message, and then the message was asked for FOR UPDATE.
create or replace function public.apply_resend_delivery_event(p_tenant_id uuid, p_email_message_id uuid, p_provider_event_id text, p_provider_event_type text, p_status text, p_occurred_at timestamp with time zone, p_payload jsonb DEFAULT '{}'::jsonb, p_failure_message text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email public.email_messages%rowtype;
  v_event_id uuid;
  v_apply boolean:=false;
  v_reason text;
  v_occurred timestamptz:=coalesce(p_occurred_at,now());
  v_current_rank integer;
  v_new_rank integer;
  v_permanent boolean:=p_status in ('failed','bounced','complained','suppressed','cancelled','dead_letter');
  v_request record;
begin
  if auth.role()<>'service_role' then raise exception 'service_role_required'; end if;
  if p_status not in ('draft','queued','submitting','created','sent','delayed','delivered','opened','clicked','failed','bounced','complained','suppressed','cancelled','dead_letter') then
    raise exception 'invalid_delivery_status';
  end if;

  insert into public.email_delivery_events(
    tenant_id,email_message_id,provider_event_id,provider_event_type,delivery_status,occurred_at,payload
  ) values(p_tenant_id,p_email_message_id,p_provider_event_id,p_provider_event_type,p_status::public.delivery_status,v_occurred,coalesce(p_payload,'{}'::jsonb))
  on conflict(provider,provider_event_id) do nothing returning id into v_event_id;
  if v_event_id is null then
    update public.provider_webhook_events
    set status='processed',processed_at=coalesce(processed_at,now()),attempts=greatest(attempts,1),last_error=null
    where tenant_id=p_tenant_id and provider='resend' and provider_event_id=p_provider_event_id;
    return jsonb_build_object('duplicate',true,'applied',false);
  end if;

  select * into v_email from public.email_messages where tenant_id=p_tenant_id and id=p_email_message_id for no key update;
  if not found then raise exception 'email_message_not_found'; end if;
  v_current_rank:=public.delivery_status_rank(v_email.status::text);
  v_new_rank:=public.delivery_status_rank(p_status);
  if v_email.provider_status_at is null then
    v_apply:=true; v_reason:='first_provider_event';
  elsif v_occurred < v_email.provider_status_at then
    v_reason:='older_provider_event';
  elsif v_new_rank < v_current_rank then
    v_reason:='regressive_provider_event';
  else
    v_apply:=true;
    v_reason:=case when v_occurred=v_email.provider_status_at then 'same_time_non_regressive' else 'newer_non_regressive' end;
  end if;

  if v_apply then
    update public.email_messages set
      status=p_status::public.delivery_status,provider_status=p_provider_event_type,provider_status_at=v_occurred,
      sent_at=case when p_status='sent' then coalesce(sent_at,v_occurred) else sent_at end,
      delivered_at=case when p_status='delivered' then coalesce(delivered_at,v_occurred) else delivered_at end,
      opened_at=case when p_status='opened' then coalesce(opened_at,v_occurred) else opened_at end,
      clicked_at=case when p_status='clicked' then coalesce(clicked_at,v_occurred) else clicked_at end,
      delayed_at=case when p_status='delayed' then coalesce(delayed_at,v_occurred) else delayed_at end,
      bounced_at=case when p_status='bounced' then coalesce(bounced_at,v_occurred) else bounced_at end,
      complained_at=case when p_status='complained' then coalesce(complained_at,v_occurred) else complained_at end,
      suppressed_at=case when p_status='suppressed' then coalesce(suppressed_at,v_occurred) else suppressed_at end,
      error_message=case when v_permanent then left(coalesce(p_failure_message,p_provider_event_type),500) else error_message end,
      failure_code=case when v_permanent then p_status else failure_code end
    where tenant_id=p_tenant_id and id=p_email_message_id;

    update public.contract_deliveries set
      status=p_status::public.delivery_status,provider_status=p_provider_event_type,provider_status_at=v_occurred,
      sent_at=case when p_status='sent' then coalesce(sent_at,v_occurred) else sent_at end,
      delivered_at=case when p_status='delivered' then coalesce(delivered_at,v_occurred) else delivered_at end,
      opened_at=case when p_status='opened' then coalesce(opened_at,v_occurred) else opened_at end,
      clicked_at=case when p_status='clicked' then coalesce(clicked_at,v_occurred) else clicked_at end,
      delayed_at=case when p_status='delayed' then coalesce(delayed_at,v_occurred) else delayed_at end,
      bounced_at=case when p_status='bounced' then coalesce(bounced_at,v_occurred) else bounced_at end,
      complained_at=case when p_status='complained' then coalesce(complained_at,v_occurred) else complained_at end,
      suppressed_at=case when p_status='suppressed' then coalesce(suppressed_at,v_occurred) else suppressed_at end,
      failure_code=case when v_permanent then p_status else failure_code end,
      failure_message=case when v_permanent then left(coalesce(p_failure_message,p_provider_event_type),500) else failure_message end
    where tenant_id=p_tenant_id and email_message_id=p_email_message_id
      and (provider_status_at is null or provider_status_at<=v_occurred);

    if v_email.contract_id is not null then
      insert into public.contract_events(tenant_id,contract_id,event_type,payload)
      values(p_tenant_id,v_email.contract_id,p_provider_event_type,jsonb_build_object(
        'provider_event_id',p_provider_event_id,
        'email_message_id',p_email_message_id,
        'status',p_status,
        'occurred_at',v_occurred,
        'projection_reason',v_reason
      ));

      if p_status='delivered' then
        update public.contracts set status='delivered'
        where tenant_id=p_tenant_id and id=v_email.contract_id and status='sent';
      elsif p_status in ('opened','clicked') then
        update public.contracts set status='opened'
        where tenant_id=p_tenant_id and id=v_email.contract_id and status in ('sent','delivered');
      end if;

      if v_permanent then
        for v_request in
          select id from public.contract_acceptance_requests
          where tenant_id=p_tenant_id and contract_id=v_email.contract_id and status='pending'
          for update
        loop
          perform public.cancel_contract_reminders(v_request.id,p_status);
        end loop;
      end if;
    end if;

    if v_email.customer_id is not null and p_status in ('complained','suppressed') then
      update public.customers
      set do_not_email=true,blocked_reason='Resend '||p_status
      where tenant_id=p_tenant_id and id=v_email.customer_id;
    end if;
  end if;

  update public.email_delivery_events set projection_applied=v_apply,projection_reason=v_reason where id=v_event_id;
  update public.provider_webhook_events
  set status='processed',processed_at=now(),attempts=greatest(attempts,1),last_error=null
  where tenant_id=p_tenant_id and provider='resend' and provider_event_id=p_provider_event_id;
  return jsonb_build_object(
    'duplicate',false,'applied',v_apply,'reason',v_reason,'permanent',v_permanent,
    'contract_id',v_email.contract_id,'customer_id',v_email.customer_id,'status',p_status
  );
end $function$;
commit;