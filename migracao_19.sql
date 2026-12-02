alter table public.lancamentos add column if not exists previsto boolean not null default false;
update public.lancamentos l set previsto = true
  from public.contas c
 where l.conta_id = c.id and c.tipo = 'cartao' and l.recorrente and not l.pago
   and l.tipo <> 'transferencia' and l.data > current_date;
