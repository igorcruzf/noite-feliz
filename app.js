// Noite Feliz — interface. Cada celular mostra a visão do seu jogador a partir da sala compartilhada.
// A sala, os toques, o redesenho e as telas iguais em todos os jogos vêm da Igoteca (/base.js).
(() => {
  'use strict';

  const G = NoiteFelizGame;
  const { ROLES } = G;

  /** O que só vale para o momento da partida que está na tela. */
  const fresh = () => ({
    showRole: false, // carta do papel virada para cima
    sel: null, // quem está marcado, antes de confirmar
    redo: false, // trocando uma escolha já confirmada
    victim: null, // quem a Mamãe Noel viu ser atacado
  });

  const { S, h, plural, list, ask, toast, act, rest, resting, render, isHost, trocaBtn, resumeBox, homeForm, avatarBox, faceOf, start } = Base.game({
    game: G.definition(),
    title: 'Noite Feliz',
    live: G.LIVE,
    avatar: true,
    view: (cur, online) => G.viewFor(cur.state, cur.me, cur.roster, online),
    own: fresh,
    end: { ask: 'Encerrar a partida agora? Ninguém ganha, e todo mundo vê os papéis.' },
    leave: (st) => (st.amAlive && G.LIVE.includes(st.phase) ? `Você sai do jogo${st.revealRoles ? ', e seu papel aparece para todo mundo' : ''}. Se voltar, só assiste.` : ''),
    home: homeView,
    guide: () => NoiteFelizGuia.guide(G),
    screen: gameView,
    before: forget,
    needsMe,
    anytime: ['flip'],
    action: (a, el, st) => (actions[a] ? actions[a](el, st) : act(a)),
  });

  // ---------- util ----------

  const COLORS = ['#E5484D', '#30A46C', '#F5B93D', '#3E9BF5', '#E879C6', '#8E6CEF', '#F2894B', '#2CB8B0', '#C9A227', '#7FBF3F', '#D65DB1', '#5B8DEF'];
  function colorOf(id) {
    let x = 0;
    for (const ch of String(id)) x = (x * 31 + ch.charCodeAt(0)) | 0;
    return COLORS[Math.abs(x) % COLORS.length];
  }

  const byId = (st, id) => st.players.find((p) => p.id === id);
  const nameOf = (st, id) => {
    const p = byId(st, id) || st.cast.find((x) => x.id === id);
    return h(p ? p.name : 'Alguém');
  };
  const alivePlayers = (st) => st.players.filter((p) => p.playing && p.alive);

  /**
   * A partida está esperando esta pessoa? De noite, a resposta é a mesma para todo papel: se só o celular da
   * Mamãe Noel vibrasse depois, quando os Grinches decidem, a mesa ouviria.
   */
  function needsMe(st) {
    if (st.phase === 'rena') return st.rena.id === st.me;
    if (!st.amAlive) return false;
    const me = byId(st, st.me);
    return { papeis: !me.seen, night: !me.done, day: !me.vote }[st.phase];
  }

  /** Os votos do dia e quem está na frente (null: empate, ou ninguém votou). */
  function tally(st) {
    const count = {};
    for (const p of alivePlayers(st)) if (p.vote) count[p.vote] = (count[p.vote] || 0) + 1;
    const [first, second] = Object.entries(count).sort((a, b) => b[1] - a[1]);
    return { count, leader: first && !(second && second[1] === first[1]) ? first[0] : null };
  }

  // ---------- componentes ----------

  const NOBODY = { id: 'ninguem', name: 'Ninguém hoje' }; // na votação, entra na grade como se fosse uma pessoa

  /** A bolinha de uma pessoa. `mark`: o desenho do papel, no canto, para quem pode ver. */
  const dot = (p, cls = '', mark = '') => `<span class="dot ${cls}" style="--c:${colorOf(p.id)}">${faceOf(p)}${mark ? `<i class="mark">${mark}</i>` : ''}</span>`;
  const roleTag = (r) => (r ? `<span class="tag tag-${ROLES[r].time}">${ROLES[r].emoji} ${ROLES[r].nome}</span>` : '');
  const wait = (text) => `<p class="wait">${text}</p>`;
  const news = (lines) => `<ul class="news">${lines.map((x) => `<li>${x}</li>`).join('')}</ul>`;

  const CAUSE = {
    grinch: (n) => `O Grinch levou ${n}`,
    carvao: (n) => `A Mamãe Noel deu carvão para ${n}`,
    rena: (n) => `A Rena deu um coice em ${n}`,
    voto: (n) => `A vila mandou ${n} embora`,
    saiu: (n) => `${n} saiu da sala`,
    mesa: (n) => `A mesa tirou ${n} da sala`,
  };
  const deathLine = (st, d) => `${CAUSE[d.cause](`<b>${nameOf(st, d.id)}</b>`)}. ${roleTag(d.role)}`;

  /** A primeira linha do painel: em que noite ou dia está, e quantos já fizeram a parte deles. */
  const progress = (label, done, total, what) => `
    <p class="progress"><span class="kicker">${label}</span><span class="bar"><i style="width:${total ? (100 * done) / total : 0}%"></i></span>${done} de ${total} ${what}</p>`;

  /** Uma tela da partida: o que se lê, a peça e os botões. */
  const play = ({ top = '', title, lead, more = '', piece, dock = '' }) => `
    <section class="painel">
      ${top}
      <h2>${title}</h2>
      <p class="lead">${lead}</p>
      ${more}
    </section>
    <section class="palco">${piece}</section>
    ${dock ? `<footer class="dock">${dock}</footer>` : ''}`;

  /** A carta do papel. Fechada é igual para todo mundo; aberta, tem a mesma cor e o mesmo tamanho em todo papel. */
  function roleCard(st, cls = '') {
    if (!S.showRole) {
      return `
        <button class="role-card ${cls}" data-action="flip" aria-pressed="false">
          <span class="snow" aria-hidden="true">❄</span><b>Seu papel</b><small>Toque para ver<span>. Cubra a tela dos vizinhos.</span></small>
        </button>`;
    }
    const r = ROLES[st.myRole];
    const partners = st.players.filter((p) => p.id !== st.me && p.role === 'grinch');
    const extra = [
      st.myRole === 'grinch' && (partners.length ? `Com você: ${list(partners.map((p) => h(p.name)))}.` : 'Você é o único Grinch.'),
      st.peeks.length && `Espiadas: ${st.peeks.map((x) => `${nameOf(st, x.id)} ${x.grinch ? 'é Grinch' : 'não é Grinch'}`).join(' · ')}.`,
    ].filter(Boolean);
    return `
      <button class="role-card open" data-action="flip" aria-pressed="true">
        <span class="role-emoji" aria-hidden="true">${r.emoji}</span>
        <b class="role-name">${r.nome}</b>
        <span class="role-text">${r.resumo}${extra.map((x) => ` <b>${x}</b>`).join('')}</span>
        <small>Toque para esconder</small>
      </button>`;
  }

  /** O palco de quem está no jogo: a carta numa faixa, em cima das pessoas. Aberta, ela ocupa o palco inteiro. */
  const withCard = (st, above, below) => (S.showRole ? roleCard(st) : above + roleCard(st, 'strip') + below);

  /** Uma pessoa na grade. Com `action` é um botão; se não dá para escolher, `why` diz o motivo a quem tocar. */
  function tile(p, { action = '', on = false, why = '', mark, small = [], count = 0, off = false, cls = '' } = {}) {
    const tag = action ? 'button' : 'div';
    const attrs = action ? `data-action="${action}" data-id="${h(p.id)}" aria-pressed="${on}" ${why ? `data-why="${why}"` : ''} ${off ? 'disabled' : ''}` : '';
    const line = small.filter(Boolean).join(' ');
    return `
      <${tag} class="target ${cls}" ${attrs}>
        ${p === NOBODY ? '' : dot(p, '', mark)}<span class="t-name">${h(p.name)}${line ? `<small>${line}</small>` : ''}</span>${count ? `<b class="count">${count}</b>` : ''}
      </${tag}>`;
  }

  /** As pessoas em colunas: `c` num palco estreito, `w` num largo. Quem escolhe é o CSS. */
  function grid(tiles) {
    const n = tiles.length;
    const c = n > 10 ? 3 : 2;
    const w = n > 12 ? 4 : n === 3 || n > 4 ? 3 : 2;
    return `<div class="targets" style="--c:${c};--cr:${Math.ceil(n / c)};--w:${w};--wr:${Math.ceil(n / w)}">${tiles.join('')}</div>`;
  }

  /** Quem está na vila e quem já saiu, para quem só assiste. O fantasma vê também os papéis. */
  function villageGrid(st) {
    const people = st.players.filter((p) => p.playing).sort((a, b) => b.alive - a.alive);
    return grid(people.map((p) => {
      const { emoji, nome } = ROLES[p.role] || {};
      return tile(p, { mark: emoji, cls: p.alive ? '' : 'out', small: [nome, p.alive ? p.away && '(ausente)' : '(fora do jogo)'] });
    }));
  }

  // ---------- início e espera ----------

  function homeView() {
    return `
      <header class="hero">
        <p class="kicker">um cidade dorme de Natal</p>
        <h1 class="logo">Noite Feliz</h1>
        <p class="tagline">O Grinch está escondido na vila. Toda noite ele leva alguém do Natal; todo dia a vila vota em quem acha que é ele.</p>
      </header>
      ${resumeBox()}
      ${homeForm()}
      ${avatarBox()}
      <details class="howto">
        <summary>Como se joga</summary>
        <ol class="steps">
          <li>Todo mundo senta junto, cada um com o próprio celular na mesma sala. De 4 a 24 pessoas.</li>
          <li>Cada um vê seu papel em segredo. Os Grinches sabem quem são os outros Grinches.</li>
          <li><b>Noite:</b> todo mundo mexe no celular ao mesmo tempo (assim ninguém sabe quem tem poder). O Grinch escolhe quem leva; o Papai Noel protege; o Duende espia; a Mamãe Noel pode salvar ou dar carvão; o resto marca de quem desconfia.</li>
          <li><b>Dia:</b> o app conta o que aconteceu. A vila conversa, acusa, se defende, e vota. Quem tiver mais votos sai.</li>
          <li>A vila ganha quando não sobrar nenhum Grinch. Os Grinches ganham quando forem tantos quanto o resto. O Boneco de neve ganha sozinho se a vila votar nele.</li>
        </ol>
        <div class="roles-list">
          ${Object.entries(ROLES).map(([k, r]) => `<p>${roleTag(k)} ${r.resumo}</p>`).join('')}
        </div>
      </details>
      <a class="igoteca-link" href="https://igorcruzf.github.io/">Mais jogos na <b>Igoteca</b></a>`;
  }

  function setupView(st) {
    const s = st.setup || st.suggested;
    const n = st.players.filter((p) => !p.away).length;
    const host = isHost(st);
    let problem = '';
    try {
      G.rolesFor(n, s);
    } catch (e) {
      problem = e.message;
    }
    const toggle = (r) => {
      const label = `${ROLES[r].emoji} ${ROLES[r].nome}`;
      if (host) return `<button class="chip${s[r] ? ' on' : ''}" data-action="toggleRole" data-id="${r}" aria-pressed="${!!s[r]}">${label}</button>`;
      return s[r] ? `<span class="chip on">${label}</span>` : '';
    };
    return `
      <div class="block">
        <p class="section-title">Papéis ${st.setup ? '' : `<small>(sugeridos para ${n} pessoas)</small>`}</p>
        <div class="stepper">
          <span>${ROLES.grinch.emoji} Grinches</span>
          ${host ? '<button class="round" data-action="grinchCount" data-n="-1" aria-label="Menos um Grinch">−</button>' : ''}
          <b>${s.grinch}</b>
          ${host ? '<button class="round" data-action="grinchCount" data-n="1" aria-label="Mais um Grinch">+</button>' : ''}
        </div>
        <div class="chips">${G.SPECIALS.map(toggle).join('')}</div>
        <p class="hint">O resto da mesa é ${ROLES.crianca.emoji} Criança boazinha.</p>
        ${host ? `
          <label class="switch"><input type="checkbox" data-action="reveal" ${st.revealRoles ? 'checked' : ''}> Mostrar o papel de quem sai</label>
          ${st.setup ? '<button class="link" data-action="suggested">Voltar para a sugestão</button>' : ''}` : `<p class="hint">${st.revealRoles ? 'O papel de quem sai aparece para todos.' : 'O papel de quem sai fica em segredo.'}</p>`}
        ${problem && n >= G.MIN_PLAYERS ? `<p class="err">${problem}</p>` : ''}
      </div>`;
  }

  function lobbyView(st) {
    const missing = Math.max(0, st.minPlayers - st.players.filter((p) => !p.away).length);
    const host = byId(st, st.hostId);
    return `
      <section class="stage">
        <h2>Chame a vila</h2>
        <p class="lead">Quem for jogar entra pelo link ou digita o código. Se alguém fechar o app, é só abrir de novo: volta para a mesma sala, com o mesmo papel.</p>
        <div class="code-tiles" aria-label="Código da sala ${st.code.split('').join(' ')}">${st.code.split('').map((c) => `<span>${c}</span>`).join('')}</div>
        <div class="convite"><button class="btn btn-line" data-action="share">Convidar</button>${trocaBtn('btn btn-line')}</div>
        <div class="block">
          <p class="section-title">${plural(st.players.length, 'pessoa', 'pessoas')} na sala</p>
          <ul class="people">${st.players.map((p) => `<li>${dot(p, p.away ? 'off' : '')}<span>${h(p.name)}${p.id === st.hostId ? ' <small>organiza</small>' : ''}${p.away ? ' <small>ausente</small>' : ''}</span></li>`).join('')}</ul>
        </div>
        ${setupView(st)}
      </section>
      <footer class="dock">${isHost(st)
        ? `<button class="btn btn-go" data-action="start" ${missing ? 'disabled' : ''}>${missing ? `Falta${missing > 1 ? 'm' : ''} ${plural(missing, 'pessoa', 'pessoas')}` : 'Distribuir os papéis'}</button>`
        : wait(`Esperando ${h(host ? host.name : 'quem organiza')} começar…`)}</footer>`;
  }

  // ---------- papéis ----------

  const GHOST = 'Você é um fantasma do Natal passado: fique quietinho e veja tudo.';
  const WATCHER = 'Você chegou no meio. Acompanhe por aqui; na próxima partida você entra.';

  function rolesView(st) {
    const waiting = alivePlayers(st).filter((p) => !p.seen);
    const names = waiting.length > 3 ? plural(waiting.length, 'pessoa', 'pessoas') : list(waiting.map((p) => h(p.name)));
    const sleep = isHost(st) ? `<button class="link" data-action="sleep">Começar a noite sem esperar ${names}</button>` : '';
    if (!st.amAlive) return play({ title: 'Partida em andamento', lead: st.ghost ? GHOST : WATCHER, piece: villageGrid(st), dock: sleep });
    return play({
      title: 'Seu papel',
      lead: 'Veja escondido e não conte para ninguém.',
      piece: roleCard(st),
      dock: byId(st, st.me).seen
        ? wait(`Esperando ${plural(waiting.length, 'pessoa', 'pessoas')} ver o papel…`) + sleep
        : '<button class="btn btn-go" data-action="seen">Já vi. A vila pode dormir</button>',
    });
  }

  // ---------- noite ----------

  const DONE = 'Pronto. Até a vila acordar, mexa no celular como se estivesse pensando 😉';
  const OTHER = 'Escolha outra pessoa.';
  const NONE = 'Ninguém por enquanto'; // o botão de quem pode deixar sem marcar ninguém

  /** O que muda na tela da noite em cada papel. Quem não está aqui só marca de quem desconfia. */
  const TURNS = {
    grinch(st, { team, locked }) {
      const picked = (id) => team.filter((x) => x.pick === id && x.id !== st.me).map((x) => nameOf(st, x.id));
      return {
        done: locked ? DONE : 'Os Grinches ainda não marcaram a mesma pessoa.',
        why: (p) => (p.role === 'grinch' ? 'Grinch não ataca Grinch.' : ''),
        small(p) {
          if (p.role === 'grinch') return p.id === st.me ? '' : 'Grinch';
          const by = picked(p.id);
          return by.length > 1 ? `${by.length} marcaram` : by.length ? `${by[0]} marcou` : '';
        },
      };
    },
    noel(st, { lastProtected }) {
      return {
        why: (p) => (p.id === lastProtected ? 'Não dá para proteger a mesma pessoa duas noites seguidas.' : ''),
        small: (p) => (p.id === lastProtected ? 'já foi ontem' : ''),
      };
    },
    duende(st, { done }) {
      const peek = done && st.peeks[st.peeks.length - 1];
      return peek ? { final: true, done: `<b>${nameOf(st, peek.id)} ${peek.grinch ? 'é Grinch!</b> 😈' : 'não é Grinch.</b>'} Guarde isso com você. Espere a vila acordar.` } : {};
    },
    /** Tocar em quem foi atacado é o chocolate quente; em outra pessoa, o carvão. */
    mamae(st, { waiting, victim, used }, sel) {
      if (waiting) return { label: 'Espere um pouquinho', off: true, why: () => '' };
      const name = (id) => `<b>${id === st.me ? 'você' : nameOf(st, id)}</b>`;
      const left = used.cocoa && used.coal ? 'O chocolate quente e o carvão acabaram.'
        : used.cocoa ? 'O chocolate acabou. Dá para dar carvão a alguém.'
        : used.coal ? 'Toque no nome para salvar; o carvão acabou.'
        : 'Tocar no nome salva; em outro, dá carvão.';
      return {
        none: NONE,
        lead: !sel ? `Atacaram ${name(victim)}. ${left}`
          : sel === victim ? `Salvar ${name(sel)} com o chocolate quente? Só dá uma vez.`
          : `Dar carvão para ${name(sel)}, que sai ao amanhecer? Só dá uma vez.`,
        why(p) {
          if (p.id === victim) return used.cocoa ? 'Você já usou o chocolate quente.' : '';
          return p.id === st.me ? OTHER : used.coal ? 'Você já usou o carvão.' : '';
        },
        small: (p) => (p.id === victim ? 'foi o alvo' : ''),
      };
    },
  };

  /** O resultado da votação de ontem: encerrar a votação já faz anoitecer, e ele só aparece aqui. */
  function yesterdayView(st) {
    const r = st.dayResult;
    if (!r || st.nightNo < 2) return '';
    if (r.tie) return news(['Ontem deu empate na votação: ninguém saiu.']);
    if (!r.out) return news(['Ontem a vila decidiu não mandar ninguém embora.']);
    return news(st.deaths.filter((d) => d.day === st.dayNo && d.at !== 'night').map((d) => deathLine(st, d)));
  }

  /**
   * De longe, a noite é igual em todos os celulares: as mesmas pessoas na mesma ordem, a carta fechada no mesmo lugar
   * e um botão só, sempre aceso. Só o texto muda, e ninguém descobre um papel, nem quem já terminou, pelo desenho.
   * Por isso quem não pode ser escolhido não fica apagado: o motivo aparece se tocarem nele.
   */
  function nightView(st) {
    const people = alivePlayers(st);
    const top = progress(`Noite ${st.nightNo}`, people.filter((p) => p.done).length, people.length, 'prontos');
    const title = 'A vila dorme';
    const dawn = isHost(st) ? '<button class="link" data-action="dawn">Amanhecer agora (alguém travou)</button>' : '';
    if (!st.amAlive) return play({ top, title, lead: st.ghost ? GHOST : WATCHER, piece: yesterdayView(st) + villageGrid(st), dock: dawn });

    const done = st.mine.done && !S.redo;
    const sel = done ? st.mine.pick : S.sel;
    const turn = {
      action: st.myRole,
      lead: ROLES[st.myRole].noite,
      done: DONE,
      why: (p) => (p.id === st.me ? OTHER : ''),
      small: () => '',
      ...(TURNS[st.myRole] ? TURNS[st.myRole](st, st.mine, sel) : { action: 'suspect', none: NONE }),
    };
    const button = done
      ? { action: 'redo', label: turn.final ? 'Espere a vila acordar' : 'Mudar minha escolha', off: turn.final }
      : { action: turn.action, label: turn.label || (sel ? 'Confirmar' : turn.none || 'Escolha uma pessoa'), off: turn.off || !(sel || turn.none) };
    const tiles = people.map((p) => tile(p, { action: 'sel', on: p.id === sel, why: turn.why(p), small: [p.id === st.me && 'você', turn.small(p)] }));
    return play({
      top,
      title,
      lead: done ? turn.done : turn.lead,
      piece: withCard(st, yesterdayView(st), grid(tiles)),
      dock: `<button class="btn btn-go" data-action="${button.action}" ${button.off ? 'disabled' : ''}>${button.label}</button>${dawn}`,
    });
  }

  // ---------- rena e dia ----------

  function renaView(st) {
    const { id } = st.rena;
    const mine = id === st.me;
    const rena = byId(st, id);
    const picks = mine || (isHost(st) && (!rena || rena.away || !rena.online)); // sem conexão: quem organiza escolhe por ela
    return play({
      top: '<p class="progress"><span class="kicker">🦌 Coice da Rena</span></p>',
      title: mine ? 'Você saiu, mas não sozinha' : `${nameOf(st, id)} era a Rena!`,
      lead: mine ? 'Escolha quem leva o coice e sai do jogo junto com você.'
        : picks ? `${nameOf(st, id)} está sem conexão: combinem na mesa e escolha por ela.`
        : 'A Rena está escolhendo quem leva o coice…',
      piece: news(st.news.map((d) => deathLine(st, d))) + grid(alivePlayers(st).map((p) => tile(p, { action: picks && 'sel', on: p.id === S.sel }))),
      dock: picks ? `<button class="btn btn-go" data-action="coice" ${S.sel ? '' : 'disabled'}>Confirmar</button>` : '',
    });
  }

  function dayView(st) {
    const me = byId(st, st.me);
    const voters = alivePlayers(st);
    const { count } = tally(st);
    const { saved } = st.lastNight;
    const story = st.news.length
      ? [...st.news.map((d) => deathLine(st, d)), saved && 'E mais: o Grinch atacou outra pessoa, mas alguém salvou o Natal dela.'].filter(Boolean)
      : [saved ? 'O Grinch atacou, mas alguém salvou o Natal! Ninguém saiu.' : 'Noite tranquila: ninguém saiu.'];
    const suspects = st.suspicions.slice(0, 4).map((x) => `${nameOf(st, x.id)} (${x.votes})`);
    // ninguém vota em si mesmo: o nome continua na lista para a pessoa ver quem votou nela
    const tiles = [...voters, NOBODY].map((p) => tile(p, {
      action: st.amAlive && 'vote',
      on: me.vote === p.id,
      off: p.id === st.me,
      small: [p.id === st.me && 'você', list(voters.filter((v) => v.vote === p.id).map((v) => h(v.name)))],
      count: count[p.id],
      cls: p === NOBODY ? 'none' : '',
    }));
    return play({
      top: progress(`Dia ${st.dayNo}`, voters.filter((p) => p.vote).length, voters.length, 'votaram'),
      title: 'Bom dia, vila!',
      lead: st.amAlive ? 'Quem a vila manda embora?' : st.ghost ? 'Você está fora: só assiste (e não pode dar dica!).' : WATCHER,
      more: suspects.length ? `<p class="hint">Desconfianças da noite: ${suspects.join(', ')}</p>` : '',
      piece: st.amAlive ? withCard(st, news(story), grid(tiles)) : news(story) + grid(tiles),
      dock: isHost(st) ? '<button class="btn btn-go" data-action="closeVote">Encerrar votação</button>' : wait('Quem organiza encerra a votação quando a vila decidir.'),
    });
  }

  // ---------- fim ----------

  const WIN = {
    vila: 'A vila salvou o Natal! 🎄',
    grinch: 'O Grinch roubou o Natal! 😈',
    boneco: 'O Boneco de neve ganhou sozinho! ⛄',
  };

  /** Quando foi. Entre a noite e o dia seguinte (o coice da Rena, alguém que saiu), ainda conta como noite. */
  const when = (d) => (!d.night ? 'antes da noite 1' : d.at === 'night' || d.night > d.day ? `noite ${d.night}` : `dia ${d.day}`);

  function endView(st) {
    const won = st.winner && `
      <p class="kicker">Fim da partida</p>
      <h2 class="win win-${st.winner}">${WIN[st.winner]}</h2>
      ${st.myRole ? `<p class="lead">${ROLES[st.myRole].time === st.winner ? 'Você ganhou!' : 'Não foi dessa vez.'}</p>` : ''}`;
    return `
      <section class="stage">
        ${won || '<h2 class="win">Partida encerrada</h2>'}
        <ul class="people">${st.cast.map((p) => `<li class="${p.alive ? '' : 'out'}">${dot(p)}<span>${h(p.name)} ${roleTag(p.role)}${p.alive ? '' : ' <small>saiu</small>'}</span></li>`).join('')}</ul>
        ${st.deaths.length ? `<details class="howto"><summary>O que aconteceu</summary><ol class="steps">${st.deaths.map((d) => `<li><small>${when(d)}</small> ${deathLine(st, d)}</li>`).join('')}</ol></details>` : ''}
        <div class="convite">${trocaBtn('btn btn-line')}</div>
      </section>
      <footer class="dock">${isHost(st)
        ? '<div class="dock-row"><button class="btn btn-line" data-action="lobby">Mudar os papéis</button><button class="btn btn-go" data-action="start">Jogar de novo</button></div>'
        : wait('Quem organiza começa a próxima partida.')}</footer>`;
  }

  function gameView(st) {
    return { lobby: lobbyView, papeis: rolesView, night: nightView, rena: renaView, day: dayView, end: endView }[st.phase](st);
  }

  // ---------- redesenho ----------

  /** A partida andou: a carta volta a ficar virada para baixo e a escolha é zerada. */
  function forget(st, moved) {
    if (moved) Object.assign(S, fresh());
    // Para a Mamãe Noel, a noite começa quando os Grinches decidem, e recomeça se eles mudam de ideia: o que ela tinha
    // marcado não vale mais, e um toque que chega bem nessa hora não pode gastar o chocolate nem o carvão.
    const { victim = null } = st.mine;
    if (victim !== S.victim) {
      Object.assign(S, { victim, sel: null, redo: false });
      rest();
    }
    if (S.sel && !alivePlayers(st).some((p) => p.id === S.sel)) S.sel = null; // saiu da sala
  }

  // ---------- toques e campos ----------

  document.addEventListener('change', (e) => {
    if (e.target.dataset.action === 'reveal') act('setup', { setup: S.state.setup, revealRoles: e.target.checked });
  });

  const setupWith = (st, change) => act('setup', { setup: { ...(st.setup || st.suggested), ...change } });

  /** Confirma a ação da noite. Se as regras recusarem, a pessoa continua escolhendo. */
  function decide(type, data) {
    const { redo } = S;
    S.redo = false;
    if (!act(type, data)) S.redo = redo;
  }

  const actions = {
    // espera
    reveal() {}, // caixa de marcar: quem cuida é o `change`
    grinchCount(el, st) { setupWith(st, { grinch: Math.max(1, (st.setup || st.suggested).grinch + Number(el.dataset.n)) }); },
    toggleRole(el, st) { setupWith(st, { [el.dataset.id]: !(st.setup || st.suggested)[el.dataset.id] }); },
    suggested() { act('setup', { setup: null }); },
    start() { act('start', { noSelfVote: true }); },

    // papel
    flip() {
      if (resting() && !S.showRole) return; // a tela acabou de mudar, e o toque era para outra coisa. Esconder pode sempre
      S.showRole = !S.showRole;
      render();
    },
    seen() {
      S.showRole = false;
      act('seen');
    },
    async sleep() {
      if (await ask('Começar a noite sem esperar todo mundo ver o papel?', 'Começar')) act('sleep');
    },

    // noite
    sel(el, st) {
      if (el.dataset.why) return toast(el.dataset.why);
      if (st.mine.done && !S.redo) return; // já confirmou: antes de trocar, "Mudar minha escolha"
      S.sel = S.sel === el.dataset.id ? null : el.dataset.id;
      render();
    },
    grinch() { decide('grinch', { target: S.sel }); },
    noel() { decide('noel', { target: S.sel }); },
    duende() { decide('duende', { target: S.sel }); },
    suspect() { decide('suspect', { target: S.sel }); },
    mamae(el, st) { decide('mamae', S.sel === st.mine.victim ? { save: true, victim: S.sel } : { coal: S.sel }); },
    redo(el, st) {
      S.redo = true;
      S.sel = st.mine.pick;
      render();
    },
    async dawn() {
      if (await ask('Amanhecer agora? Quem ainda não escolheu fica sem agir esta noite.', 'Amanhecer')) act('dawn');
    },
    async coice(el, st) {
      const target = S.sel;
      if (await ask(`Dar o coice em ${byId(st, target).name}?`, 'Dar o coice')) act('coice', { target });
    },

    // dia
    vote(el, st) {
      const { id } = el.dataset;
      if (byId(st, st.me).vote === id) act('unvote');
      else act('vote', { target: id });
    },
    async closeVote(el, st) {
      const { leader } = tally(st);
      const result = !leader ? 'Está empatado (ou sem votos): ninguém sai hoje.'
        : leader === NOBODY.id ? 'A vila decidiu não mandar ninguém embora.'
        : `${byId(st, leader).name} sai do jogo.`;
      if (!(await ask(`Encerrar a votação? ${result}`, 'Encerrar'))) return;
      // votar não muda a fase: confere se o resultado anunciado na pergunta ainda é o mesmo
      if (tally(S.state).leader !== leader) return toast('Os votos mudaram enquanto você decidia. Confira e encerre de novo.');
      act('closeVote');
    },
  };

  start();
})();
