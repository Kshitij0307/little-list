begin;

-- The selected tasks may have different statuses and parents. Only selected
-- tasks without a selected ancestor are updated directly; the existing
-- deletion trigger cascades through their active descendants exactly once.
create function public.delete_tasks_anywhere(
  task_ids uuid[], deletion_time timestamptz, restoring boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  affected_ids uuid[];
  root_ids uuid[];
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if task_ids is null or cardinality(task_ids) not between 1 and 500
    or deletion_time is null or restoring is null
    or (select count(distinct id) from unnest(task_ids) id) <> cardinality(task_ids)
  then
    raise exception 'Invalid task selection' using errcode = '23514';
  end if;

  perform pg_advisory_xact_lock(20261015, 1);
  perform task.id from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
    order by task.id for update;
  if (select count(*) from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
      and case when restoring then task.deleted_at = deletion_time
        else task.deleted_at is null end
  ) <> cardinality(task_ids) then
    raise exception 'Selected tasks changed' using errcode = '23514';
  end if;

  with recursive tree as (
    select task.id from public.tasks task
    where task.id = any(task_ids) and task.user_id = auth.uid()
    union
    select child.id from public.tasks child join tree on child.parent_id = tree.id
    where child.user_id = auth.uid()
      and case when restoring then child.deleted_at = deletion_time
        else child.deleted_at is null end
  ) select array_agg(id) into affected_ids from tree;
  perform task.id from public.tasks task where task.id = any(affected_ids)
    and task.user_id = auth.uid() order by task.id for update;

  with recursive selected_ancestors as (
    select task.id as selected_id, task.parent_id as ancestor_id
    from public.tasks task where task.id = any(task_ids) and task.user_id = auth.uid()
    union all
    select ancestors.selected_id, parent.parent_id
    from selected_ancestors ancestors
    join public.tasks parent on parent.id = ancestors.ancestor_id
    where parent.user_id = auth.uid()
  )
  select array_agg(task.id order by task.id) into root_ids
  from public.tasks task
  where task.id = any(task_ids) and task.user_id = auth.uid()
    and not exists (
      select 1 from selected_ancestors ancestors
      where ancestors.selected_id = task.id
        and ancestors.ancestor_id = any(task_ids)
    );

  update public.tasks task
  set deleted_at = case when restoring then null else deletion_time end
  where task.id = any(root_ids) and task.user_id = auth.uid();

  select jsonb_agg(to_jsonb(task) order by task.id) into result
  from public.tasks task
  where task.id = any(affected_ids) and task.user_id = auth.uid();
  return result;
end;
$$;

revoke all on function public.delete_tasks_anywhere(uuid[], timestamptz, boolean)
  from public, anon;
grant execute on function public.delete_tasks_anywhere(uuid[], timestamptz, boolean)
  to authenticated;

commit;
