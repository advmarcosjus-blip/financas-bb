-- Migração 11: publicações do DJEN (Comunica PJe)
create table if not exists publicacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.dono_id() references auth.users on delete cascade,
  djen_id bigint not null,
  data_disp date,
  tribunal text, orgao text, tipo_comunicacao text, tipo_documento text, classe text,
  numero text,
  processo_id uuid references processos on delete set null,
  texto text, link text, destinatarios jsonb, oab text,
  prazo_dias int, prazo_presumido boolean not null default false,
  data_fim date,
  evento_id uuid references eventos on delete set null,
  status text not null default 'nova',
  obs text,
  created_at timestamptz not null default now(),
  unique (user_id, djen_id)
);
alter table publicacoes enable row level security;
create policy dono on publicacoes for all using (user_id = public.dono_id() and public.pode('agenda','ver')) with check (user_id = public.dono_id() and public.pode('agenda','editar'));
create policy excluir_pub on publicacoes as restrictive for delete using (public.pode('agenda','excluir'));
select count(*) as publicacoes from publicacoes;
