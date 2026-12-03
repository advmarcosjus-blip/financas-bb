// Confere que a busca automática do servidor (publicacoes_function.ts) usa exatamente a mesma regra
// de prazos do site (prazos.js). Se alguém mudar uma e esquecer a outra, este teste falha.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { stripTypeScriptTypes } = require('node:module');

const raiz = path.join(__dirname, '..');
const site = vm.createContext({ window: {}, console });
vm.runInContext(fs.readFileSync(path.join(raiz, 'prazos.js'), 'utf8'), site);

const ts = fs.readFileSync(path.join(raiz, 'publicacoes_function.ts'), 'utf8');
const ini = ts.indexOf('// ===== INÍCIO DA REGRA DE PRAZOS'), fim = ts.indexOf('// ===== FIM DA REGRA DE PRAZOS');
const servidor = vm.createContext({ console, Intl, Date });

test('a função do servidor tem o bloco da regra de prazos marcado', () => {
  assert.ok(ini > 0 && fim > ini, 'marcadores INÍCIO/FIM da regra de prazos não encontrados');
  vm.runInContext(stripTypeScriptTypes(ts.slice(ini, fim)), servidor);
});

test('servidor e site calculam os mesmos prazos', () => {
  const a = vm.runInContext('calcPrazo', site), b = vm.runInContext('calcPrazo', servidor);
  const base = new Date('2026-01-01T12:00:00Z');
  let n = 0;
  for (let d = 0; d < 760; d += 3) {
    const x = new Date(base); x.setUTCDate(x.getUTCDate() + d);
    const disp = x.toISOString().slice(0, 10);
    for (const dias of [1, 5, 10, 15, 30]) for (const [corr, urg] of [[false, false], [true, false], [true, true]]) {
      const ra = a(disp, dias, corr, urg), rb = b(disp, dias, corr, urg);
      assert.equal(rb.fim, ra.fim, `${disp} ${dias} corridos=${corr} urgente=${urg}`);
      assert.equal(rb.evento, ra.evento, `${disp} ${dias} corridos=${corr} urgente=${urg}`);
      n++;
    }
  }
  assert.ok(n > 3000);
});

test('servidor e site leem o prazo do texto e identificam processo criminal do mesmo jeito', () => {
  const textos = ['no prazo de 15 (quinze) dias', 'prazo comum de 10 dias', 'no prazo de cinco dias', 'Intime-se.', 'prazo legal de 05 (cinco) dias úteis'];
  for (const t of textos) assert.equal(vm.runInContext('extrairPrazo', servidor)(t), vm.runInContext('extrairPrazo', site)(t), t);
  for (const t of ['Ação Penal', 'Vara Criminal', 'Execução Penal (SEEU)', 'Ação de Cobrança', 'Divórcio']) assert.equal(vm.runInContext('ehCriminal', servidor)(t), vm.runInContext('ehCriminal', site)(t), t);
});
