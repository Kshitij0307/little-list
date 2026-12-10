alter table public.tasks
  add column show_in_tasks boolean not null default true,
  add column estimated_minutes integer check (estimated_minutes between 1 and 60000),
  add constraint planner_only_task_is_standalone
    check (show_in_tasks or (parent_id is null and not pinned and not focus_today));

create table public.planner_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  home_zone text not null check (char_length(home_zone) between 1 and 100)
);

create table public.planner_blocks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  task_id uuid,
  title text,
  kind text not null check (kind in ('one-off', 'session', 'commitment')),
  day date not null,
  start_time time(0),
  minutes integer not null check (minutes between 1 and 1440),
  fixed boolean not null default false,
  actual_minutes integer check (actual_minutes between 1 and 1440),
  recorded_at timestamptz,
  status text not null default 'open' check (status in ('open', 'done', 'skipped')),
  updated_at timestamptz not null default clock_timestamp(),
  constraint planner_actual_session check (
    (actual_minutes is null and recorded_at is null)
    or (kind = 'session' and status = 'done' and actual_minutes is not null and recorded_at is not null)
  ),
  constraint planner_task_same_owner foreign key (user_id, task_id)
    references public.tasks(user_id, id),
  constraint planner_block_reference check (
    (kind = 'commitment' and task_id is null and title is not null
      and char_length(btrim(title)) between 1 and 200 and start_time is not null)
    or (kind in ('one-off', 'session') and task_id is not null and title is null)
  ),
  constraint planner_block_ends_today check (
    start_time is null or extract(epoch from start_time) + minutes * 60 <= 86400
  )
);

create index planner_blocks_owner_day on public.planner_blocks(user_id, day, id);
create index planner_blocks_owner_task on public.planner_blocks(user_id, task_id);

alter table public.planner_settings enable row level security;
alter table public.planner_blocks enable row level security;

create policy planner_settings_owner on public.planner_settings
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy planner_blocks_owner on public.planner_blocks
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.planner_settings, public.planner_blocks from anon, authenticated;
grant select on public.planner_settings, public.planner_blocks to authenticated;

-- Planner-only tasks do not consume ranks in the visible task list.
create or replace function public.place_task_at_scope_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  first_value bigint;
begin
  if not new.show_in_tasks then
    new.rank := public.task_rank_encode(2176782336);
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    coalesce(new.user_id::text, 'unowned') || ':' || coalesce(new.parent_id::text, 'root') || ':' ||
    new.status || ':' || new.pinned::text, 0));
  if tg_op = 'UPDATE' and new.status is not distinct from old.status
    and new.parent_id is not distinct from old.parent_id
    and new.pinned is not distinct from old.pinned
    and old.show_in_tasks then
    return new;
  end if;
  select min(public.task_rank_decode(task.rank)) into first_value
  from public.tasks task
  where task.user_id is not distinct from new.user_id
    and task.parent_id is not distinct from new.parent_id
    and task.status = new.status and task.pinned = new.pinned
    and task.deleted_at is null and task.show_in_tasks and task.id <> new.id;
  new.rank := public.task_rank_encode(
    case
      when first_value is null then 2176782336
      when first_value > 2176782336 then first_value - 2176782336
      else first_value / 2
    end
  );
  return new;
end;
$$;

drop trigger tasks_place_at_scope_start on public.tasks;
create trigger tasks_place_at_scope_start before insert or update of status, parent_id, pinned, show_in_tasks
on public.tasks for each row execute function public.place_task_at_scope_start();

-- Recurring schedules and their occurrence history.
create table public.planner_routine_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  state jsonb not null check (
    jsonb_typeof(state) = 'object'
    and (jsonb_typeof(state->'routines') = 'array') is true
    and (jsonb_typeof(state->'exceptions') = 'array') is true
  )
);

alter table public.planner_routine_state enable row level security;
create policy planner_routine_state_read_own on public.planner_routine_state
  for select to authenticated using (user_id = auth.uid());
revoke all on public.planner_routine_state from anon, authenticated;
grant select on public.planner_routine_state to authenticated;

-- Revision checks serialize routine edits and occurrence changes across devices.
create function public.save_planner_routines(expected_revision bigint, next_state jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.planner_settings where user_id = owner_id) then
    raise exception 'Home time zone required' using errcode = '23514';
  end if;

  if expected_revision = 0 then
    insert into public.planner_routine_state(user_id, revision, state)
      values (owner_id, 1, next_state) on conflict (user_id) do nothing;
  else
    update public.planner_routine_state
       set revision = revision + 1, state = next_state
     where user_id = owner_id and revision = expected_revision;
  end if;
  return found;
end;
$$;
revoke all on function public.save_planner_routines(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_planner_routines(bigint, jsonb) to authenticated;

-- Keep the all-time total separate from the date-bounded agenda and the
-- recent bookings shown on a task. Sessions without a recorded duration use their planned time.
create function public.read_planner_effort(selected_task uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', task.id, 'title', task.title, 'status', task.status,
      'deleted_at', task.deleted_at, 'show_in_tasks', task.show_in_tasks,
      'estimated_minutes', task.estimated_minutes,
      'recorded_minutes', coalesce(total.minutes, 0)
    ) order by task.id
  ), '[]'::jsonb)
  from public.tasks task
  join public.planner_settings settings on settings.user_id = task.user_id
  left join lateral (
    select sum(coalesce(block.actual_minutes, block.minutes)) as minutes
    from public.planner_blocks block
    where block.user_id = task.user_id and block.task_id = task.id
      and block.kind = 'session' and block.status = 'done'
      and block.day <= (now() at time zone settings.home_zone)::date
  ) total on true
  where task.user_id = auth.uid() and task.deleted_at is null
    and (
      (selected_task is null and task.status <> 'done' and (
        task.estimated_minutes is not null or (not task.show_in_tasks and exists (
          select 1 from public.planner_blocks block
          where block.user_id = task.user_id and block.task_id = task.id and block.kind = 'session'
        ))
      ))
      or (task.id = selected_task and task.show_in_tasks)
    );
$$;

revoke all on function public.read_planner_effort(uuid) from public, anon, authenticated;
grant execute on function public.read_planner_effort(uuid) to authenticated;

-- All writes check the caller explicitly; direct table access is read-only.
-- Reject completion before a plan starts, including same-day future blocks.
create function public.write_planner(command jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  operation text := command->>'action';
  block_id uuid := (command->>'id')::uuid;
  selected_task uuid;
  block_kind text;
  target_day date;
  target_time time;
  duration integer;
  previous public.planner_blocks%rowtype;
  selected public.tasks%rowtype;
  selected_zone text;
  home_today date;
  estimate integer;
  actual integer;
begin
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('planner:' || owner_id::text, 0));
  if operation = 'zone' then
    if not exists (select 1 from pg_catalog.pg_timezone_names where name = command->>'zone') then
      raise exception 'Invalid home time zone' using errcode = '23514';
    end if;
    insert into public.planner_settings(user_id, home_zone)
    values (owner_id, command->>'zone')
    on conflict (user_id) do update set home_zone = excluded.home_zone;
    return;
  end if;

  select home_zone into selected_zone from public.planner_settings
    where user_id = owner_id;
  if selected_zone is null then
    raise exception 'Home time zone required' using errcode = '23514';
  end if;
  if operation in ('estimate', 'finish') then
    select * into selected from public.tasks where user_id = owner_id
      and id = (command->>'taskId')::uuid and deleted_at is null for update;
    if not found or (operation = 'finish' and selected.show_in_tasks) then
      raise exception 'Task unavailable' using errcode = '23514';
    end if;
    if operation = 'finish' then
      update public.tasks set status = 'done'
      where user_id = owner_id and id = selected.id and status <> 'done';
      return;
    end if;
    estimate := (command->>'minutes')::integer;
    if estimate is not distinct from selected.estimated_minutes then
      return;
    end if;
    if selected.status = 'done' or selected.estimated_minutes is distinct from
      (command->>'previous')::integer then
      raise exception 'Estimate changed' using errcode = '23514';
    end if;
    update public.tasks set estimated_minutes = estimate
      where user_id = owner_id and id = selected.id;
    if estimate is not null then
      update public.planner_blocks set kind = 'session',
        updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
      where user_id = owner_id and task_id = selected.id
        and kind = 'one-off' and status <> 'done';
    end if;
    return;
  end if;

  home_today := (clock_timestamp() at time zone selected_zone)::date;
  select * into previous from public.planner_blocks
    where user_id = owner_id and id = block_id for update;

  if operation in ('one-off', 'link', 'edit') then
    target_day := (command#>>'{booking,date}')::date;
    target_time := (command#>>'{booking,time}')::time;
    duration := (command#>>'{booking,minutes}')::integer;
  end if;

  if operation = 'log-session' then
    target_day := (command->>'date')::date;
    duration := (command->>'minutes')::integer;
    if target_day > home_today or target_day is null then
      raise exception 'Choose today or an earlier date' using errcode = '23514';
    end if;
  end if;

  if operation in ('one-off', 'link', 'log-session') then
    block_kind := case
      when operation = 'link' then
        case when command->>'bookingKind' = 'one-off' then 'one-off' else 'session' end
      when operation = 'log-session' or
        (operation = 'one-off' and command#>>'{task,estimated_minutes}' is not null)
        then 'session'
      else operation
    end;
    selected_task := case operation
      when 'one-off' then (command#>>'{task,id}')::uuid
      when 'link' then (command->>'taskId')::uuid
      when 'log-session' then (command->>'taskId')::uuid
      else null end;
    if previous.id is not null then
      if operation = 'one-off' then
        perform 1 from public.tasks where user_id = owner_id and id = selected_task
          and deleted_at is null and title = command#>>'{task,title}'
          and estimated_minutes is not distinct from (command#>>'{task,estimated_minutes}')::integer;
        if not found then
          raise exception 'Booking changed' using errcode = '23514';
        end if;
      end if;
      if previous.task_id is not distinct from selected_task and previous.title is null
        and previous.kind = block_kind and previous.day = target_day
        and previous.start_time is not distinct from target_time and previous.minutes = duration
        and previous.fixed = (case when operation = 'log-session' then false
          else coalesce((command->>'fixed')::boolean, false) end)
        and (operation <> 'log-session' or
          (previous.status = 'done' and previous.actual_minutes = duration)) then
        return;
      end if;
      raise exception 'Booking changed' using errcode = '23514';
    end if;
    if operation = 'one-off' then
      insert into public.tasks(id, user_id, title, show_in_tasks, estimated_minutes)
        values (selected_task, owner_id, command#>>'{task,title}',
          false,
          (command#>>'{task,estimated_minutes}')::integer);
    elsif operation in ('link', 'log-session') then
      perform 1 from public.tasks where user_id = owner_id and id = selected_task
        and deleted_at is null and status <> 'done'
        and (show_in_tasks or estimated_minutes is not null or exists (
          select 1 from public.planner_blocks block
          where block.user_id = owner_id and block.task_id = selected_task and block.kind = 'session'
        )) for update;
      if not found then
        raise exception 'Task unavailable' using errcode = '23514';
      end if;
    end if;
    insert into public.planner_blocks(
      id, user_id, task_id, title, kind, day, start_time, minutes, fixed,
      status, actual_minutes, recorded_at
    ) values (
      block_id, owner_id, selected_task, null, block_kind, target_day, target_time, duration,
      case when operation = 'log-session' then false
        else coalesce((command->>'fixed')::boolean, false) end,
      case when operation = 'log-session' then 'done' else 'open' end,
      case when operation = 'log-session' then duration end,
      case when operation = 'log-session' then clock_timestamp() end
    );
    return;
  end if;

  if previous.id is null or previous.updated_at is distinct from (command->>'version')::timestamptz then
    raise exception 'Booking changed' using errcode = '23514';
  end if;
  if operation = 'edit' then
    if previous.kind = 'session' and previous.status = 'done' then
      raise exception 'Edit the recorded time for a completed session' using errcode = '23514';
    end if;
    update public.planner_blocks set day = target_day, start_time = target_time, minutes = duration,
      fixed = coalesce((command->>'fixed')::boolean, previous.fixed),
      updated_at = greatest(clock_timestamp(), previous.updated_at + interval '1 microsecond')
    where id = previous.id and user_id = owner_id;
  elsif operation = 'status' then
    if command->>'status' = 'done' and (previous.day > home_today or
      (previous.day = home_today and previous.start_time is not null
       and previous.start_time > (clock_timestamp() at time zone selected_zone)::time)) then
      raise exception 'You can mark this plan done once it starts' using errcode = '23514';
    end if;
    actual := (command->>'actualMinutes')::integer;
    if actual is not null and (previous.kind <> 'session' or command->>'status' <> 'done') then
      raise exception 'Only completed sessions can record actual time' using errcode = '23514';
    end if;
    if previous.kind = 'session' and command->>'status' = 'done' then
      if previous.status <> 'done' then
        perform 1 from public.tasks where id = previous.task_id and user_id = owner_id
          and deleted_at is null and status <> 'done' for update;
        if not found then
          raise exception 'Task unavailable' using errcode = '23514';
        end if;
      end if;
      actual := coalesce(actual, previous.actual_minutes, previous.minutes);
    end if;
    if previous.kind = 'one-off' and command->>'status' = 'done' then
      perform 1 from public.tasks where id = previous.task_id and user_id = owner_id and deleted_at is null for update;
      if not found then
        raise exception 'Task unavailable' using errcode = '23514';
      end if;
      update public.tasks set status = 'done' where id = previous.task_id and user_id = owner_id and status <> 'done';
    elsif previous.kind = 'one-off' and previous.status = 'done'
      and command->>'status' = 'open' then
      update public.tasks set status = 'todo'
        where id = previous.task_id and user_id = owner_id and status = 'done';
    end if;
    update public.planner_blocks set status = command->>'status',
      actual_minutes = actual,
      recorded_at = case when actual is not null then coalesce(previous.recorded_at, clock_timestamp()) end,
      updated_at = greatest(clock_timestamp(), previous.updated_at + interval '1 microsecond')
    where id = previous.id and user_id = owner_id;
  elsif operation = 'remove' then
    delete from public.planner_blocks where id = previous.id and user_id = owner_id;
    if previous.task_id is not null then
      update public.tasks set deleted_at = clock_timestamp()
      where id = previous.task_id and user_id = owner_id
        and show_in_tasks = false and deleted_at is null
        and not exists (
          select 1 from public.planner_blocks
          where user_id = owner_id and task_id = previous.task_id
        );
    end if;
  elsif operation = 'delete-task' then
    if previous.task_id is null then
      raise exception 'Planner task unavailable' using errcode = '23514';
    end if;
    select * into selected from public.tasks
      where id = previous.task_id and user_id = owner_id for update;
    if not found or selected.show_in_tasks or selected.deleted_at is not null then
      raise exception 'Planner task unavailable' using errcode = '23514';
    end if;
    delete from public.planner_blocks
      where user_id = owner_id and task_id = selected.id;
    update public.tasks set deleted_at = clock_timestamp()
      where id = selected.id and user_id = owner_id;
  else
    raise exception 'Invalid Planner action' using errcode = '23514';
  end if;
end;
$$;

revoke all on function public.write_planner(jsonb) from public, anon, authenticated;
grant execute on function public.write_planner(jsonb) to authenticated;
