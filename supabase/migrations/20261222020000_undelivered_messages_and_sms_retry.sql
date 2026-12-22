begin;
-- A provider that answers "no" has not taken the SMS, and neither has one that
-- still does not know our reference after a quarter of an hour. Until now both
-- left the message in "submitting" for good: prepare_sms_submission refuses any
-- job that has submitted once. These are the only two ways back to the queue.
create function public.release_sms_submission(p_tenant_id uuid,p_message_id uuid,p_job_id uuid,p_worker text,p_attempt integer,p_reason text,p_error text default null)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_job public.outbox_jobs%rowtype; v_submission jsonb; v_started timestamptz;
begin
  if p_reason is null or p_reason not in ('refused_by_provider','absent_at_provider') then raise exception 'invalid_sms_release_reason'; end if;
  select * into v_job from public.outbox_jobs where tenant_id=p_tenant_id and id=p_job_id
    and aggregate_id=p_message_id and job_type='sms.send' and status='processing'
    and locked_by=p_worker and attempts=p_attempt and locked_at>=now()-interval '5 minutes' for update;
  if not found then raise exception 'outbox_lease_lost'; end if;
  v_submission:=v_job.payload->'sms_submission';
  v_started:=(v_submission->>'started_at')::timestamptz;
  -- Only the attempt that got the refusal knows about it. For an absent message
  -- the lower bound leaves room for a slow provider index; the upper bound stays
  -- well inside the period the provider lets us search.
  if v_started is null
    or (p_reason='refused_by_provider' and (v_submission->>'worker' is distinct from p_worker or (v_submission->>'attempt')::integer is distinct from p_attempt))
    or (p_reason='absent_at_provider' and v_started not between now()-interval '3 days' and now()-interval '15 minutes')
  then raise exception 'sms_submission_requires_provider_reconciliation'; end if;
  -- The reason belongs to this attempt, not to a message that may yet arrive.
  update public.sms_messages set status='queued'
    where tenant_id=p_tenant_id and id=p_message_id and status='submitting' and provider_message_id is null;
  if not found then raise exception 'sms_submission_requires_provider_reconciliation'; end if;
  update public.outbox_jobs set payload=(payload-'sms_submission')||jsonb_build_object('sms_released_submissions',
    coalesce(payload->'sms_released_submissions','[]'::jsonb)||jsonb_build_array(v_submission||jsonb_build_object('released_at',now(),'reason',p_reason,'error',left(p_error,500))))
    where id=p_job_id;
end $$;

-- A message that will never be sent must say so everywhere it is shown: in the
-- message list, on the contract and on the reminder that asked for it.
create function public.close_undelivered_message(p_tenant_id uuid,p_message_id uuid,p_channel text,p_job_id uuid,p_worker text,p_status text,p_reason text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare v_code text;
begin
  if p_channel is null or p_channel not in ('sms','email') then raise exception 'invalid_delivery_channel'; end if;
  if p_status is null or p_status not in ('cancelled','dead_letter') then raise exception 'invalid_undelivered_status'; end if;
  perform 1 from public.outbox_jobs where tenant_id=p_tenant_id and id=p_job_id and aggregate_id=p_message_id
    and job_type=p_channel||'.send' and status='processing' and locked_by=p_worker for update;
  if not found then raise exception 'outbox_lease_lost'; end if;
  v_code:=case when p_status='cancelled' then 'contact_policy_blocked' else 'permanent_error' end;
  -- Once the provider has accepted a message, its receipts decide the status.
  if p_channel='sms' then
    update public.sms_messages set status=p_status::public.delivery_status,error_message=left(p_reason,500)
      where tenant_id=p_tenant_id and id=p_message_id and direction='outbound' and provider_message_id is null;
  else
    update public.email_messages set status=p_status::public.delivery_status,provider_status=p_status,error_message=left(p_reason,500)
      where tenant_id=p_tenant_id and id=p_message_id and direction='outbound' and provider_message_id is null;
  end if;
  if not found then return false; end if;
  update public.contract_deliveries set status=p_status::public.delivery_status,provider_status=p_status,failure_code=v_code,failure_message=left(p_reason,500)
    where tenant_id=p_tenant_id and ((p_channel='sms' and sms_message_id=p_message_id) or (p_channel='email' and email_message_id=p_message_id));
  -- A reminder sent both ways has only failed when neither half can arrive.
  update public.contract_reminders r set status='failed',cancel_reason=left(p_reason,200)
    where r.tenant_id=p_tenant_id and r.status in ('scheduled','queued')
      and ((p_channel='sms' and r.sms_message_id=p_message_id) or (p_channel='email' and r.email_message_id=p_message_id))
      and not exists(select 1 from public.sms_messages s where s.tenant_id=r.tenant_id and s.id=r.sms_message_id
        and s.status not in ('failed','bounced','complained','suppressed','cancelled','dead_letter'))
      and not exists(select 1 from public.email_messages e where e.tenant_id=r.tenant_id and e.id=r.email_message_id
        and e.status not in ('failed','bounced','complained','suppressed','cancelled','dead_letter'));
  return true;
end $$;
revoke all on function public.release_sms_submission(uuid,uuid,uuid,text,integer,text,text),public.close_undelivered_message(uuid,uuid,text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.release_sms_submission(uuid,uuid,uuid,text,integer,text,text),public.close_undelivered_message(uuid,uuid,text,uuid,text,text,text) to service_role;
commit;
