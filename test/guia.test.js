// Noite Feliz: o guia que cada um abre no meio da partida.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../game.js');
const { guide, FAZ } = require('../guia.js');

const parts = guide(G);
const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('explica todos os papéis, com o nome e o desenho das telas', () => {
  assert.deepEqual(Object.keys(FAZ).sort(), Object.keys(G.ROLES).sort());
  for (const r of Object.values(G.ROLES)) {
    assert.ok(parts[0].html.includes(`<b>${r.nome}</b>`), r.nome);
    assert.ok(parts[0].html.includes(r.emoji));
  }
});

test('a tabela de quem entra cobre toda mesa possível, com a sugestão das regras', () => {
  const rows = [...parts[0].html.matchAll(/<tr><td>(\d+)(?: (?:a|ou) (\d+))?<\/td><td>(\d)<\/td><td><span role="img" aria-label="([^"]*)"/g)];
  const covered = [];
  for (const [, from, to = from, grinch, names] of rows) {
    for (let n = Number(from); n <= Number(to); n++) {
      const s = G.suggestSetup(n);
      covered.push(n);
      assert.equal(Number(grinch), s.grinch, `${n} pessoas`);
      assert.equal(names, G.SPECIALS.filter((r) => s[r]).map((r) => G.ROLES[r].nome).join(', '), `${n} pessoas`);
    }
  }
  assert.deepEqual(covered, Array.from({ length: G.MAX_PLAYERS - G.MIN_PLAYERS + 1 }, (_, i) => G.MIN_PLAYERS + i));
});

test('sai sempre igual e sem nada faltando: ele não sabe da partida', () => {
  assert.deepEqual(guide(G), parts);
  assert.equal(parts.length, 3);
  for (const p of parts) {
    assert.ok(p.name.length <= 11, 'o nome cabe na aba do celular estreito');
    assert.doesNotMatch(plain(p.html), /undefined|NaN|\[object/);
  }
});
