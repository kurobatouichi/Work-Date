create table if not exists public.dashboard_state (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.dashboard_backups (
  id bigserial primary key,
  label text not null default '自动备份',
  data jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.dashboard_change_log (
  id bigserial primary key,
  label text not null default '保存数据',
  view text,
  auto_merged boolean not null default false,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.dashboard_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'viewer' check (role in ('admin','editor','reviewer','viewer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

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

create unique index if not exists dashboard_members_email_idx on public.dashboard_members(lower(email));

create or replace function public.dashboard_has_role(required_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(
    select 1 from public.dashboard_members
    where user_id=auth.uid() and active=true and role=any(required_roles)
  );
$$;

create or replace function public.dashboard_current_access()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  member public.dashboard_members%rowtype;
  permissions jsonb;
begin
  select * into member from public.dashboard_members where user_id=auth.uid() and active=true;
  if member.user_id is null then return null; end if;
  permissions := case member.role
    when 'admin' then '["view","edit_dashboard","review_design","create_design","delete_design","manage_members"]'::jsonb
    when 'editor' then '["view","edit_dashboard","review_design","create_design"]'::jsonb
    when 'reviewer' then '["view","review_design"]'::jsonb
    else '["view"]'::jsonb
  end;
  return jsonb_build_object('role',member.role,'display_name',member.display_name,'email',member.email,'permissions',permissions);
end;
$$;

create or replace function public.claim_first_dashboard_admin()
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  account auth.users%rowtype;
begin
  if auth.uid() is null then raise exception '请先登录'; end if;
  perform pg_advisory_xact_lock(26072314);
  if exists(select 1 from public.dashboard_members where active=true) then return public.dashboard_current_access(); end if;
  select * into account from auth.users where id=auth.uid();
  insert into public.dashboard_members(user_id,email,display_name,role,active,updated_by)
  values(account.id,coalesce(account.email,account.id::text),coalesce(account.raw_user_meta_data->>'name',account.raw_user_meta_data->>'full_name'),'admin',true,account.id)
  on conflict(user_id) do update set role='admin',active=true,updated_at=now(),updated_by=account.id;
  return public.dashboard_current_access();
end;
$$;

create or replace function public.set_dashboard_member(target_email text,target_role text,target_name text default null,target_active boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  account auth.users%rowtype;
  existing_role text;
begin
  if not public.dashboard_has_role(array['admin']) then raise exception '只有管理员可以维护成员权限'; end if;
  if target_role not in ('admin','editor','reviewer','viewer') then raise exception '角色无效'; end if;
  select * into account from auth.users where lower(email)=lower(trim(target_email)) limit 1;
  if account.id is null then raise exception '该邮箱尚未注册云端账号'; end if;
  select role into existing_role from public.dashboard_members where user_id=account.id and active=true;
  if existing_role='admin' and (target_role<>'admin' or not target_active)
     and (select count(*) from public.dashboard_members where role='admin' and active=true)<=1 then
    raise exception '至少保留一名启用中的管理员';
  end if;
  insert into public.dashboard_members(user_id,email,display_name,role,active,updated_at,updated_by)
  values(account.id,account.email,nullif(trim(target_name),''),target_role,target_active,now(),auth.uid())
  on conflict(user_id) do update set email=excluded.email,display_name=excluded.display_name,role=excluded.role,active=excluded.active,updated_at=now(),updated_by=auth.uid();
  return jsonb_build_object('user_id',account.id,'email',account.email,'role',target_role,'active',target_active);
end;
$$;

create or replace function public.set_dashboard_state_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  new.updated_by = auth.uid();
  return new;
end;
$$;

drop trigger if exists dashboard_state_set_updated_at on public.dashboard_state;
create trigger dashboard_state_set_updated_at
before update on public.dashboard_state
for each row execute function public.set_dashboard_state_updated_at();

-- 让已登录成员通过 Supabase Realtime 订阅看板主状态；脚本可重复执行。
alter table public.dashboard_state replica identity full;
do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1
       from pg_publication_rel pr
       join pg_class c on c.oid=pr.prrelid
       join pg_namespace n on n.oid=c.relnamespace
       join pg_publication p on p.oid=pr.prpubid
       where p.pubname='supabase_realtime'
         and n.nspname='public'
         and c.relname='dashboard_state'
     ) then
    execute 'alter publication supabase_realtime add table public.dashboard_state';
  end if;
end;
$$;

alter table public.dashboard_state enable row level security;
alter table public.dashboard_backups enable row level security;
alter table public.dashboard_change_log enable row level security;
alter table public.dashboard_members enable row level security;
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

drop policy if exists "members read self or admin" on public.dashboard_members;
create policy "members read self or admin" on public.dashboard_members
for select to authenticated
using (user_id=auth.uid() or public.dashboard_has_role(array['admin']));

drop policy if exists "authenticated read dashboard state" on public.dashboard_state;
create policy "authenticated read dashboard state"
on public.dashboard_state
for select
to authenticated
using (public.dashboard_has_role(array['admin','editor','reviewer','viewer']));

drop policy if exists "authenticated insert dashboard state" on public.dashboard_state;
create policy "authenticated insert dashboard state"
on public.dashboard_state
for insert
to authenticated
with check (public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated update dashboard state" on public.dashboard_state;
create policy "authenticated update dashboard state"
on public.dashboard_state
for update
to authenticated
using (public.dashboard_has_role(array['admin','editor']))
with check (public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated read dashboard backups" on public.dashboard_backups;
create policy "authenticated read dashboard backups"
on public.dashboard_backups
for select
to authenticated
using (public.dashboard_has_role(array['admin','editor','reviewer','viewer']));

drop policy if exists "authenticated insert dashboard backups" on public.dashboard_backups;
create policy "authenticated insert dashboard backups"
on public.dashboard_backups
for insert
to authenticated
with check (public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated read dashboard change log" on public.dashboard_change_log;
create policy "authenticated read dashboard change log"
on public.dashboard_change_log
for select
to authenticated
using (public.dashboard_has_role(array['admin','editor','reviewer','viewer']));

drop policy if exists "authenticated insert dashboard change log" on public.dashboard_change_log;
create policy "authenticated insert dashboard change log"
on public.dashboard_change_log
for insert
to authenticated
with check (public.dashboard_has_role(array['admin','editor']));

revoke all on table public.dashboard_members from anon, authenticated;
grant select on table public.dashboard_members to authenticated;
revoke all on function public.dashboard_has_role(text[]) from public;
grant execute on function public.dashboard_has_role(text[]) to authenticated;
revoke all on function public.dashboard_current_access() from public;
grant execute on function public.dashboard_current_access() to authenticated;
revoke all on function public.claim_first_dashboard_admin() from public;
grant execute on function public.claim_first_dashboard_admin() to authenticated;
revoke all on function public.set_dashboard_member(text,text,text,boolean) from public;
grant execute on function public.set_dashboard_member(text,text,text,boolean) to authenticated;

-- 活动资料附件不再写入 dashboard_state 的共享 JSON，改存私有 Storage。
insert into storage.buckets (id, name, public, file_size_limit)
values ('event-sources', 'event-sources', false, 10485760)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

-- 设计需求：公开表单只调用受校验的 RPC；管理看板通过登录后的 RLS 读取和维护。
create extension if not exists pgcrypto;

create sequence if not exists public.design_request_no_seq;

create table if not exists public.design_requests (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique,
  source text not null default 'public_form',
  title text not null,
  request_type text,
  category text not null default '常规设计',
  project text,
  project_code text,
  priority text not null default 'P2',
  department text not null,
  requester_name text not null,
  requester_email text,
  status text not null default 'pending_review',
  stage text not null default '待审核',
  planned_start date,
  due_date date,
  requirement_doc text,
  scene text,
  reference_links text,
  output_format text,
  request_details jsonb not null default '{}'::jsonb,
  notes text,
  designer text,
  rework_rounds integer not null default 0,
  response_count integer,
  output_count integer,
  completed_at timestamptz,
  attachments jsonb not null default '[]'::jsonb,
  public_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Existing projects can apply this migration without recreating the table.
alter table public.design_requests alter column requester_email drop not null;
alter table public.design_requests add column if not exists request_details jsonb not null default '{}'::jsonb;
alter table public.design_requests add column if not exists request_type text;
alter table public.design_requests add column if not exists project_code text;
update public.design_requests set request_type=category where request_type is null and category in ('常规设计','名片设计','业务宣发');

create index if not exists design_requests_status_idx on public.design_requests(status, due_date);
create index if not exists design_requests_created_idx on public.design_requests(created_at desc);
create index if not exists design_requests_department_idx on public.design_requests(department);
create index if not exists design_requests_project_code_idx on public.design_requests(project_code);

create or replace function public.set_design_request_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists design_requests_set_updated_at on public.design_requests;
create trigger design_requests_set_updated_at
before update on public.design_requests
for each row execute function public.set_design_request_updated_at();

alter table public.design_requests enable row level security;
drop policy if exists "authenticated read design requests" on public.design_requests;
create policy "authenticated read design requests"
on public.design_requests for select to authenticated using (public.dashboard_has_role(array['admin','editor','reviewer','viewer']));
drop policy if exists "authenticated insert design requests" on public.design_requests;
create policy "authenticated insert design requests"
on public.design_requests for insert to authenticated with check (public.dashboard_has_role(array['admin','editor']));
drop policy if exists "authenticated update design requests" on public.design_requests;
create policy "authenticated update design requests"
on public.design_requests for update to authenticated using (public.dashboard_has_role(array['admin','editor','reviewer'])) with check (public.dashboard_has_role(array['admin','editor','reviewer']));
drop policy if exists "authenticated delete design requests" on public.design_requests;
create policy "authenticated delete design requests"
on public.design_requests for delete to authenticated using (public.dashboard_has_role(array['admin']));

create or replace function public.submit_design_request(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := gen_random_uuid();
  v_request_no text;
  v_title text := nullif(trim(coalesce(payload->>'title', '')), '');
  v_department text := nullif(trim(coalesce(payload->>'department', '')), '');
  v_name text := nullif(trim(coalesce(payload->>'requester_name', '')), '');
  v_category text := coalesce(nullif(trim(payload->>'category'), ''), '常规设计');
  v_details jsonb := coalesce(payload->'request_details', '{}'::jsonb);
begin
  if v_title is null or length(v_title) > 160 then raise exception '请填写有效的需求标题'; end if;
  if v_department is null or length(v_department) > 80 then raise exception '请填写需求部门'; end if;
  if v_name is null or length(v_name) > 80 then raise exception '请填写需求方'; end if;
  if coalesce(payload->>'due_date','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then raise exception '请填写期望交付日期'; end if;
  if v_category not in ('常规设计','名片设计','业务宣发') then raise exception '请选择有效的设计项目'; end if;
  if jsonb_typeof(v_details) <> 'object' then raise exception '项目详情格式无效'; end if;
  if v_category = '名片设计' and (
    nullif(trim(coalesce(v_details->>'card_chinese_name','')), '') is null or
    nullif(trim(coalesce(v_details->>'card_english_name','')), '') is null or
    nullif(trim(coalesce(v_details->>'card_role','')), '') is null or
    nullif(trim(coalesce(v_details->>'card_phone','')), '') is null or
    coalesce(v_details->>'needs_qr','') not in ('是','否') or
    coalesce(v_details->>'production_format','') not in ('手机社交（仅电子版）','实物印刷（纸质版+电子版）')
  ) then raise exception '请完整填写名片设计信息'; end if;
  if v_category = '业务宣发' and (
    nullif(trim(coalesce(v_details->>'campaign_headline','')), '') is null or
    nullif(trim(coalesce(v_details->>'campaign_subheadline','')), '') is null or
    nullif(trim(coalesce(v_details->>'business_highlights','')), '') is null or
    nullif(trim(coalesce(payload->>'scene','')), '') is null
  ) then raise exception '请完整填写业务宣发信息'; end if;
  if v_category = '常规设计' and (
    nullif(trim(coalesce(payload->>'requirement_doc','')), '') is null or
    nullif(trim(coalesce(payload->>'scene','')), '') is null
  ) then raise exception '请完整填写常规设计信息'; end if;
  v_request_no := 'DR-' || to_char(now(), 'YYYYMM') || '-' || lpad(nextval('public.design_request_no_seq')::text, 4, '0');
  insert into public.design_requests(
    id, request_no, source, title, request_type, category, project, priority, department,
    requester_name, requester_email, status, stage, due_date, requirement_doc,
    scene, reference_links, output_format, request_details, notes
  ) values (
    v_id, v_request_no, 'public_form', v_title,
    v_category, '未分类',
    nullif(trim(payload->>'project'), ''),
    'P2',
    v_department, v_name, null, 'pending_review', '待审核',
    case when payload->>'due_date' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then (payload->>'due_date')::date else null end,
    nullif(trim(payload->>'requirement_doc'), ''),
    nullif(trim(payload->>'scene'), ''),
    nullif(trim(payload->>'reference_links'), ''),
    nullif(trim(payload->>'output_format'), ''),
    v_details,
    nullif(trim(payload->>'notes'), '')
  );
  return jsonb_build_object('id', v_id, 'request_no', v_request_no, 'public_token', (select public_token from public.design_requests where id=v_id));
end;
$$;

create or replace function public.attach_design_request_files(payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_token text := nullif(payload->>'public_token', '');
  v_files jsonb := coalesce(payload->'attachments', '[]'::jsonb);
begin
  if v_id is null or v_token is null or jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 5 then raise exception '附件参数无效'; end if;
  if not exists(select 1 from public.design_requests where id=v_id and public_token=v_token) then raise exception '需求单不存在或凭证已失效'; end if;
  if exists(select 1 from jsonb_array_elements(v_files) item where coalesce(item->>'path','') not like 'public/' || v_id::text || '/%') then raise exception '附件路径无效'; end if;
  update public.design_requests set attachments=v_files, updated_at=now() where id=v_id and public_token=v_token;
  return jsonb_build_object('id', v_id, 'saved', true);
end;
$$;

revoke all on table public.design_requests from anon, public;
grant select, insert, update, delete on table public.design_requests to authenticated;
revoke all on function public.submit_design_request(jsonb) from public;
grant execute on function public.submit_design_request(jsonb) to anon, authenticated;
revoke all on function public.attach_design_request_files(jsonb) from public;
grant execute on function public.attach_design_request_files(jsonb) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('design-request-files', 'design-request-files', false, 5242880)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit;

drop policy if exists "public insert design request files" on storage.objects;
create policy "public insert design request files"
on storage.objects for insert to anon, authenticated
with check (bucket_id = 'design-request-files' and (storage.foldername(name))[1] = 'public');
drop policy if exists "authenticated read design request files" on storage.objects;
create policy "authenticated read design request files"
on storage.objects for select to authenticated using (bucket_id = 'design-request-files' and public.dashboard_has_role(array['admin','editor','reviewer','viewer']));
drop policy if exists "authenticated delete design request files" on storage.objects;
create policy "authenticated delete design request files"
on storage.objects for delete to authenticated using (bucket_id = 'design-request-files' and public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated read event sources" on storage.objects;
create policy "authenticated read event sources"
on storage.objects for select to authenticated
using (bucket_id = 'event-sources' and public.dashboard_has_role(array['admin','editor','reviewer','viewer']));

drop policy if exists "authenticated insert event sources" on storage.objects;
create policy "authenticated insert event sources"
on storage.objects for insert to authenticated
with check (bucket_id = 'event-sources' and public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated update event sources" on storage.objects;
create policy "authenticated update event sources"
on storage.objects for update to authenticated
using (bucket_id = 'event-sources' and public.dashboard_has_role(array['admin','editor']))
with check (bucket_id = 'event-sources' and public.dashboard_has_role(array['admin','editor']));

drop policy if exists "authenticated delete event sources" on storage.objects;
create policy "authenticated delete event sources"
on storage.objects for delete to authenticated
using (bucket_id = 'event-sources' and public.dashboard_has_role(array['admin','editor']));
