-- Migração 30: impede dois clientes com o mesmo CPF/CNPJ (compara só os dígitos)
create unique index if not exists clientes_documento_unico
  on public.clientes (user_id, (regexp_replace(documento, '\D', '', 'g')))
  where coalesce(regexp_replace(documento, '\D', '', 'g'), '') <> '';
