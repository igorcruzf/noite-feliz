// Noite Feliz — regras. Um "cidade dorme" de Natal, cada um no seu celular.
//
// A partida é um log de eventos que todos os celulares têm (biblioteca salas.js). Cada celular
// aplica os mesmos eventos na mesma ordem com estas regras e chega ao mesmo estado. Os sorteios
// usam ctx.random (igual em todos). O papel de cada um fica escondido pela tela.
//
// Fases: lobby → papeis (cada um vê o seu) → noite → (rena) → dia → noite → ... → fim.
// Toda ação leva `step` (o número da fase em que foi feita): ação atrasada de uma fase que já
// passou é recusada, em vez de cair na fase seguinte.
(function (root) {
  'use strict';

  const MIN_PLAYERS = 4;
  const MAX_PLAYERS = 24;
  const RULES = 2; // suba quando mudar o resultado de algum evento (celulares com versões diferentes divergiriam)
  const LIVE = ['papeis', 'night', 'rena', 'day'];

  /** Papéis. `time`: de que lado está. `noite` ocupa duas linhas em todos: o tamanho do texto não pode contar o papel. */
  const ROLES = {
    crianca: {
      nome: 'Criança boazinha',
      time: 'vila',
      emoji: '🧒',
      resumo: 'Você não tem poder especial: descubra quem é o Grinch e vote bem de dia.',
      noite: 'Marque de quem você desconfia. Ninguém fica sabendo que foi você.',
    },
    noel: {
      nome: 'Papai Noel',
      time: 'vila',
      emoji: '🎅',
      resumo: 'Toda noite você protege uma pessoa (pode ser você). Não pode proteger a mesma pessoa duas noites seguidas.',
      noite: 'Escolha quem vai dormir protegido pelo Papai Noel.',
    },
    duende: {
      nome: 'Duende',
      time: 'vila',
      emoji: '🧝',
      resumo: 'Toda noite você espia uma pessoa e descobre se ela é Grinch.',
      noite: 'Escolha quem você vai espiar pela chaminé, para saber se é Grinch.',
    },
    mamae: {
      nome: 'Mamãe Noel',
      time: 'vila',
      emoji: '🤶',
      resumo: 'Você vê quem o Grinch atacou. Uma vez no jogo pode salvar com chocolate quente; uma vez pode dar carvão para alguém (a pessoa sai).',
      noite: 'Veja quem o Grinch atacou e decida se usa o chocolate quente ou o carvão.',
    },
    rena: {
      nome: 'Rena',
      time: 'vila',
      emoji: '🦌',
      resumo: 'Se você sair do jogo (de noite ou de dia), dá um coice em alguém e essa pessoa sai junto.',
      noite: 'Marque de quem você desconfia. Ninguém fica sabendo que foi você.',
    },
    boneco: {
      nome: 'Boneco de neve',
      time: 'boneco',
      emoji: '⛄',
      resumo: 'Você joga sozinho: ganha se a vila votar para você sair de dia. Pareça suspeito, mas não demais.',
      noite: 'Marque de quem você desconfia (só para disfarçar).',
    },
    grinch: {
      nome: 'Grinch',
      time: 'grinch',
      emoji: '😈',
      resumo: 'Toda noite os Grinches escolhem juntos alguém para tirar do Natal. Vocês ganham quando forem tantos quanto o resto da vila.',
      noite: 'Escolham juntos quem sai: todos os Grinches precisam marcar a mesma pessoa.',
    },
  };
  const SPECIALS = ['noel', 'duende', 'mamae', 'rena', 'boneco'];
  const NIGHT_ROLES = ['grinch', 'noel', 'duende', 'mamae'];

  class GameError extends Error {}
  const fail = (msg) => {
    throw new GameError(msg);
  };

  /** Configuração sugerida para n pessoas. */
  function suggestSetup(n) {
    return {
      grinch: n <= 6 ? 1 : n <= 10 ? 2 : n <= 14 ? 3 : 4,
      noel: n >= 4,
      duende: n >= 5,
      rena: n >= 7,
      mamae: n >= 8,
      boneco: n >= 9,
    };
  }

  /** Lista de papéis para n pessoas com a configuração dada (ou lança se não fecha). */
  function rolesFor(n, setup) {
    const s = setup || suggestSetup(n);
    const grinch = Math.max(1, Math.floor(Number(s.grinch) || 1));
    if (n < MIN_PLAYERS) fail(`Precisa de pelo menos ${MIN_PLAYERS} pessoas.`);
    if (grinch * 2 >= n) fail('Grinch demais para essa mesa: eles já começariam ganhando.');
    const list = Array(grinch).fill('grinch');
    for (const r of SPECIALS) if (s[r]) list.push(r);
    if (list.length > n) fail('Papéis demais para essa mesa. Tire algum papel especial.');
    while (list.length < n) list.push('crianca');
    return list;
  }

  // ---------- ajudantes de estado ----------

  const alive = (st) => Object.keys(st.alive).filter((id) => st.alive[id]);
  const aliveWith = (st, role) => alive(st).filter((id) => st.roles[id] === role);
  const isAlive = (st, id) => !!st.alive[id];

  function hostId(ctx) {
    const h = ctx.roster.host();
    return h ? h.id : null;
  }
  function nameOf(ctx, id) {
    const p = ctx.roster.get(id);
    return p ? p.name : 'Alguém';
  }

  function nextStep(st, phase) {
    st.phase = phase;
    st.step += 1;
  }

  function emptyNight() {
    return { grinch: {}, noel: null, duende: null, mamae: null, suspect: {}, done: {} };
  }

  /**
   * Alvo combinado pelos Grinches: todos os Grinches no jogo marcaram a mesma pessoa. Não pulamos
   * Grinch com o celular bloqueado (a biblioteca marca "ausente" depois de ~1 min parado): se um
   * travar de verdade, quem organiza amanhece a noite e vale a escolha mais votada.
   */
  function grinchLock(st) {
    const awake = aliveWith(st, 'grinch');
    if (!awake.length) return { needed: false, target: null };
    const picks = awake.map((id) => st.night.grinch[id]);
    if (picks.some((p) => !p)) return { needed: true, target: null };
    return picks.every((p) => p === picks[0]) ? { needed: true, target: picks[0] } : { needed: true, target: null, split: true };
  }

  /**
   * Todo mundo no jogo agiu (ou marcou desconfiança). Também não pula quem está "ausente": depois
   * de um dia de conversa com o celular bloqueado, todo mundo aparece ausente até desbloquear. Para
   * quem sumiu de verdade, quem organiza tem "Amanhecer agora" (e a mesa pode tirar a pessoa).
   */
  function nightDone(st, ctx) {
    for (const id of alive(st)) {
      if (!st.night.done[id]) return false;
    }
    const lock = grinchLock(st, ctx);
    return !lock.needed || !!lock.target;
  }

  function kill(st, ctx, id, cause) {
    if (!isAlive(st, id)) return;
    st.alive[id] = false;
    st.deaths.push({ id, role: st.roles[id], cause, step: st.step, night: st.nightNo, day: st.dayNo, at: st.phase });
    st.news.push({ id, role: st.roles[id], cause });
    if (st.roles[id] === 'rena') st.renaPending.push(id);
  }

  function winner(st) {
    if (st.winner) return st.winner;
    const a = alive(st);
    const g = a.filter((id) => st.roles[id] === 'grinch').length;
    if (g === 0) return 'vila';
    if (g >= a.length - g) return 'grinch';
    return null;
  }

  /** Depois de mortes: rena pendente, fim de jogo, ou segue para `then`. */
  function afterDeaths(st, ctx, then) {
    const pending = st.renaPending[0];
    if (pending) {
      st.rena = { id: pending, then };
      st.renaPending = st.renaPending.filter((id) => id !== pending);
      return nextStep(st, 'rena');
    }
    const w = winner(st);
    if (w) return finish(st, w);
    if (then === 'day') return startDay(st);
    return startNight(st);
  }

  function finish(st, w) {
    st.winner = w;
    nextStep(st, 'end');
  }

  function startNight(st) {
    st.nightNo += 1;
    st.night = emptyNight();
    st.news = [];
    nextStep(st, 'night');
  }

  function startDay(st) {
    st.dayNo += 1;
    st.votes = {};
    st.dayResult = null;
    nextStep(st, 'day');
  }

  function resolveNight(st, ctx) {
    const n = st.night;
    st.news = [];
    const lock = grinchLock(st, ctx);
    let target = lock.target;
    if (!target) {
      // Noite encerrada sem os Grinches combinarem: vale a mais votada (empate = ninguém).
      const count = {};
      for (const id of aliveWith(st, 'grinch')) {
        const t = n.grinch[id];
        if (t) count[t] = (count[t] || 0) + 1;
      }
      const top = Object.entries(count).sort((a, b) => b[1] - a[1]);
      target = top.length && (top.length === 1 || top[0][1] > top[1][1]) ? top[0][0] : null;
    }
    const savedByNoel = !!target && n.noel === target;
    const savedByMamae = !!target && !savedByNoel && !!n.mamae && n.mamae.save && n.mamae.victim === target && !st.mamaeUsed.cocoa;
    if (savedByMamae) st.mamaeUsed.cocoa = true;
    if (target && !savedByNoel && !savedByMamae) kill(st, ctx, target, 'grinch');
    st.lastNight = {
      attacked: !!target,
      saved: !!(target && (savedByNoel || savedByMamae)),
    };
    if (n.mamae && n.mamae.coal && !st.mamaeUsed.coal) {
      st.mamaeUsed.coal = true;
      kill(st, ctx, n.mamae.coal, 'carvao');
    }
    st.lastProtected = n.noel;
    // desconfianças anônimas da noite
    const tally = {};
    for (const t of Object.values(n.suspect)) if (t && isAlive(st, t)) tally[t] = (tally[t] || 0) + 1;
    st.suspicions = Object.entries(tally)
      .sort((a, b) => b[1] - a[1])
      .map(([id, votes]) => ({ id, votes }));
    afterDeaths(st, ctx, 'day');
  }

  function resolveDay(st, ctx) {
    const count = {};
    for (const [voter, t] of Object.entries(st.votes)) {
      if (!isAlive(st, voter)) continue;
      if (t !== 'ninguem' && !isAlive(st, t)) continue;
      count[t] = (count[t] || 0) + 1;
    }
    const top = Object.entries(count).sort((a, b) => b[1] - a[1]);
    const tie = top.length > 1 && top[0][1] === top[1][1];
    const out = top.length && !tie && top[0][0] !== 'ninguem' ? top[0][0] : null;
    st.news = [];
    st.dayResult = { out, tie, count };
    if (!out) return startNight(st);
    if (st.roles[out] === 'boneco') {
      kill(st, ctx, out, 'voto');
      st.winnerIds = [out];
      return finish(st, 'boneco');
    }
    kill(st, ctx, out, 'voto');
    afterDeaths(st, ctx, 'night');
  }

  function maybeResolveNight(st, ctx) {
    if (st.phase === 'night' && nightDone(st, ctx)) resolveNight(st, ctx);
  }

  // ---------- definição para a biblioteca de salas ----------

  function definition() {
    return {
      id: 'noite-feliz',
      version: RULES,
      maxPlayers: MAX_PLAYERS,

      setup() {
        return {
          phase: 'lobby',
          step: 0,
          setup: null, // null = configuração sugerida pelo número de pessoas
          revealRoles: true, // mostrar o papel de quem sai
          roles: {},
          alive: {},
          seen: {},
          nightNo: 0,
          dayNo: 0,
          night: emptyNight(),
          lastProtected: null,
          mamaeUsed: { cocoa: false, coal: false },
          peeks: {}, // duende → [{ night, id, grinch }]
          deaths: [],
          news: [],
          lastNight: null,
          suspicions: [],
          votes: {},
          dayResult: null,
          renaPending: [],
          rena: null,
          winner: null,
          winnerIds: [],
          games: 0,
        };
      },

      apply(st, ev, ctx) {
        const pid = ev.by;
        const d = ev.data || {};
        const host = () => {
          if (hostId(ctx) !== pid) fail('Só quem organiza a sala pode fazer isso.');
        };

        switch (ev.type) {
          // ---- quem está na sala (eventos da biblioteca) ----
          case '$join':
          case '$rename':
          case '$back':
            return;
          case '$away':
            return;
          case '$leave': {
            const id = d.player;
            if (st.phase === 'rena' && st.rena && st.rena.id === id) {
              // a Rena saiu da sala antes de dar o coice: segue sem coice
              const then = st.rena.then;
              st.rena = null;
              return afterDeaths(st, ctx, then);
            }
            if (st.phase === 'lobby' || st.phase === 'end' || !isAlive(st, id)) return;
            // Saiu no meio da partida: sai do jogo também (e o papel aparece).
            kill(st, ctx, id, d.kicked ? 'mesa' : 'saiu');
            // escolhas que apontavam para quem saiu deixam de valer
            for (const [v, t] of Object.entries(st.votes)) if (t === id) delete st.votes[v];
            const n = st.night;
            for (const [g, t] of Object.entries(n.grinch)) {
              if (t === id) {
                delete n.grinch[g];
                delete n.done[g];
              }
            }
            if (n.noel === id) {
              n.noel = null;
              for (const x of aliveWith(st, 'noel')) delete n.done[x];
            }
            if (n.mamae && (n.mamae.victim === id || n.mamae.coal === id)) {
              n.mamae = null;
              for (const x of aliveWith(st, 'mamae')) delete n.done[x];
            }
            st.renaPending = st.renaPending.filter((x) => x !== id); // quem saiu da sala não dá coice
            const w = winner(st);
            if (w) return finish(st, w);
            if (st.phase === 'night') maybeResolveNight(st, ctx);
            if (st.phase === 'papeis') maybeStartFirstNight(st, ctx);
            return;
          }
        }

        // Ação de uma fase que já passou (celular atrasado): recusa.
        if (d.step !== st.step) fail('Essa fase já passou.');

        switch (ev.type) {
          case 'setup': {
            host();
            if (st.phase !== 'lobby' && st.phase !== 'end') fail('Mude os papéis entre as partidas.');
            if (d.setup === null) st.setup = null;
            else {
              const s = d.setup || {};
              st.setup = { grinch: Math.max(1, Math.min(8, Math.floor(Number(s.grinch) || 1))) };
              for (const r of SPECIALS) st.setup[r] = !!s[r];
            }
            if (typeof d.revealRoles === 'boolean') st.revealRoles = d.revealRoles;
            return;
          }
          case 'start': {
            host();
            if (st.phase !== 'lobby' && st.phase !== 'end') fail('A partida já começou.');
            // Partidas começadas antes desta regra aceitavam voto em si mesmo: o histórico delas
            // continua valendo do mesmo jeito.
            st.noSelfVote = d.noSelfVote === true;
            // todo mundo na sala joga, inclusive quem está com o celular bloqueado
            const people = ctx.roster.active().map((p) => p.id);
            const list = ctx.shuffle(rolesFor(people.length, st.setup));
            st.roles = {};
            st.alive = {};
            people.forEach((id, i) => {
              st.roles[id] = list[i];
              st.alive[id] = true;
            });
            Object.assign(st, {
              seen: {},
              nightNo: 0,
              dayNo: 0,
              night: emptyNight(),
              lastProtected: null,
              mamaeUsed: { cocoa: false, coal: false },
              peeks: {},
              deaths: [],
              news: [],
              lastNight: null,
              suspicions: [],
              votes: {},
              dayResult: null,
              renaPending: [],
              rena: null,
              winner: null,
              winnerIds: [],
            });
            st.games += 1;
            return nextStep(st, 'papeis');
          }
          case 'seen': {
            if (st.phase !== 'papeis') fail('Agora não.');
            if (!st.roles[pid]) fail('Você está só assistindo esta partida.');
            st.seen[pid] = true;
            return maybeStartFirstNight(st, ctx);
          }
          case 'sleep': {
            // Quem organiza começa a noite sem esperar todo mundo confirmar o papel.
            host();
            if (st.phase !== 'papeis') fail('Agora não.');
            return startNight(st);
          }

          // ---- noite ----
          case 'grinch':
          case 'noel':
          case 'duende':
          case 'mamae':
          case 'suspect': {
            if (st.phase !== 'night') fail('Ainda não é noite.');
            if (!isAlive(st, pid)) fail('Você já saiu do jogo.');
            const role = st.roles[pid];
            const n = st.night;
            const target = d.target || null;
            const validTarget = (t) => t && isAlive(st, t);
            if (ev.type === 'grinch') {
              if (role !== 'grinch') fail('Você não é Grinch.');
              if (!validTarget(target)) fail('Escolha alguém que ainda está no jogo.');
              if (st.roles[target] === 'grinch') fail('Grinch não ataca Grinch.');
              n.grinch[pid] = target;
              n.done[pid] = true;
              // Se mudou o alvo depois de a Mamãe Noel decidir, ela decide de novo.
              if (n.mamae && n.mamae.victim !== grinchLock(st, ctx).target) {
                n.mamae = null;
                for (const id of aliveWith(st, 'mamae')) delete n.done[id];
              }
            } else if (ev.type === 'noel') {
              if (role !== 'noel') fail('Você não é o Papai Noel.');
              if (!validTarget(target)) fail('Escolha alguém que ainda está no jogo.');
              if (target === st.lastProtected) fail('Não dá para proteger a mesma pessoa duas noites seguidas.');
              n.noel = target;
              n.done[pid] = true;
            } else if (ev.type === 'duende') {
              if (role !== 'duende') fail('Você não é o Duende.');
              if (n.duende) fail('Você já espiou alguém esta noite.');
              if (!validTarget(target) || target === pid) fail('Escolha outra pessoa que ainda está no jogo.');
              n.duende = target;
              n.done[pid] = true;
              (st.peeks[pid] = st.peeks[pid] || []).push({ night: st.nightNo, id: target, grinch: st.roles[target] === 'grinch' });
            } else if (ev.type === 'mamae') {
              if (role !== 'mamae') fail('Você não é a Mamãe Noel.');
              const lock = grinchLock(st, ctx);
              if (lock.needed && !lock.target) fail('Espere os Grinches decidirem.');
              const save = !!d.save;
              const coal = d.coal || null;
              if (save && (!lock.target || st.mamaeUsed.cocoa)) fail('Não dá para usar o chocolate quente agora.');
              // os Grinches trocaram de pessoa enquanto ela confirmava: o chocolate não vai para quem ela não viu
              if (save && d.victim && d.victim !== lock.target) fail('Os Grinches mudaram de ideia. Confira quem é agora.');
              if (coal && (st.mamaeUsed.coal || !validTarget(coal) || coal === pid)) fail('Não dá para dar carvão para essa pessoa.');
              n.mamae = { save, coal, victim: lock.target };
              n.done[pid] = true;
            } else {
              if (NIGHT_ROLES.includes(role)) fail('Use a ação do seu papel.');
              if (target && (!validTarget(target) || target === pid)) fail('Escolha outra pessoa.');
              n.suspect[pid] = target;
              n.done[pid] = true;
            }
            return maybeResolveNight(st, ctx);
          }
          case 'dawn': {
            // Alguém travou a noite (celular sem bateria...): quem organiza amanhece mesmo assim.
            host();
            if (st.phase !== 'night') fail('Ainda não é noite.');
            return resolveNight(st, ctx);
          }

          // ---- rena ----
          case 'coice': {
            if (st.phase !== 'rena' || !st.rena) fail('Agora não.');
            // quem organiza pode escolher pela Rena (celular sem bateria, pessoa foi ao banheiro…)
            if (pid !== st.rena.id && hostId(ctx) !== pid) fail('Quem dá o coice é a Rena.');
            const t = d.target;
            if (!t || !isAlive(st, t)) fail('Escolha alguém que ainda está no jogo.');
            if (t === st.rena.id) fail('A Rena não pode dar coice em si mesma.');
            kill(st, ctx, t, 'rena');
            const then = st.rena.then;
            st.rena = null;
            return afterDeaths(st, ctx, then);
          }

          // ---- dia ----
          case 'vote': {
            if (st.phase !== 'day') fail('A votação é de dia.');
            if (!isAlive(st, pid)) fail('Quem saiu do jogo não vota.');
            const t = d.target;
            if (t !== 'ninguem' && !(t && isAlive(st, t))) fail('Vote em alguém que ainda está no jogo.');
            if (t === pid && st.noSelfVote) fail('Não dá para votar em si mesmo.');
            if (t === null || t === undefined) delete st.votes[pid];
            else st.votes[pid] = t;
            return;
          }
          case 'unvote': {
            if (st.phase !== 'day') fail('A votação é de dia.');
            delete st.votes[pid];
            return;
          }
          case 'closeVote': {
            host();
            if (st.phase !== 'day') fail('A votação é de dia.');
            return resolveDay(st, ctx);
          }

          case 'finish': {
            // Encerrar antes: ninguém ganha, nem quem estava na frente.
            host();
            if (!LIVE.includes(st.phase)) fail('Não tem partida rolando.');
            return finish(st, null);
          }
          case 'lobby': {
            host();
            nextStep(st, 'lobby');
            return;
          }
          default:
            fail('Ação desconhecida.');
        }
      },
    };
  }

  function maybeStartFirstNight(st, ctx) {
    if (st.phase !== 'papeis') return;
    const waiting = alive(st).filter((id) => !st.seen[id]); // quem organiza pode começar sem esperar
    if (!waiting.length) startNight(st);
  }

  // ---------- o que cada pessoa vê ----------

  function viewFor(st, pid, roster, isOnline) {
    const myRole = st.roles[pid] || null;
    const amAlive = isAlive(st, pid);
    const ghost = !!myRole && !amAlive;
    const showAll = st.phase === 'end' || ghost;
    const roleOf = (id) => {
      if (!st.roles[id]) return null;
      if (showAll || id === pid) return st.roles[id];
      if (!isAlive(st, id) && st.revealRoles) return st.roles[id];
      if (myRole === 'grinch' && st.roles[id] === 'grinch') return 'grinch';
      return null;
    };
    const host = roster.host();
    const players = roster.active().map((p) => ({
      id: p.id,
      name: p.name,
      online: isOnline(p.id),
      away: p.away,
      playing: !!st.roles[p.id],
      alive: isAlive(st, p.id),
      role: roleOf(p.id),
      seen: !!st.seen[p.id],
      done: !!st.night.done[p.id],
      vote: st.phase === 'day' ? st.votes[p.id] || null : null,
    }));
    const n = st.night;
    const lock = grinchLock(st);
    const mine = {};
    if (st.phase === 'night' && amAlive) {
      mine.done = !!n.done[pid];
      if (myRole === 'grinch') {
        mine.pick = n.grinch[pid] || null;
        mine.team = aliveWith(st, 'grinch').map((id) => ({ id, pick: n.grinch[id] || null }));
        mine.locked = lock.target;
      } else if (myRole === 'noel') {
        mine.pick = n.noel;
        mine.lastProtected = st.lastProtected;
      } else if (myRole === 'duende') {
        mine.pick = n.duende;
      } else if (myRole === 'mamae') {
        mine.waiting = lock.needed && !lock.target;
        mine.victim = lock.target;
        mine.used = { ...st.mamaeUsed };
        mine.pick = n.mamae && (n.mamae.save ? n.mamae.victim : n.mamae.coal);
      } else {
        mine.pick = n.suspect[pid] || null;
      }
    }
    return {
      me: pid,
      hostId: host ? host.id : null,
      phase: st.phase,
      step: st.step,
      setup: st.setup,
      suggested: suggestSetup(roster.present().length),
      revealRoles: st.revealRoles,
      myRole,
      amAlive,
      ghost,
      players,
      // todo mundo que recebeu papel, inclusive quem já saiu da sala (para nomes e o fim)
      cast: Object.keys(st.roles).map((id) => {
        const p = roster.get(id);
        return { id, name: p ? p.name : 'Alguém', left: !p || p.left, alive: isAlive(st, id), role: roleOf(id) };
      }),
      nightNo: st.nightNo,
      dayNo: st.dayNo,
      mine,
      peeks: myRole === 'duende' || showAll ? st.peeks[pid] || [] : [],
      news: st.news.map((x) => ({ ...x, role: showAll || st.revealRoles ? x.role : null })),
      lastNight: st.lastNight,
      suspicions: st.suspicions,
      dayResult: st.dayResult,
      rena: st.rena,
      winner: st.winner,
      winnerIds: st.winnerIds,
      deaths: st.deaths.map((x) => ({ ...x, role: showAll || st.revealRoles ? x.role : null })),
      games: st.games,
      minPlayers: MIN_PLAYERS,
    };
  }

  const api = { definition, viewFor, LIVE, ROLES, SPECIALS, suggestSetup, rolesFor, GameError, MIN_PLAYERS, MAX_PLAYERS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoiteFelizGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
