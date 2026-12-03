-- Migração 36: apensamento de processos (apenso aponta para o processo principal)
alter table public.processos add column if not exists apenso_de uuid references public.processos on delete set null;
alter table public.processos add column if not exists apenso_motivo text;
alter table public.processos add column if not exists apenso_data date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'processos_apenso_nao_proprio') then
    alter table public.processos add constraint processos_apenso_nao_proprio check (apenso_de is null or apenso_de <> id);
  end if;
end $$;
create index if not exists processos_apenso_de_idx on public.processos (apenso_de);
