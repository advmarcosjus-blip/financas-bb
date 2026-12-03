-- Migração 38: emissões de NFS-e pelo sistema (o robô do GitHub emite; o servidor registra)
create table if not exists public.nfse_emissoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.dono_id() references auth.users on delete cascade,
  lancamento_id uuid references public.lancamentos on delete set null,
  cliente_id uuid references public.clientes on delete set null,
  ambiente text not null,                       -- 'restrita' (testes do governo) ou 'producao'
  serie int not null default 1,
  ndps int not null,
  valor numeric(12,2) not null,
  descricao text not null,
  competencia date not null,
  toma_doc text,
  toma_nome text,
  status text not null default 'solicitada',    -- solicitada, enviada, emitida, erro
  numero text,
  chave text,
  erro text,
  nfse_xml text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, ambiente, serie, ndps)
);
create index if not exists nfse_emissoes_lanc_idx on public.nfse_emissoes (lancamento_id);
alter table public.nfse_emissoes enable row level security;
-- só o dono do escritório vê; gravação só pelo servidor
drop policy if exists nfse_ver on public.nfse_emissoes;
create policy nfse_ver on public.nfse_emissoes for select using (user_id = public.dono_id() and auth.uid() = public.dono_id());
