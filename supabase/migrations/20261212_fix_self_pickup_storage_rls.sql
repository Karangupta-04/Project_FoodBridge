-- =============================================================================
-- FoodBridge: Fix NGO Self-Pickup Camera Verification Storage RLS
-- Ensures authenticated NGO users can upload/replace their own self-pickup
-- verification photos in private bucket `delivery-verification` while
-- validating auth.uid() against profiles.role = 'ngo' and request ownership.
-- =============================================================================

-- 1. Ensure private bucket exists and remains private (public = false)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'delivery-verification',
  'delivery-verification',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 2. Update storage RLS helper with explicit NGO profile/role check and retry-safe states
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
  parts text[] := string_to_array(coalesce(object_name, ''), '/');
  target_delivery_id uuid;
  target_request_id uuid;
  stage text;
  file_name text;
  task_row public.delivery_tasks;
  req_row public.food_requests;
  listing_provider_id uuid;
  is_ngo_profile boolean;
begin
  if auth.uid() is null then
    return false;
  end if;

  -- Path A: NGO Self-Pickup -> self-pickup/<request_id>/ngo/collection.(jpg|jpeg|png|webp)
  if array_length(parts, 1) >= 4 and parts[1] = 'self-pickup' then
    begin
      target_request_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    stage := parts[3];
    file_name := parts[4];

    select * into req_row
    from public.food_requests
    where id = target_request_id;

    if req_row.id is null or req_row.delivery_preference <> 'self_pickup' then
      return false;
    end if;

    select provider_id into listing_provider_id
    from public.food_listings
    where id = req_row.listing_id;

    select exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.role = 'ngo'
    ) into is_ngo_profile;

    if operation = 'select' then
      return public.is_admin()
        or (is_ngo_profile and auth.uid() = req_row.ngo_id)
        or auth.uid() = listing_provider_id;
    end if;

    if operation in ('insert', 'update') then
      return stage = 'ngo'
        and file_name ~ '^collection\.(jpg|jpeg|png|webp)$'
        and is_ngo_profile
        and auth.uid() = req_row.ngo_id
        and req_row.status = 'approved'
        and coalesce(req_row.pickup_status, 'pending_pickup') = 'pending_pickup'
        and coalesce(req_row.image_verification_status, 'pending') in (
          'pending',
          'processing',
          'failed',
          'review_required',
          'rejected'
        );
    end if;

    if operation = 'delete' then
      return public.is_admin();
    end if;

    return false;
  end if;

  -- Path B: Two-stage Riding Saviour delivery -> <delivery_id>/(rider|ngo)/(handover|received).<ext>
  if array_length(parts, 1) < 3 then
    return false;
  end if;

  begin
    target_delivery_id := parts[1]::uuid;
  exception when others then
    return false;
  end;

  stage := parts[2];
  file_name := parts[3];

  select * into task_row
  from public.delivery_tasks
  where id = target_delivery_id;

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

grant execute on function public.can_access_delivery_verification_object(text, text) to authenticated;

-- 3. Re-affirm scoped storage.objects policies on delivery-verification
drop policy if exists "Authorized parties can view delivery verification images" on storage.objects;
create policy "Authorized parties can view delivery verification images"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'select')
  );

drop policy if exists "Assigned rider or NGO can upload delivery verification images" on storage.objects;
create policy "Assigned rider or NGO can upload delivery verification images"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'insert')
  );

drop policy if exists "Assigned rider or NGO can replace pending delivery verification images" on storage.objects;
create policy "Assigned rider or NGO can replace pending delivery verification images"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'update')
  )
  with check (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'update')
  );

drop policy if exists "Admins can delete delivery verification images" on storage.objects;
create policy "Admins can delete delivery verification images"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'delivery-verification'
    and public.can_access_delivery_verification_object(name, 'delete')
  );

-- 4. Also validate NGO profile/role inside submit_self_pickup_verification_proof RPC
create or replace function public.submit_self_pickup_verification_proof(
  p_request_id uuid,
  p_photo_path text
)
returns public.food_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  req_row public.food_requests;
  updated_row public.food_requests;
  clean_path text := trim(coalesce(p_photo_path, ''));
  expected_prefix text;
  ngo_org text;
  is_ngo_profile boolean;
begin
  if caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.profiles p
    where p.id = caller_id
      and p.role = 'ngo'
  ) into is_ngo_profile;

  if not is_ngo_profile then
    raise exception 'Only authenticated NGO accounts can submit Self-Pickup verification.'
      using errcode = '42501';
  end if;

  select * into req_row
  from public.food_requests
  where id = p_request_id
  for update;

  if req_row.id is null then
    raise exception 'Food request not found.' using errcode = 'P0002';
  end if;

  if req_row.ngo_id is distinct from caller_id then
    raise exception 'Only the assigned NGO can submit Self-Pickup verification evidence.'
      using errcode = '42501';
  end if;

  if req_row.delivery_preference <> 'self_pickup' then
    raise exception 'This verification flow is only for NGO Self-Pickup requests.'
      using errcode = '22023';
  end if;

  if req_row.status <> 'approved' or coalesce(req_row.pickup_status, 'pending_pickup') <> 'pending_pickup' then
    raise exception 'Self-Pickup must be approved and pending pickup before verification.'
      using errcode = '22023';
  end if;

  if req_row.image_verification_status in ('verified', 'manually_approved')
     or req_row.pickup_status = 'completed' then
    raise exception 'Self-Pickup has already been verified and completed.'
      using errcode = '22023';
  end if;

  expected_prefix := 'self-pickup/' || p_request_id::text || '/ngo/';
  if clean_path = '' or left(clean_path, length(expected_prefix)) <> expected_prefix then
    raise exception 'Invalid Self-Pickup verification photograph path.' using errcode = '22023';
  end if;

  perform set_config('app.trusted_request_op', 'true', true);

  update public.food_requests
  set
    ngo_pickup_image_url = clean_path,
    image_verification_status = 'processing',
    pickup_status = 'pending_pickup'
  where id = p_request_id
  returning * into updated_row;

  select organization_name into ngo_org from public.profiles where id = caller_id;

  insert into public.activity_logs (
    actor_id,
    action,
    entity_type,
    entity_id,
    summary
  ) values (
    caller_id,
    'self_pickup_photo_submitted',
    'food_request',
    p_request_id,
    format(
      '%s submitted live camera photo for Self-Pickup request %s. Verification: processing.',
      coalesce(ngo_org, 'NGO'),
      p_request_id::text
    )
  );

  return updated_row;
end;
$$;

grant execute on function public.submit_self_pickup_verification_proof(uuid, text) to authenticated;

notify pgrst, 'reload schema';
