-- Migração 04: usuários do escritório com permissões (sem acesso ao financeiro)

create table if not exists escritorio (
  id int primary key default 1 check (id = 1),
  dono_id uuid not null references auth.users,
  nome text
);
insert into escritorio (dono_id, nome)
select id, 'Barbosa & Biondi Advogados' from auth.users where lower(email) = 'advmarcos.jus@gmail.com'
on conflict (id) do nothing;
alter table escritorio enable row level security;

create table if not exists membros (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  nome text not null,
  user_id uuid unique references auth.users on delete set null,
  ativo boolean not null default true,
  permissoes jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table membros enable row level security;

create or replace function public.dono_id() returns uuid
language sql stable security definer set search_path = public as $$
  select dono_id from escritorio limit 1
$$;

create or replace function public.eh_dono() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from escritorio where dono_id = auth.uid())
$$;

create or replace function public.pode(area text, acao text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from escritorio where dono_id = auth.uid()) then true
    else coalesce((select (permissoes -> area ->> acao)::boolean from membros where user_id = auth.uid() and ativo), false)
  end
$$;

-- vincula a conta recém-criada ao cadastro de membro feito pelo administrador (pelo e-mail)
create or replace function public.vincular_membro() returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membros;
begin
  update membros set user_id = auth.uid()
   where lower(email) = lower(auth.jwt() ->> 'email') and user_id is null;
  select * into m from membros where user_id = auth.uid();
  if m.id is null then return null; end if;
  return to_jsonb(m);
end $$;

create policy membros_dono on membros for all using (public.eh_dono()) with check (public.eh_dono());
create policy membros_proprio on membros for select using (user_id = auth.uid());
create policy escritorio_ler on escritorio for select using (public.eh_dono() or exists (select 1 from membros where user_id = auth.uid() and ativo));

-- tabelas da gestão de processos passam a ser do escritório (dono), com acesso por permissão
alter table clientes   alter column user_id set default public.dono_id();
alter table processos  alter column user_id set default public.dono_id();
alter table andamentos alter column user_id set default public.dono_id();
alter table eventos    alter column user_id set default public.dono_id();
alter table modelos    alter column user_id set default public.dono_id();
alter table contratos  alter column user_id set default public.dono_id();

alter policy dono on clientes   using (user_id = public.dono_id() and public.pode('clientes','ver'))   with check (user_id = public.dono_id() and public.pode('clientes','editar'));
alter policy dono on processos  using (user_id = public.dono_id() and public.pode('processos','ver'))  with check (user_id = public.dono_id() and public.pode('processos','editar'));
alter policy dono on andamentos using (user_id = public.dono_id() and public.pode('processos','ver'))  with check (user_id = public.dono_id() and public.pode('processos','editar'));
alter policy dono on eventos    using (user_id = public.dono_id() and public.pode('agenda','ver'))     with check (user_id = public.dono_id() and public.pode('agenda','editar'));
alter policy dono on modelos    using (user_id = public.dono_id() and (public.pode('documentos','gerar') or public.pode('modelos','gerenciar'))) with check (user_id = public.dono_id() and public.pode('modelos','gerenciar'));
alter policy dono on contratos  using (user_id = public.dono_id() and public.pode('contratos','ver'))  with check (user_id = public.dono_id() and public.pode('contratos','gerar'));

-- exclusão exige permissão própria
create policy excluir_cli  on clientes   as restrictive for delete using (public.pode('clientes','excluir'));
create policy excluir_proc on processos  as restrictive for delete using (public.pode('processos','excluir'));
create policy excluir_and  on andamentos as restrictive for delete using (public.pode('processos','excluir'));
create policy excluir_ev   on eventos    as restrictive for delete using (public.pode('agenda','excluir'));
create policy excluir_ctr  on contratos  as restrictive for delete using (public.eh_dono());

-- arquivos de modelo: pasta do escritório
alter policy "modelos_dono_sel" on storage.objects using (bucket_id = 'modelos' and (storage.foldername(name))[1] = public.dono_id()::text and (public.pode('documentos','gerar') or public.pode('modelos','gerenciar')));
alter policy "modelos_dono_ins" on storage.objects with check (bucket_id = 'modelos' and (storage.foldername(name))[1] = public.dono_id()::text and public.pode('modelos','gerenciar'));
alter policy "modelos_dono_upd" on storage.objects using (bucket_id = 'modelos' and (storage.foldername(name))[1] = public.dono_id()::text and public.pode('modelos','gerenciar'));
alter policy "modelos_dono_del" on storage.objects using (bucket_id = 'modelos' and (storage.foldername(name))[1] = public.dono_id()::text and public.pode('modelos','gerenciar'));

select (select count(*) from escritorio) as escritorio, public.dono_id() is not null as tem_dono;
