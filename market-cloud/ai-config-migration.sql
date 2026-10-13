-- 仅安装 AI 配置云端存储，不修改看板业务数据或其他表。
begin;
-- AI 配置按登录账号隔离保存，避免 API Key 混入所有看板成员可读的 dashboard_state。
-- 同一账号可在不同浏览器同步；其他账号和匿名访问均不可读取。
create table if not exists public.dashboard_ai_configs (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

create or replace function public.set_dashboard_ai_config_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.user_id = auth.uid();
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end;
$$;

drop trigger if exists dashboard_ai_config_set_updated_at on public.dashboard_ai_configs;
create trigger dashboard_ai_config_set_updated_at
before insert or update on public.dashboard_ai_configs
for each row execute function public.set_dashboard_ai_config_updated_at();

alter table public.dashboard_ai_configs enable row level security;

drop policy if exists "users read own ai config" on public.dashboard_ai_configs;
create policy "users read own ai config"
on public.dashboard_ai_configs for select to authenticated
using (user_id=auth.uid());

drop policy if exists "users insert own ai config" on public.dashboard_ai_configs;
create policy "users insert own ai config"
on public.dashboard_ai_configs for insert to authenticated
with check (user_id=auth.uid());

drop policy if exists "users update own ai config" on public.dashboard_ai_configs;
create policy "users update own ai config"
on public.dashboard_ai_configs for update to authenticated
using (user_id=auth.uid()) with check (user_id=auth.uid());

drop policy if exists "users delete own ai config" on public.dashboard_ai_configs;
create policy "users delete own ai config"
on public.dashboard_ai_configs for delete to authenticated
using (user_id=auth.uid());

revoke all on table public.dashboard_ai_configs from anon, authenticated;
grant select, insert, update, delete on table public.dashboard_ai_configs to authenticated;


notify pgrst, 'reload schema';
commit;
