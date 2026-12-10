alter table public.planner_blocks
  add column if not exists source_task_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'planner_source_task_same_owner'
      and conrelid = 'public.planner_blocks'::regclass
  ) then
    alter table public.planner_blocks
      add constraint planner_source_task_same_owner foreign key (user_id, source_task_id)
        references public.tasks(user_id, id);
  end if;
end;
$$;

create index if not exists planner_blocks_owner_source_task
  on public.planner_blocks(user_id, source_task_id)
  where source_task_id is not null;

create or replace function public.write_planner_task_schedule(command jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  operation text := command->>'action';
  block_id uuid := (command->>'id')::uuid;
  source_id uuid := (command->>'sourceTaskId')::uuid;
  updated_count integer;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if operation is null or operation not in ('link', 'one-off') or source_id is null then
    raise exception 'Invalid Little List scheduling request' using errcode = '23514';
  end if;
  if operation = 'link' and (command->>'taskId')::uuid is distinct from source_id then
    raise exception 'Selected task does not match the Little List task' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('planner:' || owner_id::text, 0));
  perform 1 from public.tasks
    where user_id = owner_id and id = source_id and show_in_tasks
      and deleted_at is null and status <> 'done'
    for update;
  if not found then
    raise exception 'Task unavailable' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.planner_blocks
    where user_id = owner_id and id <> block_id
      and (source_task_id = source_id or task_id = source_id)
  ) then
    raise exception 'Task is already scheduled in Planner' using errcode = '23505';
  end if;
  if exists (
    select 1 from public.planner_blocks
    where user_id = owner_id and id = block_id
      and source_task_id is not null and source_task_id <> source_id
  ) then
    raise exception 'Booking changed' using errcode = '23514';
  end if;

  perform public.write_planner(command - 'sourceTaskId');
  update public.planner_blocks
    set source_task_id = source_id
    where user_id = owner_id and id = block_id;
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception 'Unable to save task schedule' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.write_planner_task_schedule(jsonb) from public, anon, authenticated;
grant execute on function public.write_planner_task_schedule(jsonb) to authenticated;

create or replace function public.create_planner_progress_item(
  task_id uuid,
  item_title text,
  total_minutes integer
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if task_id is null or item_title is null
    or char_length(btrim(item_title)) not between 1 and 200
    or total_minutes is null or total_minutes not between 1 and 60000 then
    raise exception 'Invalid progress item' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.planner_settings where user_id = owner_id
  ) then
    raise exception 'Planner settings unavailable' using errcode = '23514';
  end if;

  insert into public.tasks(id, user_id, title, show_in_tasks, estimated_minutes)
    values (task_id, owner_id, btrim(item_title), false, total_minutes)
    on conflict (id) do nothing;
  if not exists (
    select 1 from public.tasks
    where id = task_id and user_id = owner_id and title = btrim(item_title)
      and show_in_tasks = false and status = 'todo'
      and estimated_minutes = total_minutes and deleted_at is null
  ) then
    raise exception 'Progress item changed' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.create_planner_progress_item(uuid, text, integer)
  from public, anon, authenticated;
grant execute on function public.create_planner_progress_item(uuid, text, integer)
  to authenticated;
