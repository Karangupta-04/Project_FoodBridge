-- =============================================================================
-- FoodBridge Migration: Allow Dual-Role Provider/Riding Saviour Self-Delivery
-- Enables a single account with both capabilities to claim and deliver its own
-- surplus food batches when an NGO requests Riding Saviour delivery.
-- =============================================================================

-- 1. Drop self-delivery exclusion constraint on delivery_tasks
alter table public.delivery_tasks
  drop constraint if exists chk_delivery_volunteer_not_provider;

-- 2. Update delivery_tasks UPDATE policy to allow dual-role users to claim & update
drop policy if exists "Volunteers can claim unassigned tasks or update own tasks" on public.delivery_tasks;
create policy "Volunteers can claim unassigned tasks or update own tasks"
  on public.delivery_tasks for update
  to authenticated
  using (
    public.is_admin()
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
    or (
      volunteer_id is null
      and status = 'awaiting_volunteer'
      and public.has_capability('volunteer')
      and (
        public.is_verified_user()
        or (
          public.current_user_role() = 'volunteer'
          and public.current_user_verification_status() <> 'rejected'
        )
      )
    )
  )
  with check (
    public.is_admin()
    or provider_id = auth.uid()
    or ngo_id = auth.uid()
    or volunteer_id = auth.uid()
  );

-- 3. Update submit_rider_handover_proof so dual-role Riding Saviours can submit proof for any assigned task
create or replace function public.submit_rider_handover_proof(
  p_delivery_id uuid,
  p_photo_path text,
  p_delivery_notes text default null
)
returns public.delivery_tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  task_row public.delivery_tasks;
  updated_row public.delivery_tasks;
  clean_path text := trim(coalesce(p_photo_path, ''));
  clean_notes text := nullif(trim(coalesce(p_delivery_notes, '')), '');
  expected_prefix text;
  rider_name text;
  listing_title text;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into task_row
  from public.delivery_tasks
  where id = p_delivery_id
  for update;

  if task_row.id is null then
    raise exception 'Delivery task not found.' using errcode = 'P0002';
  end if;

  if task_row.volunteer_id is distinct from caller_id then
    raise exception 'Only the assigned Riding Saviour can submit handover proof.'
      using errcode = '42501';
  end if;

  if task_row.delivery_status <> 'Picked Up' and task_row.status::text <> 'picked_up' then
    raise exception 'Food must be in Picked Up status before submitting handover proof.'
      using errcode = '22023';
  end if;

  expected_prefix := p_delivery_id::text || '/rider/';
  if clean_path = '' or left(clean_path, length(expected_prefix)) <> expected_prefix then
    raise exception 'Invalid handover photograph path.' using errcode = '22023';
  end if;

  perform set_config('app.trusted_delivery_op', 'true', true);

  update public.delivery_tasks
  set
    status = 'delivered'::public.delivery_status,
    delivery_status = 'Delivered',
    image_comparison_status = 'Pending',
    rider_photo_path = clean_path,
    rider_verified_at = now(),
    delivered_at = coalesce(delivered_at, now()),
    delivery_notes = coalesce(clean_notes, delivery_notes)
  where id = p_delivery_id
  returning * into updated_row;

  update public.food_listings
  set status = 'completed'::public.listing_status
  where id = task_row.listing_id
    and status <> 'completed'::public.listing_status;

  update public.food_requests
  set status = 'completed'::public.request_status
  where id = task_row.request_id
    and status <> 'completed'::public.request_status;

  select full_name into rider_name from public.profiles where id = caller_id;
  select title into listing_title from public.food_listings where id = task_row.listing_id;

  insert into public.delivery_verification_events (
    delivery_id,
    actor_id,
    event_type,
    delivery_status_after,
    image_comparison_status_after,
    notes,
    metadata
  ) values (
    p_delivery_id,
    caller_id,
    'rider_photo_submitted',
    updated_row.delivery_status,
    updated_row.image_comparison_status,
    clean_notes,
    jsonb_build_object(
      'photo_path', clean_path,
      'batch_id', task_row.listing_id,
      'provider_id', task_row.provider_id,
      'ngo_id', task_row.ngo_id,
      'volunteer_id', caller_id
    )
  );

  insert into public.notifications (
    recipient_id,
    delivery_id,
    type,
    title,
    message
  ) values (
    task_row.ngo_id,
    p_delivery_id,
    'rider_handover_proof_submitted',
    'Delivery Handover Proof Submitted',
    format(
      '%s submitted handover photo proof for "%s" (%s). Please capture and submit your received-food photograph.',
      coalesce(rider_name, 'Riding Saviour'),
      coalesce(listing_title, 'Food Batch'),
      coalesce(updated_row.delivery_code, p_delivery_id::text)
    )
  );

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'delivery_handover_proof_submitted',
    'delivery_task',
    p_delivery_id,
    format(
      '%s submitted handover photo for %s. Delivery Status: Delivered | Image Comparison: Pending.',
      coalesce(rider_name, 'Riding Saviour'),
      coalesce(updated_row.delivery_code, p_delivery_id::text)
    )
  );

  return updated_row;
end;
$$;

-- 4. Update storage object access helper for dual-role rider uploads and NGO retry uploads
create or replace function public.can_access_delivery_verification_object(
  object_name text,
  operation text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  parts text[];
  delivery_uuid uuid;
  stage text;
  file_name text;
  task_row public.delivery_tasks;
begin
  if auth.uid() is null or object_name is null then
    return false;
  end if;

  parts := string_to_array(object_name, '/');
  if array_length(parts, 1) <> 3 then
    return false;
  end if;

  begin
    delivery_uuid := parts[1]::uuid;
  exception when others then
    return false;
  end;

  stage := parts[2];
  file_name := parts[3];

  select * into task_row
  from public.delivery_tasks
  where id = delivery_uuid;

  if task_row.id is null then
    return false;
  end if;

  if operation = 'select' then
    return public.is_admin()
      or auth.uid() = task_row.volunteer_id
      or auth.uid() = task_row.ngo_id;
  end if;

  if operation in ('insert', 'update') then
    if stage = 'rider' and file_name ~ '^handover\.(jpg|jpeg|png|webp)$' then
      return auth.uid() = task_row.volunteer_id
        and task_row.delivery_status in ('Picked Up', 'Delivered')
        and task_row.rider_photo_path is null;
    end if;

    if stage = 'ngo' and file_name ~ '^received\.(jpg|jpeg|png|webp)$' then
      return auth.uid() = task_row.ngo_id
        and task_row.delivery_status = 'Delivered'
        and task_row.rider_photo_path is not null
        and (
          task_row.ngo_photo_path is null
          or task_row.image_comparison_status in ('Not Matched', 'Comparison Failed')
        );
    end if;

    return false;
  end if;

  if operation = 'delete' then
    return public.is_admin();
  end if;

  return false;
end;
$$;

notify pgrst, 'reload schema';
