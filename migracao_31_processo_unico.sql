-- Migração 31: impede cadastrar o mesmo processo duas vezes (compara só os dígitos do número)
create unique index if not exists processos_numero_unico
  on public.processos (user_id, (regexp_replace(numero, '\D', '', 'g')))
  where coalesce(regexp_replace(numero, '\D', '', 'g'), '') <> '';
