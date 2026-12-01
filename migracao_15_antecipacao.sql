-- Parcelas recebidas por cartão com antecipação programada
alter table lancamentos add column if not exists antecipacao boolean not null default false;
