// Noite Feliz — interface. Cada celular mostra a visão do seu jogador a partir da sala compartilhada.
(() => {
  'use strict';

  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const params = new URLSearchParams(location.search);
  const G = NoiteFelizGame;
  const ROLES = G.ROLES;

  const S = {
    room: null,
    state: null,
    joining: null,
    claim: null,
    drafts: { name: localStorage.getItem('noitefeliz:name') || '', code: (params.get('sala') || '').toUpperCase().slice(0, 4) },
    homeMode: params.get('sala') ? 'join' : 'create',
    homeError: '',
    screenKey: '',
    showRole: false, // carta do papel virada para cima
    sel: null, // alvo escolhido na tela (antes de confirmar)
    coal: false, // Mamãe Noel escolhendo para quem vai o carvão
    peopleOpen: false,
    lastNeed: false,
  };

  // ---------- util ----------

  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const initial = (name) => h((name || '?').trim().charAt(0).toUpperCase());
  const COLORS = ['#E5484D', '#30A46C', '#F5B93D', '#3E9BF5', '#E879C6', '#8E6CEF', '#F2894B', '#2CB8B0', '#C9A227', '#7FBF3F', '#D65DB1', '#5B8DEF'];
  function colorOf(id) {
    let x = 0;
    for (const ch of String(id)) x = (x * 31 + ch.charCodeAt(0)) | 0;
    return COLORS[Math.abs(x) % COLORS.length];
  }

  let toastTimer;
  function toast(msg) {
    $toast.textContent = msg;
    $toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $toast.classList.remove('show'), 2800);
  }

  const phaseKey = () => (S.state ? S.state.step : null);
  // Confirmação dentro da página: o confirm() nativo é bloqueado em alguns navegadores embutidos
  // (link aberto dentro de outro app) e a pergunta some sem a pessoa conseguir responder.
  // A resposta só vale para o momento da pergunta: se a partida andou enquanto a caixa estava
  // aberta, o "Sim" não faz nada (a ação sairia carimbada com a fase nova).
  // anyPhase: perguntas que não dependem da fase (sair, tirar alguém, coisas só deste celular).
  function ask(message, okLabel = 'Sim', { anyPhase = false } = {}) {
    const at = phaseKey();
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      if (typeof d.showModal !== 'function') return resolve(confirm(message)); // navegador sem <dialog>
      d.className = 'ask-dialog';
      d.innerHTML = '<p class="ask-msg"></p><div class="ask-actions"><button class="btn btn-ghost" type="button" value="no">Cancelar</button><button class="btn btn-go" type="button" value="yes"></button></div>';
      d.querySelector('.ask-msg').textContent = message;
      d.querySelector('[value=yes]').textContent = okLabel;
      d.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b) return d.close(b.value);
        const r = d.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        if (!inside) d.close('no'); // tocou fora da caixa
      });
      d.addEventListener('close', () => {
        d.remove();
        const yes = d.returnValue === 'yes';
        const moved = !anyPhase && phaseKey() !== at;
        if (yes && moved) toast('A partida andou enquanto você decidia. Confira e tente de novo.');
        resolve(yes && !moved);
      });
      document.body.append(d);
      d.showModal();
      d.querySelector('[value=no]').focus(); // Enter sem querer não confirma nada destrutivo
    });
  }

  const basePath = location.pathname.replace(/index\.html$/, '');
  const passaBtn = (id) => (window.Mesa ? Mesa.botaoPassa(id, 'kick-btn') : ''); // "Passar a organização", só para quem organiza
  const trocaBtn = (cls) => (window.Mesa ? Mesa.botao(cls) : ''); // "Trocar de jogo"
  const inviteUrl = (code) => `${location.origin}${basePath}?sala=${code}`;

  function act(type, data) {
    if (!S.room) return false;
    try {
      // toda ação diz de qual fase ela é (as regras recusam ação de uma fase que já passou)
      S.room.act(type, { step: S.state ? S.state.step : 0, ...data });
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }

  // ---------- sala ----------

  const GAME = G.definition();
  const RESUME_MS = 12 * 60 * 60 * 1000;

  function roomOptions() {
    // Testes locais: ?brokers=ws://localhost:3901/mqtt e ?away=5 (só em localhost).
    if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return {};
    const opts = {};
    if (params.get('brokers')) opts.brokers = params.get('brokers').split(',');
    if (params.get('away')) opts.awayAfterMs = Number(params.get('away')) * 1000;
    return opts;
  }

  function openRoom(code, joining) {
    closeRoom();
    const room = new Salas.Room(GAME, code, roomOptions());
    S.room = room;
    S.joining = joining || null;
    room.subscribe(onRoomChange);
    if (window.Mesa) Mesa.conecta(GAME.id, room, { convite: inviteUrl(room.code) });
    room.start().catch((e) => {
      if (S.room === room) goHome('', e.message);
    });
    const keep = ['brokers', 'away'].filter((k) => params.get(k)).map((k) => `&${k}=${encodeURIComponent(params.get(k))}`).join('');
    history.replaceState(null, '', `${basePath}?sala=${room.code}${keep}`);
    onRoomChange();
    return room;
  }

  function closeRoom() {
    if (window.Mesa) Mesa.desconecta();
    if (S.room) S.room.close();
    S.room = null;
    S.state = null;
    S.joining = null;
    S.claim = null;
    S.peopleOpen = false;
  }

  function goHome(code, error) {
    closeRoom();
    S.homeMode = code ? 'join' : 'create';
    S.drafts.code = code || '';
    S.homeError = error || '';
    history.replaceState(null, '', basePath);
    render();
  }

  function onRoomChange() {
    const room = S.room;
    if (!room || S.creating) return;
    const cur = room.current;
    if (!cur.player && S.joining) {
      if (cur.found === 'found') {
        const { name } = S.joining;
        S.joining = null;
        try {
          room.join(name);
          return;
        } catch (e) {
          if (e.code === 'name_taken' && e.player) S.claim = e.player;
          else return goHome(room.code, e.message);
        }
      } else if (cur.found === 'missing') {
        return goHome(room.code, 'Sala não encontrada. Confira o código.');
      }
    } else if (!cur.player && cur.removed) {
      return goHome('', cur.removed === 'kicked' ? 'A mesa votou para tirar você desta sala.' : 'Você saiu desta sala em outro aparelho.');
    } else if (!cur.player && !S.claim && cur.found === 'found') {
      return goHome(room.code, room.playerId ? 'Você não está mais nessa sala. Entre de novo.' : '');
    } else if (!cur.player && !S.claim && cur.found === 'missing') {
      return goHome('', 'Essa sala não existe mais. Crie uma nova.');
    }
    S.state = cur.player && cur.state ? { ...G.viewFor(cur.state, cur.me, cur.roster, (id) => room.isOnline(id)), code: room.code } : null;
    render();
  }

  function createRoom(name, code = Salas.newCode()) {
    const room = openRoom(code);
    S.creating = true;
    try {
      room.create(name, {});
    } finally {
      S.creating = false;
    }
    onRoomChange();
  }

  function lastRoom() {
    const r = Salas.recentRooms(GAME.id)[0];
    return r && r.playerId && Date.now() - r.at < RESUME_MS ? r : null;
  }

  // ---------- helpers ----------

  const byId = (st, id) => st.players.find((p) => p.id === id);
  const nameOf = (st, id) => { const p = byId(st, id) || (st.cast || []).find((x) => x.id === id); return h(p ? p.name : 'Alguém'); };
  const roleName = (r) => (r && ROLES[r] ? ROLES[r].nome : '');
  const alivePlayers = (st) => st.players.filter((p) => p.playing && p.alive);
  const isHost = (st) => st.me === st.hostId;

  const CAUSE = {
    grinch: (n) => `O Grinch levou ${n}`,
    carvao: (n) => `A Mamãe Noel deu carvão para ${n}`,
    rena: (n) => `A Rena deu um coice em ${n}`,
    voto: (n) => `A vila mandou ${n} embora`,
    saiu: (n) => `${n} saiu da sala`,
    mesa: (n) => `A mesa tirou ${n} da sala`,
  };
  function deathLine(st, d) {
    const n = `<b>${nameOf(st, d.id)}</b>`;
    const r = d.role ? ` <span class="tag tag-${ROLES[d.role].time}">${ROLES[d.role].emoji} ${roleName(d.role)}</span>` : '';
    return `<li>${(CAUSE[d.cause] || CAUSE.saiu)(n)}.${r}</li>`;
  }

  /** Este celular precisa agir agora? (vibra e marca o título) */
  function needsMe(st) {
    if (st.phase === 'rena') return !!st.rena && st.rena.id === st.me;
    if (!st.myRole || !st.amAlive) return false;
    if (st.phase === 'papeis') return !byId(st, st.me).seen;
    if (st.phase === 'night') return !st.mine.done && !(st.mine.waiting);
    if (st.phase === 'rena') return st.rena && st.rena.id === st.me;
    if (st.phase === 'day') return !byId(st, st.me).vote;
    return false;
  }

  // ---------- componentes ----------

  function dot(p, extra = '') {
    return `<span class="dot${extra}" style="--c:${colorOf(p.id)}">${initial(p.name)}</span>`;
  }

  function roleCard(st, opts = {}) {
    const r = ROLES[st.myRole];
    if (!r) return '';
    const partners = st.myRole === 'grinch' ? st.players.filter((p) => p.id !== st.me && p.role === 'grinch') : [];
    const peeks = st.peeks || [];
    const open = opts.open ?? S.showRole;
    return `
      <button class="role-card ${open ? 'open' : ''} team-${r.time}" data-action="flip" aria-pressed="${open}">
        <span class="role-back"><span class="snow" aria-hidden="true">❄</span><b>Seu papel</b><small>Toque para ver. Cubra a tela dos vizinhos.</small></span>
        <span class="role-front">
          <span class="role-emoji" aria-hidden="true">${r.emoji}</span>
          <b class="role-name">${h(r.nome)}</b>
          <span class="role-text">${h(r.resumo)}</span>
          ${partners.length ? `<span class="role-extra">Com você: ${partners.map((p) => `<b>${h(p.name)}</b>`).join(', ')}</span>` : ''}
          ${st.myRole === 'grinch' && !partners.length && opts.solo !== false ? '<span class="role-extra">Você é o único Grinch.</span>' : ''}
          ${peeks.length ? `<span class="role-extra">Espiadas: ${peeks.map((x) => `${nameOf(st, x.id)} ${x.grinch ? '<b class="bad">é Grinch</b>' : 'não é Grinch'}`).join(' · ')}</span>` : ''}
          <small class="role-hide">Toque para esconder</small>
        </span>
      </button>`;
  }

  /** Lista de alvos para escolher. */
  function targetList(st, { action, exclude = [], disabled = {}, picked = null, extra = '' }) {
    const list = alivePlayers(st).filter((p) => !exclude.includes(p.id));
    return `
      <div class="targets" role="radiogroup">
        ${list.map((p) => {
          const why = disabled[p.id];
          const on = (S.sel ?? picked) === p.id;
          return `<button class="target${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-action="sel" data-id="${h(p.id)}" ${why ? `disabled title="${h(why)}"` : ''}>
            ${dot(p)}<span class="t-name">${h(p.name)}${p.id === st.me ? ' <small>(você)</small>' : ''}${why ? `<small>${h(why)}</small>` : ''}${p.role === 'grinch' && st.myRole === 'grinch' ? '<small>Grinch</small>' : ''}</span>
          </button>`;
        }).join('')}
        ${extra}
      </div>
      <button class="btn btn-go btn-wide" data-action="${action}" ${S.sel ?? picked ? '' : 'disabled'}>Confirmar</button>`;
  }

  function nightProgress(st) {
    const list = st.nightProgress;
    const done = list.filter((x) => x.done).length;
    return `<p class="progress"><span class="bar"><i style="width:${list.length ? (100 * done) / list.length : 0}%"></i></span>${done} de ${list.length} prontos</p>`;
  }

  // ---------- telas ----------

  function resumeView() {
    const r = lastRoom();
    if (!r) return '';
    return `
      <div class="panel resume">
        <p>Você estava na sala <b>${h(r.code)}</b>${r.name ? ` como <b>${h(r.name)}</b>` : ''}.</p>
        <button class="btn btn-go btn-wide" type="button" data-action="resume" data-code="${h(r.code)}">Voltar para a sala</button>
      </div>`;
  }

  function claimView() {
    const p = S.claim;
    return `
      <section class="stage">
        <h2>Já tem ${h(p.name)} nessa sala</h2>
        <p class="lead">É você em outro celular (ou abriu o site de novo)? Dá para continuar de onde parou, com o mesmo papel.</p>
        <div class="split">
          <button class="btn btn-go btn-wide" data-action="claim">Sou eu, continuar como ${h(p.name)}</button>
          <button class="btn btn-ghost btn-wide" data-action="claimCancel">Não sou eu, usar outro nome</button>
        </div>
      </section>`;
  }

  function homeView() {
    const d = S.drafts;
    const join = S.homeMode === 'join';
    return `
      <header class="hero">
        <p class="kicker">um cidade dorme de Natal</p>
        <h1 class="logo">Noite Feliz</h1>
        <p class="tagline">O Grinch está escondido na vila. Toda noite ele leva alguém do Natal; todo dia a vila vota em quem acha que é ele.</p>
      </header>
      ${resumeView()}
      <form class="panel home-form" data-form="home" novalidate>
        <label class="field"><span>Seu nome</span>
          <input class="input" data-draft="name" maxlength="18" autocomplete="nickname" placeholder="Como te chamam?" enterkeyhint="go" value="${h(d.name)}">
        </label>
        ${join ? `
          <label class="field"><span>Código da sala</span>
            <input class="input input-code" data-draft="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD" enterkeyhint="go" value="${h(d.code)}">
          </label>` : ''}
        ${S.homeError ? `<p class="err" role="alert">${h(S.homeError)}</p>` : ''}
        <div class="split">
          ${join
            ? `<button class="btn btn-go btn-wide" type="submit">Entrar na sala</button>
               <button class="btn btn-ghost btn-wide" type="button" data-action="mode" data-mode="create">Criar uma sala nova</button>`
            : `<button class="btn btn-go btn-wide" type="submit">Criar sala</button>
               <button class="btn btn-ghost btn-wide" type="button" data-action="mode" data-mode="join">Entrar com código</button>`}
        </div>
      </form>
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
          ${Object.entries(ROLES).map(([k, r]) => `<p><span class="tag tag-${r.time}">${r.emoji} ${h(r.nome)}</span> ${h(r.resumo)}</p>`).join('')}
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
      const on = !!s[r];
      return host
        ? `<button class="chip${on ? ' on' : ''}" data-action="toggleRole" data-role="${r}" aria-pressed="${on}">${ROLES[r].emoji} ${h(ROLES[r].nome)}</button>`
        : on ? `<span class="chip on">${ROLES[r].emoji} ${h(ROLES[r].nome)}</span>` : '';
    };
    return `
      <div class="block">
        <p class="section-title">Papéis ${st.setup ? '' : '<small>(sugeridos para ' + n + ' pessoas)</small>'}</p>
        <div class="stepper">
          <span>${ROLES.grinch.emoji} Grinches</span>
          ${host ? `<button class="round" data-action="grinchCount" data-d="-1" aria-label="Menos um Grinch">−</button>` : ''}
          <b>${s.grinch}</b>
          ${host ? `<button class="round" data-action="grinchCount" data-d="1" aria-label="Mais um Grinch">+</button>` : ''}
        </div>
        <div class="chips">${G.SPECIALS.map(toggle).join('')}</div>
        <p class="hint">O resto da mesa é ${ROLES.crianca.emoji} Criança boazinha.</p>
        ${host ? `
          <label class="switch"><input type="checkbox" data-action="reveal" ${st.revealRoles ? 'checked' : ''}> Mostrar o papel de quem sai</label>
          ${st.setup ? '<button class="link" data-action="suggested">Voltar para a sugestão</button>' : ''}` : `<p class="hint">${st.revealRoles ? 'O papel de quem sai aparece para todos.' : 'O papel de quem sai fica em segredo.'}</p>`}
        ${problem && n >= G.MIN_PLAYERS ? `<p class="err">${h(problem)}</p>` : ''}
      </div>`;
  }

  function lobbyView(st) {
    const present = st.players.filter((p) => !p.away).length;
    const missing = Math.max(0, st.minPlayers - present);
    const host = byId(st, st.hostId);
    return `
      <section class="stage">
        <h2>Chame a vila</h2>
        <p class="lead">Quem for jogar entra pelo link ou digita o código. Se alguém fechar o app, é só abrir de novo: volta para a mesma sala, com o mesmo papel.</p>
        <div class="code-tiles" aria-label="Código da sala ${st.code.split('').join(' ')}">${st.code.split('').map((c) => `<span>${c}</span>`).join('')}</div>
        <div class="block convite"><button class="btn btn-line" data-action="share">Convidar</button>${trocaBtn('btn btn-line')}</div>
        <div class="block">
          <p class="section-title">${st.players.length} ${st.players.length === 1 ? 'pessoa' : 'pessoas'} na sala</p>
          <ul class="people">${st.players.map((p) => `<li>${dot(p, p.away ? ' off' : '')}<span>${h(p.name)}${p.id === st.hostId ? ' <small>organiza</small>' : ''}${p.away ? ' <small>ausente</small>' : ''}</span></li>`).join('')}</ul>
        </div>
        ${setupView(st)}
        ${isHost(st)
          ? `<button class="btn btn-go btn-wide" data-action="start" ${missing ? 'disabled' : ''}>${missing ? `Falta${missing > 1 ? 'm' : ''} ${missing} ${missing > 1 ? 'pessoas' : 'pessoa'}` : 'Distribuir os papéis'}</button>`
          : `<p class="wait">Esperando ${h(host ? host.name : 'quem organiza')} começar…</p>`}
      </section>`;
  }

  const notSeen = (st) => st.players.filter((p) => p.playing && !p.seen && !p.away);
  const sleepBtn = (st, waiting) => (isHost(st) && waiting.length ? `<button class="link" data-action="sleep">Começar a noite sem esperar ${waiting.map((p) => h(p.name)).join(', ')}</button>` : '');

  function spectatorView(st) {
    return `
      <section class="stage">
        <h2>Partida em andamento</h2>
        <p class="lead">Você chegou no meio. Acompanhe por aqui; na próxima partida você entra.</p>
        ${aliveView(st)}
        ${st.phase === 'papeis' ? sleepBtn(st, notSeen(st)) : ''}
      </section>`;
  }

  function aliveView(st) {
    const out = st.players.filter((p) => p.playing && !p.alive);
    return `
      <div class="block">
        <p class="section-title">Na vila (${alivePlayers(st).length})</p>
        <ul class="people">${alivePlayers(st).map((p) => `<li>${dot(p, p.away ? ' off' : '')}<span>${h(p.name)}${p.role && p.id !== st.me ? ` <small class="tag tag-${ROLES[p.role].time}">${ROLES[p.role].emoji} ${roleName(p.role)}</small>` : ''}${p.away ? ' <small>ausente</small>' : ''}</span></li>`).join('')}</ul>
        ${out.length ? `<p class="section-title">Fora do jogo</p>
        <ul class="people out">${out.map((p) => `<li>${dot(p, ' off')}<span>${h(p.name)}${p.role ? ` <small class="tag tag-${ROLES[p.role].time}">${ROLES[p.role].emoji} ${roleName(p.role)}</small>` : ''}</span></li>`).join('')}</ul>` : ''}
      </div>`;
  }

  function rolesView(st) {
    const me = byId(st, st.me);
    const waiting = notSeen(st);
    return `
      <section class="stage">
        <h2>Seu papel</h2>
        <p class="lead">Veja escondido e não conte para ninguém.</p>
        ${roleCard(st)}
        ${me.seen
          ? `<p class="wait">Esperando ${waiting.length} ${waiting.length === 1 ? 'pessoa' : 'pessoas'} ver o papel…</p>`
          : `<button class="btn btn-go btn-wide" data-action="seen">Já vi. A vila pode dormir</button>`}
        ${me.seen ? sleepBtn(st, waiting) : ''}
      </section>`;
  }

  function yesterdayView(st) {
    const r = st.dayResult;
    if (!r || st.nightNo < 2) return '';
    const lastDay = st.deaths.filter((d) => d.day === st.dayNo && d.at !== 'night');
    if (r.tie) return '<div class="news"><p>Ontem deu empate na votação: ninguém saiu.</p></div>';
    if (!r.out) return '<div class="news"><p>Ontem a vila decidiu não mandar ninguém embora.</p></div>';
    return `<div class="news"><ul>${lastDay.map((d) => deathLine(st, d)).join('')}</ul></div>`;
  }

  function nightAction(st) {
    const m = st.mine;
    const role = st.myRole;
    if (m.done && role !== 'duende' && !S.redo) {
      return `<div class="done-box"><p class="big">Pronto.</p><p>Espere a vila acordar. Continue mexendo no celular como se estivesse pensando 😉</p>
        ${role === 'grinch' && !m.locked ? '<p class="warn">Os Grinches ainda não marcaram a mesma pessoa.</p>' : ''}
        ${role === 'grinch' ? grinchTeam(st) : ''}
        ${role !== 'mamae' ? '<button class="link" data-action="redo">Mudar minha escolha</button>' : ''}
      </div>`;
    }
    switch (role) {
      case 'grinch':
        return `<p class="ask">${ROLES.grinch.noite}</p>${grinchTeam(st)}${targetList(st, { action: 'grinch', exclude: st.players.filter((p) => p.role === 'grinch').map((p) => p.id), picked: m.pick })}`;
      case 'noel':
        return `<p class="ask">${ROLES.noel.noite}</p>${targetList(st, { action: 'noel', picked: m.pick, disabled: m.lastProtected ? { [m.lastProtected]: 'protegido ontem' } : {} })}`;
      case 'duende': {
        if (m.done) {
          const last = st.peeks[st.peeks.length - 1];
          return `<div class="done-box peek ${last.grinch ? 'is-grinch' : ''}"><p class="big">${nameOf(st, last.id)} ${last.grinch ? 'É GRINCH! 😈' : 'não é Grinch.'}</p><p>Guarde isso com você. Espere a vila acordar.</p></div>`;
        }
        return `<p class="ask">${ROLES.duende.noite}</p>${targetList(st, { action: 'duende', exclude: [st.me] })}`;
      }
      case 'mamae': {
        if (m.waiting) return `<div class="done-box"><p class="big">Esperando o Grinch…</p><p>Assim que os Grinches decidirem, você vê quem foi atacado.</p></div>`;
        if (S.coal) {
          return `<p class="ask">Para quem vai o carvão? A pessoa sai do jogo ao amanhecer.</p>${targetList(st, { action: 'mamaeCoal', exclude: [st.me] })}<button class="link" data-action="coalCancel">Voltar</button>`;
        }
        return `
          <p class="ask">${m.victim ? `O Grinch atacou <b>${nameOf(st, m.victim)}</b>${m.victim === st.me ? ' (você!)' : ''}.` : 'O Grinch não atacou ninguém esta noite.'}</p>
          <div class="split">
            ${m.victim ? `<button class="btn btn-go btn-wide" data-action="mamaeSave" ${m.used.cocoa ? 'disabled' : ''}>☕ Salvar com chocolate quente${m.used.cocoa ? ' (já usou)' : ''}</button>` : ''}
            <button class="btn btn-line btn-wide" data-action="coal" ${m.used.coal ? 'disabled' : ''}>🪨 Dar carvão para alguém${m.used.coal ? ' (já usou)' : ''}</button>
            <button class="btn btn-ghost btn-wide" data-action="mamaeNone">Não fazer nada</button>
          </div>`;
      }
      default:
        return `<p class="ask">${ROLES[role].noite}</p>${targetList(st, { action: 'suspect', exclude: [st.me], extra: `<button class="target none${S.sel === 'ninguem' ? ' on' : ''}" data-action="sel" data-id="ninguem"><span class="t-name">Ninguém por enquanto</span></button>` })}`;
    }
  }

  function grinchTeam(st) {
    const team = st.mine.team || [];
    if (team.length < 2) return '';
    return `<ul class="team">${team.map((x) => `<li><b>${nameOf(st, x.id)}</b> → ${x.pick ? nameOf(st, x.pick) : '<i>escolhendo…</i>'}</li>`).join('')}</ul>`;
  }

  function nightView(st) {
    const host = isHost(st);
    let body;
    if (!st.myRole) body = spectatorView(st);
    else if (!st.amAlive) {
      body = `<p class="lead">Você é um fantasma do Natal passado: fique quietinho e veja tudo.</p>${aliveView(st)}`;
    } else {
      body = `${roleCard(st)}${nightAction(st)}`;
    }
    return `
      <section class="stage night">
        <p class="kicker">Noite ${st.nightNo}</p>
        <h2>A vila dorme</h2>
        ${yesterdayView(st)}
        ${body}
        ${nightProgress(st)}
        ${host ? `<button class="link small" data-action="dawn">Amanhecer agora (alguém travou)</button>` : ''}
      </section>`;
  }

  function renaView(st) {
    const r = st.rena;
    const mine = r.id === st.me;
    const host = isHost(st);
    const rp = byId(st, r.id);
    const away = !rp || rp.away || !rp.online;
    return `
      <section class="stage">
        <p class="kicker">🦌 Coice da Rena</p>
        <h2>${mine ? 'Você saiu, mas não sozinha' : `${nameOf(st, r.id)} era a Rena!`}</h2>
        ${st.news.length ? `<div class="news"><ul>${st.news.map((d) => deathLine(st, d)).join('')}</ul></div>` : ''}
        ${mine || (host && away)
          ? `<p class="ask">${mine ? 'Escolha quem leva o coice e sai do jogo junto com você.' : `${nameOf(st, r.id)} está sem conexão: combinem na mesa e escolha por ela.`}</p>${targetList(st, { action: 'coice' })}`
          : '<p class="wait">A Rena está escolhendo quem leva o coice…</p>'}
      </section>`;
  }

  function dayView(st) {
    const me = byId(st, st.me);
    const voters = alivePlayers(st);
    const count = {};
    for (const p of voters) if (p.vote) count[p.vote] = (count[p.vote] || 0) + 1;
    const voted = voters.filter((p) => p.vote).length;
    const news = st.news;
    const ln = st.lastNight;
    const story = news.length
      ? `<ul>${news.map((d) => deathLine(st, d)).join('')}</ul>${ln && ln.saved ? '<p>E mais: o Grinch atacou outra pessoa, mas alguém salvou o Natal dela.</p>' : ''}`
      : ln && ln.saved ? '<p>O Grinch atacou, mas alguém salvou o Natal! Ninguém saiu.</p>' : '<p>Noite tranquila: ninguém saiu.</p>';
    const canVote = st.myRole && st.amAlive;
    const sus = (st.suspicions || []).slice(0, 4);
    const leader = Object.entries(count).sort((a, b) => b[1] - a[1]);
    const tie = leader.length > 1 && leader[0][1] === leader[1][1];
    return `
      <section class="stage day">
        <p class="kicker">Dia ${st.dayNo}</p>
        <h2>Bom dia, vila!</h2>
        <div class="news">${story}</div>
        ${sus.length ? `<p class="hint">Desconfianças da noite: ${sus.map((x) => `${nameOf(st, x.id)} (${x.votes})`).join(', ')}</p>` : ''}
        ${!st.myRole ? spectatorView(st) : !st.amAlive ? '<p class="lead">Você está fora: só assiste (e não pode dar dica!).</p>' : ''}
        <p class="section-title">Quem a vila manda embora? <small>${voted} de ${voters.length} votaram</small></p>
        <div class="targets votes">
          ${voters.map((p) => {
            const on = me && me.vote === p.id;
            const who = voters.filter((v) => v.vote === p.id);
            // ninguém vota em si mesmo (o nome continua na lista para ver quem votou em você)
            return `<button class="target${on ? ' on' : ''}" data-action="vote" data-id="${h(p.id)}" ${canVote && p.id !== st.me ? '' : 'disabled'}>
              ${dot(p)}<span class="t-name">${h(p.name)}${p.id === st.me ? ' <small>(você)</small>' : ''}${who.length ? `<small>${who.map((v) => h(v.name)).join(', ')}</small>` : ''}</span>
              ${count[p.id] ? `<b class="count">${count[p.id]}</b>` : ''}
            </button>`;
          }).join('')}
          <button class="target none${me && me.vote === 'ninguem' ? ' on' : ''}" data-action="vote" data-id="ninguem" ${canVote ? '' : 'disabled'}><span class="t-name">Ninguém hoje${count.ninguem ? `<small>${voters.filter((v) => v.vote === 'ninguem').map((v) => h(v.name)).join(', ')}</small>` : ''}</span>${count.ninguem ? `<b class="count">${count.ninguem}</b>` : ''}</button>
        </div>
        ${isHost(st)
          ? `<button class="btn btn-go btn-wide" data-action="closeVote" data-tie="${tie}" data-leader="${leader.length ? h(leader[0][0]) : ''}">Encerrar votação</button>`
          : '<p class="wait">Quem organiza encerra a votação quando a vila decidir.</p>'}
        ${st.myRole && st.amAlive ? roleCard(st) : ''}
      </section>`;
  }

  const WIN = {
    vila: { t: 'A vila salvou o Natal! 🎄', c: 'vila' },
    grinch: { t: 'O Grinch roubou o Natal! 😈', c: 'grinch' },
    boneco: { t: 'O Boneco de neve ganhou sozinho! ⛄', c: 'boneco' },
  };

  function endView(st) {
    const w = WIN[st.winner] || WIN.vila;
    const players = st.cast || st.players.filter((p) => p.playing);
    const mine = st.myRole && (ROLES[st.myRole].time === st.winner);
    return `
      <section class="stage end">
        <p class="kicker">Fim da partida</p>
        <h2 class="win win-${w.c}">${w.t}</h2>
        ${st.myRole ? `<p class="lead">${mine ? 'Você ganhou!' : 'Não foi dessa vez.'}</p>` : ''}
        <ul class="people reveal">${players.map((p) => `<li class="${p.alive ? '' : 'out'}">${dot(p)}<span>${h(p.name)} <small class="tag tag-${ROLES[p.role].time}">${ROLES[p.role].emoji} ${roleName(p.role)}</small>${p.alive ? '' : ' <small>saiu</small>'}</span></li>`).join('')}</ul>
        ${st.deaths.length ? `<details class="howto"><summary>O que aconteceu</summary><ol class="steps">${st.deaths.map((d) => deathLine(st, d).replace(/^<li>/, `<li><small>${d.at === 'night' ? `noite ${d.night}` : `dia ${d.day}`}</small> `)).join('')}</ol></details>` : ''}
        ${isHost(st)
          ? `<div class="split"><button class="btn btn-go btn-wide" data-action="start">Jogar de novo</button><button class="btn btn-ghost btn-wide" data-action="lobby">Mudar os papéis</button></div>`
          : '<p class="wait">Quem organiza começa a próxima partida.</p>'}
        ${trocaBtn('btn btn-line btn-wide')}
      </section>`;
  }

  function gameView(st) {
    const offline = S.room && S.room.status !== 'online';
    let body = '';
    switch (st.phase) {
      case 'lobby': body = lobbyView(st); break;
      case 'papeis': body = st.myRole ? rolesView(st) : spectatorView(st); break;
      case 'night': body = nightView(st); break;
      case 'rena': body = renaView(st); break;
      case 'day': body = dayView(st); break;
      case 'end': body = endView(st); break;
    }
    return `
      <header class="topbar">
        <button class="roomchip" data-action="share" aria-label="Sala ${h(st.code)}. Tocar para enviar convite">Sala <b>${h(st.code)}</b></button>
        ${offline ? '<span class="conn">Reconectando…</span>' : ''}
        <span class="top-actions">
          <button class="leave" data-action="people" aria-expanded="${S.peopleOpen}">Pessoas</button>
          <button class="leave" data-action="leave">Sair</button>
        </span>
      </header>
      ${S.room && S.room.current.outdated ? '<div class="banner"><span>Este celular está com outra versão do jogo.</span> <button class="link" data-action="reload">Recarregar</button></div>' : ''}
      ${kickBanners(st)}
      ${body}
      ${S.peopleOpen ? peopleSheet(st) : ''}`;
  }

  // ---------- tirar alguém da mesa (votação da biblioteca) ----------

  function kickBanners(st) {
    if (!S.room) return '';
    return st.players
      .filter((p) => p.id !== st.me)
      .map((p) => ({ p, k: S.room.kickStatus(p.id) }))
      .filter(({ k }) => k.votes > 0 && !k.mine)
      .map(({ p, k }) => `<div class="banner"><span>Votação para tirar <b>${h(p.name)}</b> da sala: ${k.votes} de ${k.needed}.</span> <button class="link" data-action="kick" data-id="${h(p.id)}" data-vote="true">Votar também</button></div>`)
      .join('');
  }

  function peopleSheet(st) {
    const others = st.players.filter((p) => p.id !== st.me);
    const fresh = S.peopleFresh;
    S.peopleFresh = false;
    return `
      <div class="sheet-bg" data-action="peopleClose"></div>
      <section class="sheet${fresh ? ' fresh' : ''}" role="dialog" aria-label="Pessoas na sala">
        <h3>Pessoas na sala</h3>
        <p class="sheet-lead">Alguém foi embora de verdade ou o celular sumiu? A mesa vota: a pessoa sai da sala (e do jogo) com os votos de metade da mesa (pelo menos 2). Isso não é a votação do dia.</p>
        <ul class="kick-list">
          ${others.length ? others.map((p) => {
            const k = S.room.kickStatus(p.id);
            const status = [p.id === st.hostId ? 'organiza' : '', p.away ? 'ausente' : p.online ? '' : 'sem conexão'].filter(Boolean).join(', ');
            return `
              <li>
                ${dot(p)}
                <span class="kick-name">${h(p.name)}${status ? `<small>${status}</small>` : ''}${k.votes ? `<small>${k.votes} de ${k.needed} votos para sair</small>` : ''}</span>
                <button class="kick-btn${k.mine ? ' on' : ''}" data-action="kick" data-id="${h(p.id)}" data-vote="${!k.mine}">${k.mine ? 'Desfazer voto' : 'Votar para tirar'}</button>${passaBtn(p.id)}
              </li>`;
          }).join('') : '<li class="kick-empty">Só você por aqui.</li>'}
        </ul>
        <button class="btn btn-line" data-action="peopleClose">Fechar</button>
      </section>`;
  }

  // ---------- render ----------

  function render() {
    const st = S.state;
    const active = document.activeElement;
    const focusKey = active && active.dataset ? active.dataset.draft : null;
    const sel = focusKey ? [active.selectionStart, active.selectionEnd] : null;

    let key;
    let html;
    if (!S.room) {
      key = 'home';
      html = homeView();
    } else if (S.claim) {
      key = 'claim';
      html = claimView();
    } else if (!st) {
      key = 'loading';
      html = `<div class="loading"><p>${S.room.found === 'searching' ? 'Procurando a sala' : 'Entrando na sala'}<span class="dots" aria-hidden="true"></span></p><button class="btn btn-line" data-action="cancelSearch">Cancelar</button></div>`;
    } else {
      key = `${st.phase}:${st.step}`;
      if (key !== S.screenKey) {
        // fase nova: carta do papel volta a ficar virada para baixo e a escolha é zerada
        S.showRole = false;
        S.sel = null;
        S.coal = false;
        S.redo = false;
      }
      html = gameView(st);
    }
    const changed = key !== S.screenKey;
    S.screenKey = key;

    $app.innerHTML = html;
    document.body.dataset.phase = st ? st.phase : 'home';
    const stage = $app.querySelector('.stage, .hero');
    if (changed && stage) {
      stage.classList.add('enter');
      window.scrollTo({ top: 0 });
    }

    $app.querySelectorAll('[data-draft]').forEach((el) => {
      const k = el.dataset.draft;
      if (S.drafts[k] != null) el.value = S.drafts[k];
    });
    if (focusKey) {
      const el = $app.querySelector(`[data-draft="${focusKey}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        try { el.setSelectionRange(sel[0], sel[1]); } catch { /* ignore */ }
      }
    }

    if (st) {
      const need = needsMe(st);
      document.title = need ? '• Sua vez — Noite Feliz' : `Sala ${st.code} — Noite Feliz`;
      if (need && !S.lastNeed && navigator.vibrate) navigator.vibrate(40);
      S.lastNeed = need;
    } else {
      document.title = 'Noite Feliz';
    }
  }

  // ---------- eventos ----------

  document.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.draft;
    if (!k) return;
    if (k === 'code') {
      const v = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
      if (v !== e.target.value) e.target.value = v;
    }
    S.drafts[k] = e.target.value;
  });

  document.addEventListener('change', (e) => {
    if (e.target.dataset.action === 'reveal') act('setup', { setup: S.state.setup, revealRoles: e.target.checked });
  });

  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.form !== 'home') return;
    const name = (S.drafts.name || '').trim();
    if (!name) {
      S.homeError = 'Escreva seu nome para entrar.';
      render();
      $app.querySelector('[data-draft="name"]').focus();
      return;
    }
    localStorage.setItem('noitefeliz:name', name);
    try {
      if (S.homeMode === 'join') {
        const code = Salas.normalizeCode(S.drafts.code || '');
        if (code.length !== 4) throw new Error('O código tem 4 letras.');
        openRoom(code, { name });
      } else {
        createRoom(name);
      }
      S.homeError = '';
    } catch (err) {
      closeRoom();
      S.homeError = err.message;
    }
    render();
  });

  function setupWith(change) {
    const st = S.state;
    const s = { ...(st.setup || st.suggested), ...change };
    act('setup', { setup: s });
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const a = el.dataset.action;
    if (a === 'reveal') return; // checkbox: tratado no change
    const st = S.state;
    const target = () => S.sel;
    switch (a) {
      case 'mode':
        S.homeMode = el.dataset.mode;
        S.homeError = '';
        render();
        if (S.homeMode === 'join') $app.querySelector('[data-draft="code"]').focus();
        break;
      case 'share': {
        if (window.Mesa && Mesa.convite()) return;
        const url = inviteUrl(st.code);
        if (navigator.share) {
          try { await navigator.share({ title: 'Noite Feliz', text: `Bora jogar? Sala ${st.code}`, url }); return; } catch { /* cancelado */ }
        }
        try {
          await navigator.clipboard.writeText(url);
          toast('Link do convite copiado.');
        } catch {
          toast(url);
        }
        break;
      }
      case 'leave': {
        const playing = st && st.myRole && st.amAlive && !['lobby', 'end'].includes(st.phase);
        if (!(await ask(playing ? 'Sair da sala? Você sai do jogo e seu papel aparece para todos.' : 'Sair desta sala?', 'Sim', { anyPhase: true }))) return;
        const room = S.room;
        S.room = null;
        try { room.leave(); } catch { /* já tinha saído */ }
        room.close();
        goHome();
        break;
      }
      case 'people':
        S.peopleOpen = !S.peopleOpen;
        S.peopleFresh = S.peopleOpen;
        render();
        break;
      case 'peopleClose':
        S.peopleOpen = false;
        render();
        break;
      case 'kick': {
        const p = byId(st, el.dataset.id);
        if (!p) return;
        const yes = el.dataset.vote === 'true';
        if (yes && !(await ask(`Votar para tirar ${p.name} da sala?`, 'Sim', { anyPhase: true }))) return;
        try {
          if (S.room.voteKick(p.id, yes)) toast(`${p.name} saiu da sala.`);
        } catch (err) {
          toast(err.message);
        }
        break;
      }
      case 'cancelSearch':
        goHome(S.room ? S.room.code : '');
        break;
      case 'reload':
        location.reload();
        break;
      case 'resume':
        openRoom(el.dataset.code);
        break;
      case 'claim':
        try {
          S.room.claim(S.claim.id);
          S.claim = null;
          onRoomChange();
        } catch (err) {
          goHome(S.room.code, err.message);
        }
        break;
      case 'claimCancel':
        goHome(S.room.code, 'Escolha outro nome para entrar.');
        break;

      // lobby
      case 'grinchCount':
        setupWith({ grinch: Math.max(1, (st.setup || st.suggested).grinch + Number(el.dataset.d)) });
        break;
      case 'toggleRole': {
        const r = el.dataset.role;
        setupWith({ [r]: !(st.setup || st.suggested)[r] });
        break;
      }
      case 'suggested':
        act('setup', { setup: null });
        break;
      case 'start':
        if (st.phase === 'end' || st.phase === 'lobby') act('start', { noSelfVote: true });
        break;

      // papel
      case 'flip':
        S.showRole = !S.showRole;
        render();
        break;
      case 'seen':
        S.showRole = false;
        act('seen');
        break;
      case 'sleep':
        if (await ask('Começar a noite sem esperar todo mundo ver o papel?')) act('sleep');
        break;

      // noite
      case 'sel':
        S.sel = el.dataset.id;
        render();
        break;
      case 'grinch':
      case 'noel':
      case 'duende':
        if (target() && act(a, { target: target() })) S.redo = false;
        render();
        break;
      case 'suspect':
        if (target() && act('suspect', { target: target() === 'ninguem' ? null : target() })) S.redo = false;
        render();
        break;
      case 'redo':
        // refazer: as regras aceitam uma nova escolha por cima da antiga (menos o Duende)
        S.sel = null;
        S.redo = true;
        render();
        break;
      case 'mamaeSave':
        if (await ask(`Usar o chocolate quente para salvar ${byId(st, st.mine.victim).name}? Só dá uma vez no jogo.`)) act('mamae', { save: true });
        break;
      case 'coal':
        S.coal = true;
        S.sel = null;
        render();
        break;
      case 'coalCancel':
        S.coal = false;
        render();
        break;
      case 'mamaeCoal': {
        const p = byId(st, target());
        if (p && await ask(`Dar carvão para ${p.name}? A pessoa sai do jogo ao amanhecer. Só dá uma vez.`)) {
          S.coal = false;
          act('mamae', { coal: p.id });
        }
        break;
      }
      case 'mamaeNone':
        act('mamae', {});
        break;
      case 'dawn':
        if (await ask('Amanhecer agora? Quem ainda não escolheu fica sem agir esta noite.')) act('dawn');
        break;
      case 'coice':
        if (target() && await ask(`Dar o coice em ${byId(st, target()).name}?`)) act('coice', { target: target() });
        break;

      // dia
      case 'vote': {
        const me = byId(st, st.me);
        if (me && me.vote === el.dataset.id) act('unvote');
        else act('vote', { target: el.dataset.id });
        break;
      }
      case 'closeVote': {
        const leader = el.dataset.leader;
        const msg = el.dataset.tie === 'true' || !leader
          ? 'Encerrar a votação? Está empatado (ou sem votos): ninguém sai hoje.'
          : leader === 'ninguem' ? 'Encerrar a votação? A vila decidiu não mandar ninguém embora.' : `Encerrar a votação? ${byId(st, leader) ? byId(st, leader).name : 'A pessoa mais votada'} sai do jogo.`;
        if (!(await ask(msg))) break;
        // votar não muda a fase: confere se o resultado anunciado na pergunta ainda é o mesmo
        const now = document.querySelector('[data-action=closeVote]');
        // no empate ninguém sai: trocar voto entre os empatados não muda o resultado
        const same = now && now.dataset.tie === el.dataset.tie && (el.dataset.tie === 'true' || now.dataset.leader === el.dataset.leader);
        if (!same) {
          toast('Os votos mudaram enquanto você decidia. Confira e encerre de novo.');
          break;
        }
        act('closeVote');
        break;
      }
      case 'lobby':
        act('lobby');
        break;
      default:
        act(a);
    }
  });

  // Mantém a tela acesa durante a partida.
  let wakeLock = null;
  async function keepAwake() {
    if (!S.state || wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch { /* sem permissão */ }
  }
  document.addEventListener('visibilitychange', keepAwake);
  document.addEventListener('pointerdown', keepAwake);

  // ---------- início ----------

  const urlCode = Salas.normalizeCode(params.get('sala') || '');
  if (urlCode && Salas.recentRooms(GAME.id).some((r) => r.code === urlCode && r.playerId)) openRoom(urlCode);
  // Senão, a turma pode ter vindo de outro jogo da Igoteca: entra direto na sala nova (mesa.js).
  else if (!window.Mesa || !Mesa.recebe(GAME.id, {
    cria: (nome, code) => createRoom(nome, code),
    entra: (nome, code) => openRoom(code, { name: nome }),
    erro: goHome,
  })) render();
})();
