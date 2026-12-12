-- Add mandatory Raw/Cooked classification for newly created food listings.
-- Existing records stay NULL (unclassified) and require an explicit provider choice.

alter table public.food_listings
  add column if not exists food_preparation_type text;

do $$ begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.food_listings'::regclass
      and conname = 'food_listings_preparation_type_check'
  ) then
    alter table public.food_listings
      add constraint food_listings_preparation_type_check
      check (food_preparation_type in ('raw', 'cooked'));
  end if;
end $$;

create or replace function public.require_food_preparation_type()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.food_preparation_type is null then
    if tg_op = 'INSERT' then
      raise exception using
        errcode = '23514',
        message = 'Food preparation type must be selected (raw or cooked).';
    elsif old.food_preparation_type is not null then
      raise exception using
        errcode = '23514',
        message = 'Food preparation type must be selected (raw or cooked).';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_food_listings_require_preparation_type on public.food_listings;
create trigger trg_food_listings_require_preparation_type
  before insert or update on public.food_listings
  for each row execute function public.require_food_preparation_type();

create index if not exists idx_food_listings_preparation_type_status
  on public.food_listings(food_preparation_type, status);

notify pgrst, 'reload schema';
