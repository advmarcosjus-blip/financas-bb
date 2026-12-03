/* Validação de CPF e CNPJ pelos dígitos verificadores (pega erro de digitação). Usada no cadastro de clientes e nos testes automáticos. */
const soDigitos = v => String(v || '').replace(/\D/g, '');
function cpfValido(v){
  const d = soDigitos(v); if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === +d[9] && dv(10) === +d[10];
}
function cnpjValido(v){
  const d = soDigitos(v); if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = n => { const p = n === 12 ? [5,4,3,2,9,8,7,6,5,4,3,2] : [6,5,4,3,2,9,8,7,6,5,4,3,2]; let s = 0; for (let i = 0; i < n; i++) s += +d[i] * p[i]; const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return dv(12) === +d[12] && dv(13) === +d[13];
}
// '' quando vazio, 'cpf' ou 'cnpj' quando válido, 'invalido' quando os dígitos não conferem
function tipoDoc(v){ const d = soDigitos(v); if (!d) return ''; if (d.length === 11) return cpfValido(d) ? 'cpf' : 'invalido'; if (d.length === 14) return cnpjValido(d) ? 'cnpj' : 'invalido'; return 'invalido'; }
// outro cliente com o mesmo CPF/CNPJ (ignora o próprio cadastro em edição)
function clienteComDoc(lista, v, idAtual){ const d = soDigitos(v); return d ? (lista || []).find(c => c.id !== idAtual && soDigitos(c.documento) === d) || null : null; }
// processo já cadastrado com o mesmo número (principal ou vinculado a outro processo); ignora o próprio em edição
function processoComNumero(lista, numero, idAtual){ const d = soDigitos(numero); if (!d) return null;
  const outros = (lista || []).filter(p => p.id !== idAtual);
  const p = outros.find(x => soDigitos(String(x.numero || '').split('|')[0]) === d); if (p) return { processo: p, vinculado: false };
  const v = outros.find(x => (x.numeros_vinculados || []).some(n => soDigitos(String(n).split('|')[0]) === d)); return v ? { processo: v, vinculado: true } : null; }
