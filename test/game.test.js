// Regras do Noite Feliz aplicadas pelo log de eventos da biblioteca de salas (sem rede).
const test = require('node:test');
const assert = require('node:assert');
const Salas = require('../vendor/salas.js');
const { definition, viewFor, rolesFor, suggestSetup } = require('../game.js');

const GAME = definition();
const SYS = (type) => type.startsWith('$');

/** Mesa de teste. `roles` fixa os papéis depois do sorteio (para testar regra, não sorte). */
function table(names) {
  const events = [];
  let ts = 0;
  let seq = 0;
  const push = (type, by, data) => {
    const ev = { id: `ev${String(++seq).padStart(4, '0')}`, ts: ++ts, by, type, data };
    events.push(ev);
    const d = Salas.derive(GAME, events);
    if (d.rejected.has(ev.id)) {
      events.pop();
      throw new Error(d.rejected.get(ev.id));
    }
    return d;
  };
  const ids = names.map((n) => n.toLowerCase());
  push('$create', ids[0], {});
  ids.forEach((id, i) => push('$join', id, { name: names[i] }));
  const t = {
    ids,
    act: (by, type, data = {}) => push(type, by, SYS(type) ? data : { step: t.st.step, ...data }),
    get d() {
      return Salas.derive(GAME, events);
    },
    get st() {
      return t.d.state;
    },
    view: (pid) => viewFor(t.st, pid, t.d.roster, () => true),
    who: (role) => Object.keys(t.st.roles).filter((id) => t.st.roles[id] === role && t.st.alive[id]),
    /** Começa a partida e todos confirmam o papel. */
    start(setup, startData = { noSelfVote: true }) {
      if (setup) t.act(ids[0], 'setup', { setup });
      t.act(ids[0], 'start', startData);
      for (const id of ids) if (t.st.roles[id] && t.st.phase === 'papeis') t.act(id, 'seen');
    },
    /** Noite em que só os papéis dados agem como pedido; o resto marca "ninguém". */
    night(plan) {
      assert.equal(t.st.phase, 'night');
      for (const [id, [type, data]] of Object.entries(plan)) t.act(id, type, data);
      for (const id of ids) {
        if (t.st.phase !== 'night') break;
        if (!t.st.alive[id] || t.st.night.done[id]) continue;
        const role = t.st.roles[id];
        if (role === 'mamae') t.act(id, 'mamae', {});
        else if (role === 'noel') t.act(id, 'noel', { target: t.st.lastProtected === id ? ids.find((x) => x !== id && t.st.alive[x]) : id });
        else if (role === 'duende') t.act(id, 'duende', { target: ids.find((x) => x !== id && t.st.alive[x]) });
        else if (['crianca', 'rena', 'boneco'].includes(role)) t.act(id, 'suspect', { target: null });
      }
    },
  };
  return t;
}

test('papéis sugeridos fecham a conta e o Grinch nunca começa ganhando', () => {
  for (let n = 4; n <= 24; n++) {
    const list = rolesFor(n, suggestSetup(n));
    assert.equal(list.length, n);
    const g = list.filter((r) => r === 'grinch').length;
    assert.ok(g >= 1 && g * 2 < n, `n=${n} grinch=${g}`);
  }
  assert.throws(() => rolesFor(3), /pelo menos 4/);
  assert.throws(() => rolesFor(4, { grinch: 2 }), /Grinch demais/);
});

test('partida: papéis escondidos, Grinches se conhecem, noite, dia e vitória da vila', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui']);
  assert.throws(() => t.act('bia', 'start'), /organiza/);
  t.start();
  assert.equal(t.st.phase, 'night');
  const [g1, g2] = t.who('grinch');
  assert.ok(g1 && g2, 'com 7 pessoas são 2 Grinches');
  const kid = Object.keys(t.st.roles).find((id) => t.st.roles[id] !== 'grinch');
  assert.equal(t.view(kid).players.find((p) => p.id === g1).role, null, 'vila não vê o papel do Grinch');
  assert.equal(t.view(g1).players.find((p) => p.id === g2).role, 'grinch', 'Grinch vê o parceiro');

  const noel = t.who('noel')[0];
  const duende = t.who('duende')[0];
  const victim = t.who('crianca')[0] || t.who('rena')[0];
  // Grinches discordam: noite não acaba
  t.act(g1, 'grinch', { target: victim });
  t.act(g2, 'grinch', { target: duende });
  t.night({ [noel]: ['noel', { target: noel }], [duende]: ['duende', { target: g1 }] });
  assert.equal(t.st.phase, 'night', 'Grinches precisam combinar');
  assert.equal(t.view(g1).mine.locked, null);
  t.act(g2, 'grinch', { target: victim });
  assert.equal(t.st.phase, 'day');
  assert.equal(t.st.alive[victim], false);
  assert.deepEqual(t.view(duende).peeks.map((p) => p.grinch), [true], 'Duende descobriu um Grinch');
  assert.deepEqual(t.view(kid === duende ? noel : kid).peeks, [], 'só o Duende vê o que espiou');

  // de dia a vila vota no g1
  for (const id of t.ids) if (t.st.alive[id]) t.act(id, 'vote', { target: id === g1 ? duende : g1 });
  assert.throws(() => t.act(victim, 'vote', { target: g2 }), /não vota/);
  t.act('ana', 'closeVote');
  assert.equal(t.st.alive[g1], false);
  if (t.st.phase === 'rena') throw new Error('não deveria ter rena aqui');
  assert.equal(t.st.phase, 'night');
  // segunda noite: Noel não pode repetir
  assert.throws(() => t.act(noel, 'noel', { target: noel }), /duas noites/);
  const v2 = t.ids.find((id) => t.st.alive[id] && t.st.roles[id] !== 'grinch' && id !== noel);
  t.night({ [g2]: ['grinch', { target: v2 }], [noel]: ['noel', { target: v2 }], [duende]: ['duende', { target: g2 }] });
  assert.equal(t.st.phase, 'day');
  assert.equal(t.st.alive[v2], true, 'Papai Noel salvou');
  assert.deepEqual(t.st.lastNight, { attacked: true, saved: true });
  for (const id of t.ids) if (t.st.alive[id]) t.act(id, 'vote', { target: id === g2 ? noel : g2 });
  t.act('ana', 'closeVote');
  assert.equal(t.st.phase, 'end');
  assert.equal(t.st.winner, 'vila');
  assert.equal(t.view(kid).players.find((p) => p.id === g2).role, 'grinch', 'no fim todo mundo vê tudo');
});

test('Grinch ganha quando empata com a vila; empate na votação não tira ninguém', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda']);
  t.start();
  const g = t.who('grinch')[0];
  const others = t.ids.filter((id) => id !== g);
  t.night({ [g]: ['grinch', { target: others[0] }], ...(t.who('noel')[0] ? { [t.who('noel')[0]]: ['noel', { target: t.who('noel')[0] === others[1] ? others[2] : others[1] }] } : {}) });
  assert.equal(t.st.phase, 'day');
  const alive = t.ids.filter((id) => t.st.alive[id]);
  assert.equal(alive.length, 3);
  // 3 vivos, votos espalhados: empate
  t.act(alive[0], 'vote', { target: alive[1] });
  t.act(alive[1], 'vote', { target: alive[2] });
  t.act('ana', 'closeVote');
  assert.equal(t.st.dayResult.tie, true);
  assert.equal(t.st.phase, 'night');
  const rest = t.ids.filter((id) => t.st.alive[id] && id !== g);
  const noel = t.who('noel')[0];
  t.night({ [g]: ['grinch', { target: rest.find((id) => id !== noel) || rest[0] }], ...(noel ? { [noel]: ['noel', { target: noel }] } : {}) });
  if (t.st.phase === 'end') assert.equal(t.st.winner, 'grinch');
  else assert.fail('com 1 Grinch e 1 da vila o Grinch ganha');
});

test('de dia ninguém vota em si mesmo', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu']);
  t.start();
  const g = t.who('grinch')[0];
  const victim = t.ids.find((id) => id !== g && t.st.roles[id] !== 'noel');
  const noel = t.who('noel')[0];
  t.night({ [g]: ['grinch', { target: victim }], ...(noel ? { [noel]: ['noel', { target: noel }] } : {}), ...Object.fromEntries(t.who('duende').map((d) => [d, ['duende', { target: g === d ? victim : g }]])) });
  assert.equal(t.st.phase, 'day');
  const me = t.ids.find((id) => t.st.alive[id]);
  assert.throws(() => t.act(me, 'vote', { target: me }), /si mesmo/);
  const other = t.ids.find((id) => t.st.alive[id] && id !== me);
  t.act(me, 'vote', { target: other });
  assert.equal(t.st.votes[me], other);

  // partida começada antes da regra (start sem a marca): o histórico dela continua aceitando
  const old = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu']);
  old.start(null, {});
  const og = old.who('grinch')[0];
  const ov = old.ids.find((id) => id !== og && old.st.roles[id] !== 'noel');
  const onoel = old.who('noel')[0];
  old.night({ [og]: ['grinch', { target: ov }], ...(onoel ? { [onoel]: ['noel', { target: onoel }] } : {}), ...Object.fromEntries(old.who('duende').map((d) => [d, ['duende', { target: og === d ? ov : og }]])) });
  const oldMe = old.ids.find((id) => old.st.alive[id]);
  old.act(oldMe, 'vote', { target: oldMe });
  assert.equal(old.st.votes[oldMe], oldMe);
});

test('ação atrasada de outra fase é recusada', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu']);
  t.start();
  const step = t.st.step;
  const g = t.who('grinch')[0];
  const target = t.ids.find((id) => id !== g);
  t.night({ [g]: ['grinch', { target }] });
  assert.equal(t.st.phase, 'day');
  assert.throws(() => t.act(g, 'grinch', { target, step }), /já passou/);
  assert.throws(() => t.act(g, 'vote', { target, step }), /já passou/);
});

test('Mamãe Noel: chocolate quente salva uma vez, carvão tira alguém, troca do Grinch refaz a escolha', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui', 'Hugo']);
  t.start();
  const mamae = t.who('mamae')[0];
  assert.ok(mamae);
  const [g1, g2] = t.who('grinch');
  const kids = t.who('crianca');
  const v = kids[0] || t.who('rena')[0];
  assert.throws(() => t.act(mamae, 'mamae', { save: true }), /Espere os Grinches/);
  t.act(g1, 'grinch', { target: v });
  t.act(g2, 'grinch', { target: v });
  assert.equal(t.view(mamae).mine.victim, v, 'Mamãe Noel vê quem foi atacado');
  t.act(mamae, 'mamae', { save: true });
  // Grinch muda de ideia: escolha da Mamãe volta a ficar pendente
  const v2 = t.ids.find((id) => t.st.roles[id] !== 'grinch' && id !== v && id !== mamae);
  t.act(g1, 'grinch', { target: v2 });
  t.act(g2, 'grinch', { target: v2 });
  assert.equal(t.st.night.done[mamae], undefined);
  assert.equal(t.st.mamaeUsed.cocoa, false, 'chocolate só é gasto quando a noite acaba');
  assert.throws(() => t.act(mamae, 'mamae', { save: true, victim: v }), /mudaram de ideia/, 'ela ainda via a primeira escolha');
  t.act(mamae, 'mamae', { save: true, coal: g1 });
  t.night({ [t.who('noel')[0]]: ['noel', { target: mamae }], [t.who('duende')[0]]: ['duende', { target: mamae }] });
  assert.equal(t.st.alive[v2], true);
  assert.equal(t.st.alive[g1], false, 'carvão tirou o Grinch');
  assert.deepEqual(t.st.mamaeUsed, { cocoa: true, coal: true });
  for (const id of t.ids) if (t.st.alive[id]) t.act(id, 'vote', { target: 'ninguem' });
  t.act('ana', 'closeVote');
  assert.throws(() => t.act(mamae, 'mamae', { save: true }), /Espere|chocolate/);
});

test('Rena dá coice quando sai, de noite ou de dia', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui']);
  t.start();
  const rena = t.who('rena')[0];
  const [g1, g2] = t.who('grinch');
  t.night({ [g1]: ['grinch', { target: rena }], [g2]: ['grinch', { target: rena }] });
  assert.equal(t.st.phase, 'rena');
  assert.throws(() => t.act(g1, 'coice', { target: g2 }), /Rena/);
  t.act(rena, 'coice', { target: g1 });
  assert.equal(t.st.alive[g1], false);
  assert.equal(t.st.phase, 'day');
  assert.deepEqual(t.st.news.map((n) => n.cause), ['grinch', 'rena']);
});

test('Boneco de neve ganha sozinho se a vila votar nele', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui', 'Hugo', 'Iris']);
  t.start();
  const boneco = t.who('boneco')[0];
  const [g1, g2] = t.who('grinch');
  const kid = t.who('crianca')[0];
  t.night({ [g1]: ['grinch', { target: kid }], [g2]: ['grinch', { target: kid }] });
  for (const id of t.ids) if (t.st.alive[id]) t.act(id, 'vote', { target: id === boneco ? g1 : boneco });
  t.act('ana', 'closeVote');
  assert.equal(t.st.phase, 'end');
  assert.equal(t.st.winner, 'boneco');
});

test('celular bloqueado não pula ninguém; quem organiza amanhece e vale a escolha do Grinch', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui']);
  t.start();
  const [g1, g2] = t.who('grinch');
  const victim = t.who('crianca')[0] || t.who('rena')[0];
  t.act(g1, 'grinch', { target: victim });
  t.act(t.ids[0], '$away', { player: g2 });
  assert.equal(t.st.phase, 'night', 'ausente não encerra a noite');
  t.act('ana', 'dawn');
  assert.equal(t.st.alive[victim], false, 'vale a escolha de quem marcou');
});

test('quem sai da sala sai do jogo; escolhas e votos nela deixam de valer', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui']);
  t.start({ grinch: 2 });
  const [g1, g2] = t.who('grinch');
  const kids = t.ids.filter((id) => t.st.roles[id] !== 'grinch' && id !== 'ana');
  const [a, b] = kids;
  t.act(g1, 'grinch', { target: a });
  t.act(g2, 'grinch', { target: a });
  t.act(a, '$leave', { player: a, kicked: true });
  assert.equal(t.st.night.grinch[g1], undefined, 'Grinch escolhe de novo');
  t.night({ [g1]: ['grinch', { target: b }], [g2]: ['grinch', { target: b }] });
  assert.equal(t.st.phase, 'day');
  assert.equal(t.st.alive[b], false);
  // votos em quem sai não contam
  const alive = t.ids.filter((id) => t.st.alive[id]);
  const c = alive.find((id) => t.st.roles[id] !== 'grinch');
  for (const id of alive) t.act(id, 'vote', { target: id === c ? g1 : c });
  t.act(c, '$leave', { player: c });
  assert.ok(!Object.values(t.st.votes).includes(c));
  if (t.st.phase === 'day') t.act(t.d.roster.host().id, 'closeVote');
  else assert.equal(t.st.winner, 'grinch', 'com 2 Grinches e 2 da vila, Grinch ganha');
  if (t.st.phase !== 'end') assert.equal(t.st.alive[g1], false, 'sobrou o voto no Grinch');
});

test('Rena que sai da sala antes do coice não trava o jogo; quem organiza pode escolher por ela', () => {
  for (const leave of [true, false]) {
    const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui']);
    t.start();
    const rena = t.who('rena')[0];
    const [g1, g2] = t.who('grinch');
    t.night({ [g1]: ['grinch', { target: rena }], [g2]: ['grinch', { target: rena }] });
    assert.equal(t.st.phase, 'rena');
    const host = t.d.roster.host().id;
    if (leave) {
      t.act(rena, '$leave', { player: rena });
      assert.equal(t.st.phase, 'day');
    } else {
      t.act(host, 'coice', { target: g1 });
      assert.equal(t.st.alive[g1], false);
    }
  }
});

test('todo mundo na sala recebe papel, mesmo com o celular bloqueado; chocolate não é gasto à toa', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui', 'Hugo']);
  t.act('ana', '$away', { player: 'hugo' });
  t.start();
  assert.ok(t.st.roles.hugo, 'ausente também joga');
  const mamae = t.who('mamae')[0];
  const noel = t.who('noel')[0];
  const [g1, g2] = t.who('grinch');
  const v = t.ids.find((id) => !['grinch', 'mamae', 'noel'].includes(t.st.roles[id]));
  t.act(g1, 'grinch', { target: v });
  t.act(g2, 'grinch', { target: v });
  t.act(mamae, 'mamae', { save: true });
  t.night({ [noel]: ['noel', { target: v }] });
  assert.equal(t.st.alive[v], true);
  assert.equal(t.st.mamaeUsed.cocoa, false, 'Papai Noel já salvou');
});

test('quem organiza pode amanhecer uma noite travada e trocar os papéis', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda']);
  t.act('ana', 'setup', { setup: { grinch: 1, noel: false, duende: false } });
  t.start();
  assert.deepEqual(Object.values(t.st.roles).sort(), ['crianca', 'crianca', 'crianca', 'grinch']);
  assert.throws(() => t.act('bia', 'dawn'), /organiza/);
  t.act('ana', 'dawn');
  assert.equal(t.st.phase, 'day');
  assert.equal(t.st.lastNight.attacked, false);
  t.act('ana', 'lobby');
  assert.equal(t.st.phase, 'lobby');
  t.act('ana', 'start');
  assert.equal(t.st.games, 2);
});

test('quem organiza encerra em qualquer fase da partida: ninguém ganha e todos veem os papéis', () => {
  const NAMES = ['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui'];
  const killAtNight = (t, victim) => t.night(Object.fromEntries(t.who('grinch').map((g) => [g, ['grinch', { target: victim }]])));
  const reach = {
    papeis: (t) => t.act('ana', 'start', { noSelfVote: true }),
    night: (t) => t.start(),
    rena(t) {
      t.start();
      killAtNight(t, t.who('rena')[0]);
    },
    day(t) {
      t.start();
      killAtNight(t, t.who('duende')[0]);
      for (const id of t.ids) if (t.st.alive[id]) t.act(id, 'vote', { target: 'ninguem' });
    },
  };
  for (const [phase, go] of Object.entries(reach)) {
    const t = table(NAMES);
    assert.throws(() => t.act('ana', 'finish'), /Não tem partida/, 'na espera não há o que encerrar');
    go(t);
    assert.equal(t.st.phase, phase);
    const { step } = t.st;
    assert.throws(() => t.act('bia', 'finish'), /Só quem organiza/);
    t.act('ana', 'finish');
    assert.equal(t.st.phase, 'end');
    assert.equal(t.st.winner, null);
    assert.deepEqual(t.st.winnerIds, []);
    assert.ok(t.view('bia').cast.every((p) => p.role), 'os papéis aparecem para todos');
    assert.throws(() => t.act('ana', 'finish'), /Não tem partida/);
    assert.throws(() => t.act('bia', 'vote', { target: 'ana', step }), /já passou/);

    t.act('ana', 'start', { noSelfVote: true });
    assert.equal(t.st.phase, 'papeis', 'dá para jogar de novo');
    assert.equal(t.st.rena, null);
  }
});

test('Mamãe Noel troca a escolha até amanhecer e vê no próprio celular o que marcou', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui', 'Hugo']);
  t.start();
  const mamae = t.who('mamae')[0];
  const [g1, g2] = t.who('grinch');
  const v = t.who('crianca')[0] || t.who('rena')[0];
  t.act(g1, 'grinch', { target: v });
  t.act(g2, 'grinch', { target: v });
  assert.equal(t.view(mamae).mine.pick, null);
  t.act(mamae, 'mamae', { save: true });
  assert.equal(t.view(mamae).mine.pick, v);
  t.act(mamae, 'mamae', { coal: g1 });
  assert.equal(t.view(mamae).mine.pick, g1);
  t.act(mamae, 'mamae', {});
  assert.equal(t.view(mamae).mine.pick, null);
  assert.equal(t.view(mamae).mine.done, true);
  t.act('ana', 'dawn');
  assert.equal(t.st.alive[v], false, 'vale a última escolha: não fazer nada');
  assert.equal(t.st.alive[g1], true);
  assert.deepEqual(t.st.mamaeUsed, { cocoa: false, coal: false });
});

test('papel de quem sai só aparece se a opção estiver ligada; quem sai vira fantasma e vê tudo', () => {
  const t = table(['Ana', 'Bia', 'Caio', 'Duda', 'Edu']);
  t.act('ana', 'setup', { setup: { grinch: 1 }, revealRoles: false });
  t.start();
  const g = t.who('grinch')[0];
  const v = t.ids.find((id) => id !== g);
  t.night({ [g]: ['grinch', { target: v }] });
  assert.equal(t.st.alive[v], false);
  const other = t.ids.find((id) => id !== g && id !== v);
  assert.equal(t.view(other).news[0].role, null);
  assert.ok(t.view(v).ghost);
  assert.equal(t.view(v).players.find((p) => p.id === g).role, 'grinch');
  assert.throws(() => t.act(v, 'vote', { target: g }), /não vota/);
});
