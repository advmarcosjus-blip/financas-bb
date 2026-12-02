alter table public.lancamentos add column if not exists recorrente boolean not null default false;
create index if not exists lancamentos_recorrente_idx on public.lancamentos (grupo_id) where recorrente;
