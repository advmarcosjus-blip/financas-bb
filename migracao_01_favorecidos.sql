-- Migração 01: favorecidos (para quem se paga / de quem se recebe)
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
alter table favorecidos enable row level security;
drop policy if exists dono on favorecidos;
create policy dono on favorecidos for all using (user_id = auth.uid()) with check (user_id = auth.uid());
alter table lancamentos add column if not exists favorecido_id uuid references favorecidos on delete set null;
create index if not exists lanc_fav on lancamentos (favorecido_id);
