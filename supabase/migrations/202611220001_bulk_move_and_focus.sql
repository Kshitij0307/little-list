begin;

-- Validate the complete selection first. A failure in any parent group rolls
-- back every move because this function runs in one transaction.
create function public.move_tasks_across_lists(
  task_ids uuid[], from_status text, to_status text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  group_parent_id uuid;
  group_ids uuid[];
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if task_ids is null or cardinality(task_ids) not between 1 and 500
    or from_status is null or from_status not in ('todo', 'in_progress', 'done')
    or to_status is null or to_status not in ('todo', 'in_progress', 'done')
    or from_status = to_status
    or (select count(distinct id) from unnest(task_ids) id) <> cardinality(task_ids)
  then
    raise exception 'Invalid task selection' using errcode = '23514';
  end if;

  perform task.id from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
    order by task.id for update;

  if (select count(*) from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
      and task.deleted_at is null and task.status = from_status
  ) <> cardinality(task_ids) then
    raise exception 'Selected tasks changed' using errcode = '23514';
  end if;

  for group_parent_id, group_ids in
    select task.parent_id, array_agg(task.id order by task.id)
    from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
    group by task.parent_id
    order by task.parent_id nulls first
  loop
    perform 1 from public.move_tasks(
      group_ids, from_status, to_status, group_parent_id
    );
  end loop;

  select jsonb_agg(to_jsonb(task) order by task.id) into result
  from public.tasks task
  where task.id = any(task_ids) and task.user_id = auth.uid();
  return result;
end;
$$;

revoke all on function public.move_tasks_across_lists(uuid[], text, text)
  from public, anon;
grant execute on function public.move_tasks_across_lists(uuid[], text, text)
  to authenticated;

-- Validate and update the whole focus selection in one transaction.
create function public.focus_tasks(
  task_ids uuid[], focused boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if task_ids is null or cardinality(task_ids) not between 1 and 500
    or focused is null
    or (select count(distinct id) from unnest(task_ids) id) <> cardinality(task_ids)
  then
    raise exception 'Invalid task selection' using errcode = '23514';
  end if;

  perform task.id from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
    order by task.id for update;
  if (select count(*) from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
      and task.deleted_at is null
  ) <> cardinality(task_ids) then
    raise exception 'Selected tasks changed' using errcode = '23514';
  end if;

  update public.tasks task set focus_today = focused
  where task.id = any(task_ids) and task.user_id = auth.uid();
  select jsonb_agg(to_jsonb(task) order by task.id) into result
  from public.tasks task
  where task.id = any(task_ids) and task.user_id = auth.uid();
  return result;
end;
$$;

revoke all on function public.focus_tasks(uuid[], boolean) from public, anon;
grant execute on function public.focus_tasks(uuid[], boolean) to authenticated;

commit;
