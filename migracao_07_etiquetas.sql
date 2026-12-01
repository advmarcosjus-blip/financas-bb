-- Migração 07: cadastro de etiquetas de processo
create table if not exists etiquetas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.dono_id() references auth.users on delete cascade,
  nome text not null,
  cor text not null default '#1f5f8b',
  created_at timestamptz not null default now(),
  unique (user_id, nome)
);
alter table etiquetas enable row level security;
create policy dono on etiquetas for all
  using (user_id = public.dono_id() and public.pode('processos','ver'))
  with check (user_id = public.dono_id() and public.pode('processos','editar'));
create policy excluir_etq on etiquetas as restrictive for delete using (public.pode('processos','excluir'));

-- traz para o cadastro as etiquetas já usadas nos processos
insert into etiquetas (user_id, nome)
select distinct p.user_id, e from processos p, unnest(p.etiquetas) e
on conflict (user_id, nome) do nothing;

select count(*) as etiquetas from etiquetas;
