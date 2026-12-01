-- Finanças B&B: estrutura do banco (Supabase / PostgreSQL)
-- Rodar uma vez no SQL Editor do projeto.

create table if not exists contas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  escopo text not null check (escopo in ('pessoal','escritorio')),
  nome text not null,
  tipo text not null default 'corrente' check (tipo in ('corrente','poupanca','carteira','investimento','cartao')),
  saldo_inicial numeric(14,2) not null default 0,
  limite numeric(14,2),
  dia_fechamento int check (dia_fechamento between 1 and 31),
  dia_vencimento int check (dia_vencimento between 1 and 31),
  ativo boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists categorias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  escopo text not null check (escopo in ('pessoal','escritorio')),
  nome text not null,
  tipo text not null check (tipo in ('receita','despesa')),
  orcamento_mensal numeric(14,2),
  created_at timestamptz not null default now()
);

create table if not exists clientes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  documento text,
  telefone text,
  email text,
  obs text,
  created_at timestamptz not null default now()
);

create table if not exists processos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  cliente_id uuid references clientes on delete cascade,
  numero text,
  descricao text,
  created_at timestamptz not null default now()
);

create table if not exists favorecidos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  escopo text not null check (escopo in ('pessoal','escritorio')),
  nome text not null,
  documento text,
  telefone text,
  chave_pix text,
  obs text,
  created_at timestamptz not null default now()
);

create table if not exists lancamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  escopo text not null check (escopo in ('pessoal','escritorio')),
  tipo text not null check (tipo in ('receita','despesa','transferencia')),
  descricao text not null,
  valor numeric(14,2) not null check (valor >= 0),
  valor_original numeric(14,2),                     -- valor previsto, quando a baixa foi por valor diferente
  data date not null default current_date,          -- competência / data da compra
  vencimento date,                                  -- quando vence (a pagar / a receber)
  pago boolean not null default false,
  data_pagamento date,
  conta_id uuid references contas on delete set null,
  conta_destino_id uuid references contas on delete set null,  -- só transferências
  categoria_id uuid references categorias on delete set null,
  cliente_id uuid references clientes on delete set null,
  processo_id uuid references processos on delete set null,
  favorecido_id uuid references favorecidos on delete set null,
  natureza_honorario text check (natureza_honorario in ('contratual','exito','sucumbencia','consulta')),
  reembolsavel boolean not null default false,
  reembolsado boolean not null default false,
  grupo_id uuid,                                    -- parcelamentos / recorrências
  parcela int,
  total_parcelas int,
  obs text,
  created_at timestamptz not null default now()
);

create table if not exists metas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  escopo text not null check (escopo in ('pessoal','escritorio')),
  nome text not null,
  valor_alvo numeric(14,2) not null,
  valor_atual numeric(14,2) not null default 0,
  prazo date,
  created_at timestamptz not null default now()
);

create table if not exists socios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  percentual numeric(5,2) not null check (percentual between 0 and 100),
  created_at timestamptz not null default now()
);

create index if not exists lanc_user_escopo_data on lancamentos (user_id, escopo, data);
create index if not exists lanc_venc on lancamentos (user_id, vencimento) where pago = false;
create index if not exists lanc_grupo on lancamentos (grupo_id);
create index if not exists lanc_fav on lancamentos (favorecido_id);

-- Segurança: cada usuário só enxerga e altera os próprios registros
do $$
declare t text;
begin
  foreach t in array array['contas','categorias','clientes','processos','favorecidos','lancamentos','metas','socios'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists dono on %I', t);
    execute format('create policy dono on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;
