create table public.planner_roadmaps (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  revision uuid not null,
  roadmap jsonb not null,
  created_at timestamptz not null default now(),
  constraint planner_roadmap_shape check (
    jsonb_typeof(roadmap) = 'object'
    and roadmap ?& array['id', 'revision', 'title', 'goal', 'steps']
    and roadmap->>'id' = id::text
    and roadmap->>'revision' = revision::text
    and case when jsonb_typeof(roadmap->'steps') = 'array'
      then jsonb_array_length(roadmap->'steps') between 1 and 100
      else false
    end
  )
);
create index planner_roadmaps_owner_order on public.planner_roadmaps (user_id, created_at, id);
alter table public.planner_roadmaps enable row level security;
revoke all on public.planner_roadmaps from public, anon, authenticated;
grant select on public.planner_roadmaps to authenticated;
grant insert (id, user_id, revision, roadmap), update (revision, roadmap) on public.planner_roadmaps to authenticated;
create policy "Read own roadmaps" on public.planner_roadmaps for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own roadmaps" on public.planner_roadmaps for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Update own roadmaps" on public.planner_roadmaps for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
