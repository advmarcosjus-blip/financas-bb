-- Migração 20: assinatura eletrônica própria (link exclusivo + confirmação de identidade + registro de evidências)
create table if not exists assinaturas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default public.dono_id(),
  criado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  cliente_id uuid references clientes on delete set null,
  processo_id uuid references processos on delete set null,
  titulo text not null,
  token text not null unique,
  codigo text not null unique,            -- código curto de verificação impresso no documento
  status text not null default 'pendente', -- pendente | assinado | cancelado
  expira_em timestamptz not null default now() + interval '15 days',
  arquivo_original text not null,         -- caminho no bucket "assinaturas"
  hash_original text not null,            -- SHA-256 do PDF enviado
  ancora text,                            -- texto acima do qual a assinatura é posicionada (nome no bloco de assinatura)
  signatario_nome text not null,
  signatario_cpf text,                    -- CPF esperado (só dígitos); se vazio, não confere
  signatario_nasc date,                   -- data de nascimento esperada (opcional, 2º fator)
  signatario_contato text,
  assinado_em timestamptz,
  arquivo_assinado text,
  hash_assinado text,
  evidencias jsonb not null default '{}'::jsonb,
  eventos jsonb not null default '[]'::jsonb,
  tentativas int not null default 0
);
create index if not exists assinaturas_user_idx on assinaturas(user_id);
create index if not exists assinaturas_cliente_idx on assinaturas(cliente_id);
alter table assinaturas enable row level security;
drop policy if exists dono on assinaturas;
create policy dono on assinaturas
  using (user_id = (select public.dono_id()) and (select public.pode('documentos','gerar')))
  with check (user_id = (select public.dono_id()) and (select public.pode('documentos','gerar')));

-- arquivos: bucket privado; o escritório acessa pela pasta do dono; o signatário só pela função (service role)
insert into storage.buckets (id, name, public) values ('assinaturas','assinaturas', false) on conflict (id) do nothing;
drop policy if exists "assin_sel" on storage.objects;
drop policy if exists "assin_ins" on storage.objects;
drop policy if exists "assin_del" on storage.objects;
create policy "assin_sel" on storage.objects for select using (bucket_id = 'assinaturas' and (storage.foldername(name))[1] = (select public.dono_id())::text and (select public.pode('documentos','gerar')));
create policy "assin_ins" on storage.objects for insert with check (bucket_id = 'assinaturas' and (storage.foldername(name))[1] = (select public.dono_id())::text and (select public.pode('documentos','gerar')));
create policy "assin_del" on storage.objects for delete using (bucket_id = 'assinaturas' and (storage.foldername(name))[1] = (select public.dono_id())::text and (select public.eh_dono()));
