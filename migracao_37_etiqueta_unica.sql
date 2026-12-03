-- Migração 37: impede etiquetas repetidas (ignora maiúsculas, acentos e espaços repetidos)
create unique index if not exists etiquetas_nome_unico on public.etiquetas (user_id,
  translate(lower(regexp_replace(btrim(nome), '\s+', ' ', 'g')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'));
