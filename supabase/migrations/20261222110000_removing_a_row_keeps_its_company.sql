begin;
-- These links hold a company and a row, and should forget the row when it is
-- removed. Without a column list the database empties the company too, which is
-- never allowed, so the removal was refused. A customer with an imported contact
-- person could not be erased (GDPR), the same with one called from a list, and
-- an import could not take back its contact persons.
--
-- Each link keeps its name and its rule. Only what is emptied changes.
set local lock_timeout='10s';
alter table public.activities
  drop constraint activities_call_tenant_fk,
  add constraint activities_call_tenant_fk FOREIGN KEY (tenant_id, call_id) REFERENCES public.calls(tenant_id, id) ON DELETE SET NULL (call_id);
alter table public.activities
  drop constraint activities_claimed_by_fk,
  add constraint activities_claimed_by_fk FOREIGN KEY (tenant_id, claimed_by) REFERENCES public.tenant_memberships(tenant_id, user_id) ON DELETE SET NULL (claimed_by);
alter table public.activities
  drop constraint activities_list_tenant_fk,
  add constraint activities_list_tenant_fk FOREIGN KEY (tenant_id, list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (list_id);
alter table public.calls
  drop constraint calls_callback_activity_tenant_fk,
  add constraint calls_callback_activity_tenant_fk FOREIGN KEY (tenant_id, callback_activity_id) REFERENCES public.activities(tenant_id, id) ON DELETE SET NULL (callback_activity_id);
alter table public.calls
  drop constraint calls_contact_person_tenant_fk,
  add constraint calls_contact_person_tenant_fk FOREIGN KEY (tenant_id, contact_person_id) REFERENCES public.contact_people(tenant_id, id) ON DELETE SET NULL (contact_person_id);
alter table public.calls
  drop constraint calls_dialer_session_tenant_fk,
  add constraint calls_dialer_session_tenant_fk FOREIGN KEY (tenant_id, dialer_session_id) REFERENCES public.dialer_sessions(tenant_id, id) ON DELETE SET NULL (dialer_session_id);
alter table public.calls
  drop constraint calls_list_member_tenant_fk,
  add constraint calls_list_member_tenant_fk FOREIGN KEY (tenant_id, list_member_id) REFERENCES public.customer_list_members(tenant_id, id) ON DELETE SET NULL (list_member_id);
alter table public.calls
  drop constraint calls_list_tenant_fk,
  add constraint calls_list_tenant_fk FOREIGN KEY (tenant_id, list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (list_id);
alter table public.calls
  drop constraint calls_team_tenant_fk,
  add constraint calls_team_tenant_fk FOREIGN KEY (tenant_id, team_id) REFERENCES public.teams(tenant_id, id) ON DELETE SET NULL (team_id);
alter table public.campaign_contact_candidates
  drop constraint campaign_contact_candidates_tenant_id_segment_id_fkey,
  add constraint campaign_contact_candidates_tenant_id_segment_id_fkey FOREIGN KEY (tenant_id, segment_id) REFERENCES public.segments(tenant_id, id) ON DELETE SET NULL (segment_id);
alter table public.campaigns
  drop constraint campaigns_caller_id_phone_number_tenant_fk,
  add constraint campaigns_caller_id_phone_number_tenant_fk FOREIGN KEY (tenant_id, caller_id_phone_number_id) REFERENCES public.phone_numbers(tenant_id, id) ON DELETE SET NULL (caller_id_phone_number_id);
alter table public.contact_people
  drop constraint contact_people_source_import_fk,
  add constraint contact_people_source_import_fk FOREIGN KEY (tenant_id, source_import_run_id) REFERENCES public.import_runs(tenant_id, id) ON DELETE SET NULL (source_import_run_id);
alter table public.contract_reminders
  drop constraint contract_reminders_tenant_id_email_message_id_fkey,
  add constraint contract_reminders_tenant_id_email_message_id_fkey FOREIGN KEY (tenant_id, email_message_id) REFERENCES public.email_messages(tenant_id, id) ON DELETE SET NULL (email_message_id);
alter table public.contract_reminders
  drop constraint contract_reminders_tenant_id_sms_message_id_fkey,
  add constraint contract_reminders_tenant_id_sms_message_id_fkey FOREIGN KEY (tenant_id, sms_message_id) REFERENCES public.sms_messages(tenant_id, id) ON DELETE SET NULL (sms_message_id);
alter table public.contract_templates
  drop constraint contract_templates_legal_entity_tenant_fk,
  add constraint contract_templates_legal_entity_tenant_fk FOREIGN KEY (tenant_id, legal_entity_id) REFERENCES public.tenant_legal_entities(tenant_id, id) ON DELETE SET NULL (legal_entity_id);
alter table public.customer_list_contact_candidates
  drop constraint customer_list_contact_candidates_tenant_id_segment_id_fkey,
  add constraint customer_list_contact_candidates_tenant_id_segment_id_fkey FOREIGN KEY (tenant_id, segment_id) REFERENCES public.segments(tenant_id, id) ON DELETE SET NULL (segment_id);
alter table public.customer_list_distribution_state
  drop constraint customer_list_distribution_state_tenant_id_last_user_id_fkey,
  add constraint customer_list_distribution_state_tenant_id_last_user_id_fkey FOREIGN KEY (tenant_id, last_user_id) REFERENCES public.tenant_memberships(tenant_id, user_id) ON DELETE SET NULL (last_user_id);
alter table public.customer_list_members
  drop constraint customer_list_members_assigned_user_fk,
  add constraint customer_list_members_assigned_user_fk FOREIGN KEY (tenant_id, assigned_user_id) REFERENCES public.tenant_memberships(tenant_id, user_id) ON DELETE SET NULL (assigned_user_id);
alter table public.customer_list_members
  drop constraint customer_list_members_claimed_by_fk,
  add constraint customer_list_members_claimed_by_fk FOREIGN KEY (tenant_id, claimed_by) REFERENCES public.tenant_memberships(tenant_id, user_id) ON DELETE SET NULL (claimed_by);
alter table public.customer_list_members
  drop constraint customer_list_members_last_call_fk,
  add constraint customer_list_members_last_call_fk FOREIGN KEY (tenant_id, last_call_id) REFERENCES public.calls(tenant_id, id) ON DELETE SET NULL (last_call_id);
alter table public.customer_list_members
  drop constraint customer_list_members_source_import_fk,
  add constraint customer_list_members_source_import_fk FOREIGN KEY (tenant_id, source_import_run_id) REFERENCES public.import_runs(tenant_id, id) ON DELETE SET NULL (source_import_run_id);
alter table public.customer_list_members
  drop constraint customer_list_members_source_profile_fk,
  add constraint customer_list_members_source_profile_fk FOREIGN KEY (tenant_id, source_import_profile_id) REFERENCES public.import_profiles(tenant_id, id) ON DELETE SET NULL (source_import_profile_id);
alter table public.customer_list_members
  drop constraint customer_list_members_source_segment_fk,
  add constraint customer_list_members_source_segment_fk FOREIGN KEY (tenant_id, source_segment_id) REFERENCES public.segments(tenant_id, id) ON DELETE SET NULL (source_segment_id);
alter table public.customer_lists
  drop constraint customer_lists_caller_id_phone_number_tenant_fk,
  add constraint customer_lists_caller_id_phone_number_tenant_fk FOREIGN KEY (tenant_id, caller_id_phone_number_id) REFERENCES public.phone_numbers(tenant_id, id) ON DELETE SET NULL (caller_id_phone_number_id);
alter table public.customer_lists
  drop constraint customer_lists_parent_tenant_fk,
  add constraint customer_lists_parent_tenant_fk FOREIGN KEY (tenant_id, parent_list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (parent_list_id);
alter table public.customers
  drop constraint customers_source_import_fk,
  add constraint customers_source_import_fk FOREIGN KEY (tenant_id, source_import_run_id) REFERENCES public.import_runs(tenant_id, id) ON DELETE SET NULL (source_import_run_id);
alter table public.data_subject_requests
  drop constraint data_subject_requests_customer_tenant_fk,
  add constraint data_subject_requests_customer_tenant_fk FOREIGN KEY (tenant_id, customer_id) REFERENCES public.customers(tenant_id, id) ON DELETE SET NULL (customer_id);
alter table public.departments
  drop constraint departments_tenant_id_office_id_fkey,
  add constraint departments_tenant_id_office_id_fkey FOREIGN KEY (tenant_id, office_id) REFERENCES public.offices(tenant_id, id) ON DELETE SET NULL (office_id);
alter table public.dialer_sessions
  drop constraint dialer_sessions_current_call_fk,
  add constraint dialer_sessions_current_call_fk FOREIGN KEY (tenant_id, current_call_id) REFERENCES public.calls(tenant_id, id) ON DELETE SET NULL (current_call_id);
alter table public.dialer_sessions
  drop constraint dialer_sessions_tenant_id_current_callback_activity_id_fkey,
  add constraint dialer_sessions_tenant_id_current_callback_activity_id_fkey FOREIGN KEY (tenant_id, current_callback_activity_id) REFERENCES public.activities(tenant_id, id) ON DELETE SET NULL (current_callback_activity_id);
alter table public.dialer_sessions
  drop constraint dialer_sessions_tenant_id_current_list_member_id_fkey,
  add constraint dialer_sessions_tenant_id_current_list_member_id_fkey FOREIGN KEY (tenant_id, current_list_member_id) REFERENCES public.customer_list_members(tenant_id, id) ON DELETE SET NULL (current_list_member_id);
alter table public.import_profiles
  drop constraint import_profiles_tenant_id_target_list_id_fkey,
  add constraint import_profiles_tenant_id_target_list_id_fkey FOREIGN KEY (tenant_id, target_list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (target_list_id);
alter table public.import_rows
  drop constraint import_rows_contact_fk,
  add constraint import_rows_contact_fk FOREIGN KEY (tenant_id, matched_contact_person_id) REFERENCES public.contact_people(tenant_id, id) ON DELETE SET NULL (matched_contact_person_id);
alter table public.import_runs
  drop constraint import_runs_profile_fk,
  add constraint import_runs_profile_fk FOREIGN KEY (tenant_id, import_profile_id) REFERENCES public.import_profiles(tenant_id, id) ON DELETE SET NULL (import_profile_id);
alter table public.import_runs
  drop constraint import_runs_profile_version_fk,
  add constraint import_runs_profile_version_fk FOREIGN KEY (tenant_id, import_profile_version_id) REFERENCES public.import_profile_versions(tenant_id, id) ON DELETE SET NULL (import_profile_version_id);
alter table public.import_runs
  drop constraint import_runs_target_list_fk,
  add constraint import_runs_target_list_fk FOREIGN KEY (tenant_id, target_list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (target_list_id);
alter table public.ingestion_errors
  drop constraint ingestion_errors_tenant_id_raw_payload_id_fkey,
  add constraint ingestion_errors_tenant_id_raw_payload_id_fkey FOREIGN KEY (tenant_id, raw_payload_id) REFERENCES public.raw_payloads(tenant_id, id) ON DELETE SET NULL (raw_payload_id);
alter table public.ingestion_jobs
  drop constraint ingestion_jobs_tenant_id_provider_account_id_fkey,
  add constraint ingestion_jobs_tenant_id_provider_account_id_fkey FOREIGN KEY (tenant_id, provider_account_id) REFERENCES public.provider_accounts(tenant_id, id) ON DELETE SET NULL (provider_account_id);
alter table public.notes
  drop constraint notes_call_tenant_fk,
  add constraint notes_call_tenant_fk FOREIGN KEY (tenant_id, call_id) REFERENCES public.calls(tenant_id, id) ON DELETE SET NULL (call_id);
alter table public.notes
  drop constraint notes_list_tenant_fk,
  add constraint notes_list_tenant_fk FOREIGN KEY (tenant_id, list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (list_id);
alter table public.parsehub_projects
  drop constraint parsehub_projects_tenant_id_import_profile_id_fkey,
  add constraint parsehub_projects_tenant_id_import_profile_id_fkey FOREIGN KEY (tenant_id, import_profile_id) REFERENCES public.import_profiles(tenant_id, id) ON DELETE SET NULL (import_profile_id);
alter table public.parsehub_projects
  drop constraint parsehub_projects_tenant_id_provider_account_id_fkey,
  add constraint parsehub_projects_tenant_id_provider_account_id_fkey FOREIGN KEY (tenant_id, provider_account_id) REFERENCES public.provider_accounts(tenant_id, id) ON DELETE SET NULL (provider_account_id);
alter table public.parsehub_runs
  drop constraint parsehub_runs_tenant_id_import_profile_id_fkey,
  add constraint parsehub_runs_tenant_id_import_profile_id_fkey FOREIGN KEY (tenant_id, import_profile_id) REFERENCES public.import_profiles(tenant_id, id) ON DELETE SET NULL (import_profile_id);
alter table public.parsehub_runs
  drop constraint parsehub_runs_tenant_id_import_run_id_fkey,
  add constraint parsehub_runs_tenant_id_import_run_id_fkey FOREIGN KEY (tenant_id, import_run_id) REFERENCES public.import_runs(tenant_id, id) ON DELETE SET NULL (import_run_id);
alter table public.parser_observations
  drop constraint parser_observations_tenant_id_raw_payload_id_fkey,
  add constraint parser_observations_tenant_id_raw_payload_id_fkey FOREIGN KEY (tenant_id, raw_payload_id) REFERENCES public.raw_payloads(tenant_id, id) ON DELETE SET NULL (raw_payload_id);
alter table public.sales_orders
  drop constraint sales_orders_tenant_id_source_call_id_fkey,
  add constraint sales_orders_tenant_id_source_call_id_fkey FOREIGN KEY (tenant_id, source_call_id) REFERENCES public.calls(tenant_id, id) ON DELETE SET NULL (source_call_id);
alter table public.sales_orders
  drop constraint sales_orders_tenant_id_source_list_id_fkey,
  add constraint sales_orders_tenant_id_source_list_id_fkey FOREIGN KEY (tenant_id, source_list_id) REFERENCES public.customer_lists(tenant_id, id) ON DELETE SET NULL (source_list_id);
alter table public.signing_events
  drop constraint signing_events_tenant_id_signing_recipient_id_fkey,
  add constraint signing_events_tenant_id_signing_recipient_id_fkey FOREIGN KEY (tenant_id, signing_recipient_id) REFERENCES public.signing_recipients(tenant_id, id) ON DELETE SET NULL (signing_recipient_id);
alter table public.teams
  drop constraint teams_caller_id_phone_number_tenant_fk,
  add constraint teams_caller_id_phone_number_tenant_fk FOREIGN KEY (tenant_id, caller_id_phone_number_id) REFERENCES public.phone_numbers(tenant_id, id) ON DELETE SET NULL (caller_id_phone_number_id);
alter table public.teams
  drop constraint teams_department_tenant_fk,
  add constraint teams_department_tenant_fk FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE SET NULL (department_id);
alter table public.teams
  drop constraint teams_office_tenant_fk,
  add constraint teams_office_tenant_fk FOREIGN KEY (tenant_id, office_id) REFERENCES public.offices(tenant_id, id) ON DELETE SET NULL (office_id);
alter table public.telephony_policies
  drop constraint telephony_policies_default_caller_id_phone_number_tenant_fk,
  add constraint telephony_policies_default_caller_id_phone_number_tenant_fk FOREIGN KEY (tenant_id, default_caller_id_phone_number_id) REFERENCES public.phone_numbers(tenant_id, id) ON DELETE SET NULL (default_caller_id_phone_number_id);
alter table public.tenant_entities
  drop constraint tenant_entities_tenant_id_customer_id_fkey,
  add constraint tenant_entities_tenant_id_customer_id_fkey FOREIGN KEY (tenant_id, customer_id) REFERENCES public.customers(tenant_id, id) ON DELETE SET NULL (customer_id);
alter table public.tenant_memberships
  drop constraint tenant_memberships_primary_team_fk,
  add constraint tenant_memberships_primary_team_fk FOREIGN KEY (tenant_id, primary_team_id) REFERENCES public.teams(tenant_id, id) ON DELETE SET NULL (primary_team_id) DEFERRABLE INITIALLY DEFERRED;
commit;