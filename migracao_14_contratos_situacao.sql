-- Situação do contrato e vínculo dos lançamentos com o contrato
alter table contratos add column if not exists situacao text not null default 'ativo';
alter table lancamentos add column if not exists contrato_id uuid references contratos on delete set null;
create index if not exists lancamentos_contrato_idx on lancamentos(contrato_id);
-- vincula os lançamentos já criados a partir de contratos (pela observação "Contrato nº ...")
update lancamentos l set contrato_id = c.id
  from contratos c
 where l.contrato_id is null and c.numero is not null
   and l.obs = 'Contrato nº ' || c.numero and l.cliente_id = c.cliente_id;
select count(*) as vinculados from lancamentos where contrato_id is not null;
