-- Migração 34: apelido, e-mail secundário, família, trabalho/previdência, repasses e origem do cliente
alter table public.clientes add column if not exists apelido text;
alter table public.clientes add column if not exists email2 text;
alter table public.clientes add column if not exists conjuge_id uuid references public.clientes on delete set null;
alter table public.clientes add column if not exists conjuge_nome text;
alter table public.clientes add column if not exists regime_bens text;
alter table public.clientes add column if not exists data_casamento date;
alter table public.clientes add column if not exists pis_nit text;
alter table public.clientes add column if not exists ctps text;
alter table public.clientes add column if not exists banco text;
alter table public.clientes add column if not exists chave_pix text;
alter table public.clientes add column if not exists origem_cliente text;
alter table public.clientes add column if not exists indicado_por text;
alter table public.clientes add column if not exists justica_gratuita boolean not null default false;
