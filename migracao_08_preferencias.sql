-- Migração 08: preferências por usuário (painéis personalizados, etc.)
create table if not exists preferencias (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  chave text not null,
  valor jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, chave)
);
alter table preferencias enable row level security;
create policy proprio on preferencias for all using (user_id = auth.uid()) with check (user_id = auth.uid());
select count(*) as preferencias from preferencias;
