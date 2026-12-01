-- Migração 03: gestão de processos (clientes completos, processos, andamentos, agenda, modelos, contratos)

-- Clientes: cadastro completo (usado no financeiro, nos processos e nos documentos)
alter table clientes add column if not exists tipo text not null default 'PF' check (tipo in ('PF','PJ'));
alter table clientes add column if not exists nacionalidade text;
alter table clientes add column if not exists estado_civil text;
alter table clientes add column if not exists profissao text;
alter table clientes add column if not exists rg text;
alter table clientes add column if not exists orgao_rg text;
alter table clientes add column if not exists endereco text;
alter table clientes add column if not exists cidade text;
alter table clientes add column if not exists genero text check (genero in ('F','M'));
alter table clientes add column if not exists nascimento date;
alter table clientes add column if not exists ativo boolean not null default true;

-- Processos: dados completos
alter table processos add column if not exists acao text;
alter table processos add column if not exists sistema text;
alter table processos add column if not exists tribunal text;
alter table processos add column if not exists comarca text;
alter table processos add column if not exists vara text;
alter table processos add column if not exists parte_contraria text;
alter table processos add column if not exists polo text;
alter table processos add column if not exists status text not null default 'andamento';
alter table processos add column if not exists distribuicao date;
alter table processos add column if not exists valor_causa numeric(14,2);
alter table processos add column if not exists etiquetas text[] not null default '{}';
alter table processos add column if not exists segredo boolean not null default false;
alter table processos add column if not exists obs text;
alter table processos add column if not exists updated_at timestamptz not null default now();

-- Andamentos (movimentações e anotações do processo)
create table if not exists andamentos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  processo_id uuid not null references processos on delete cascade,
  data date not null default current_date,
  tipo text not null default 'anotacao',
  descricao text not null,
  origem text not null default 'manual',
  created_at timestamptz not null default now()
);

-- Agenda: prazos, audiências, impulsos, reuniões
create table if not exists eventos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  processo_id uuid references processos on delete set null,
  cliente_id uuid references clientes on delete set null,
  tipo text not null default 'prazo',
  titulo text not null,
  data date not null,
  hora time,
  local text,
  descricao text,
  concluido boolean not null default false,
  concluido_em timestamptz,
  created_at timestamptz not null default now()
);

-- Modelos de documento (.docx guardados no Storage)
create table if not exists modelos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nome text not null,
  categoria text not null default 'cliente' check (categoria in ('cliente','contrato')),
  arquivo text not null,
  ordem int not null default 100,
  created_at timestamptz not null default now()
);

-- Contratos gerados (guarda os dados usados)
create table if not exists contratos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  cliente_id uuid references clientes on delete set null,
  processo_id uuid references processos on delete set null,
  numero text,
  modelo text,
  dados jsonb not null default '{}',
  total numeric(14,2),
  created_at timestamptz not null default now()
);

create index if not exists and_proc on andamentos (processo_id, data desc);
create index if not exists ev_data on eventos (user_id, data) where concluido = false;
create index if not exists proc_cli on processos (cliente_id);

do $$
declare t text;
begin
  foreach t in array array['andamentos','eventos','modelos','contratos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists dono on %I', t);
    execute format('create policy dono on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
  end loop;
end $$;

-- Storage: bucket privado para os modelos; cada usuário só acessa a própria pasta
insert into storage.buckets (id, name, public) values ('modelos','modelos', false) on conflict (id) do nothing;
drop policy if exists "modelos_dono_sel" on storage.objects;
drop policy if exists "modelos_dono_ins" on storage.objects;
drop policy if exists "modelos_dono_upd" on storage.objects;
drop policy if exists "modelos_dono_del" on storage.objects;
create policy "modelos_dono_sel" on storage.objects for select using (bucket_id = 'modelos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "modelos_dono_ins" on storage.objects for insert with check (bucket_id = 'modelos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "modelos_dono_upd" on storage.objects for update using (bucket_id = 'modelos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "modelos_dono_del" on storage.objects for delete using (bucket_id = 'modelos' and (storage.foldername(name))[1] = auth.uid()::text);
