// Noite Feliz — o guia que cada um abre no próprio celular, em qualquer momento da partida (botão "Ajuda" e aba "Mesa").
//
// É igual para todo mundo: fala do jogo, e nunca da partida nem do papel de alguém. Os textos ficam aqui, fáceis de editar à
// mão; os nomes, os desenhos e a sugestão de papéis vêm das regras (game.js). Quem desenha as abas é a Mesa da Igoteca.
(function (root) {
  'use strict';

  /** O que cada papel faz, para quem quer lembrar o papel dos outros. A carta secreta usa o `resumo`, do game.js. */
  const FAZ = {
    crianca: 'Não tem poder. De noite, marca de quem desconfia. De dia, conversa e vota.',
    noel: 'Toda noite, protege uma pessoa do Grinch. Pode ser ele mesmo, mas nunca a mesma pessoa duas noites seguidas.',
    duende: 'Toda noite, espia uma pessoa e descobre se ela é Grinch.',
    mamae: 'Toda noite, vê quem o Grinch atacou. Tem um chocolate quente, que salva essa pessoa, e um carvão, que tira alguém do jogo. Cada um só serve uma vez na partida.',
    rena: 'Quando sai do jogo, de noite ou de dia, dá um coice em alguém, e essa pessoa sai junto.',
    grinch: 'Toda noite, os Grinches escolhem juntos quem vai sair. Cada um sabe quem são os outros Grinches.',
    boneco: 'Quer que a vila vote nele. Se conseguir, ganha sozinho e a partida acaba ali.',
  };
  const LADOS = [
    ['Com a vila', ['crianca', 'noel', 'duende', 'mamae', 'rena']],
    ['Contra a vila', ['grinch']],
    ['Sozinho', ['boneco']],
  ];

  const PARTIDA = [
    ['De noite', [
      'Todo mundo mexe no celular ao mesmo tempo, com poder ou sem. Assim ninguém se entrega.',
      'Quem não tem poder marca de quem desconfia. De manhã a mesa vê os mais marcados, mas não quem marcou.',
      'Quando todos terminam, amanhece sozinho.',
    ]],
    ['De dia', [
      'O celular conta quem saiu durante a noite.',
      'A vila conversa, acusa e se defende. Cada um vota em quem quer mandar embora, ou em “Ninguém hoje”.',
      'Quem organiza encerra a votação, e o mais votado sai. Se der empate, ninguém sai.',
    ]],
  ];

  const DUVIDAS = [
    ['Quem saiu do jogo pode falar?', 'Não. Vira fantasma: vê o papel de todo mundo e fica quietinho até o fim.'],
    ['O Papai Noel protege do carvão?', 'Não, só do Grinch.'],
    ['A Mamãe Noel pode se salvar?', 'Pode, com o chocolate quente.'],
    ['E se os Grinches não se acertarem?', 'A noite espera até todos marcarem a mesma pessoa. Se quem organiza tocar em “Amanhecer agora”, sai quem tiver mais marcas, e no empate ninguém sai.'],
    ['Alguém travou a noite?', 'Quem organiza toca em “Amanhecer agora”. Quem não escolheu fica sem agir naquela noite.'],
    ['Dá para mudar o voto?', 'Dá, até a votação encerrar. Só não vale votar em si mesmo.'],
    ['Alguém foi embora no meio?', 'Essa pessoa sai do jogo também. Se era a Rena, não tem coice.'],
    ['Chegou gente no meio?', 'Quem chega assiste e joga na próxima partida.'],
  ];

  /** As partes do guia: [{ name, html }]. `G` é o NoiteFelizGame. */
  function guide(G) {
    const { ROLES, SPECIALS } = G;
    const peca = (emoji, nome, texto) => `<li><i aria-hidden="true">${emoji}</i><span><b>${nome}</b>${texto}</span></li>`;
    const papel = (k) => peca(ROLES[k].emoji, ROLES[k].nome, FAZ[k]);
    const lista = (linhas) => `<ul>${linhas.map((x) => `<li>${x}</li>`).join('')}</ul>`;

    // A sugestão para cada tamanho de mesa, juntando os tamanhos em que ela é a mesma.
    const mesas = [];
    for (let n = G.MIN_PLAYERS; n <= G.MAX_PLAYERS; n++) {
      const s = G.suggestSetup(n);
      const igual = JSON.stringify(s);
      const ultima = mesas[mesas.length - 1];
      if (ultima && ultima.igual === igual) ultima.ate = n;
      else mesas.push({ igual, de: n, ate: n, grinch: s.grinch, outros: SPECIALS.filter((r) => s[r]) });
    }
    const tamanho = ({ de, ate }) => (de === ate ? de : `${de} ${ate - de > 1 ? 'a' : 'ou'} ${ate}`);

    return [
      {
        name: 'Papéis',
        html: `${LADOS.map(([lado, papeis]) => `<h3>${lado}</h3><ul class="pecas">${papeis.map(papel).join('')}</ul>`).join('')}
          <h3>Quem entra em cada mesa</h3>
          <p>É a sugestão do jogo. Quem organiza pode mudar antes de começar, e o resto da mesa é ${ROLES.crianca.nome}.</p>
          <table>
            <tr><th>Pessoas</th><th>${ROLES.grinch.emoji} Grinches</th><th>Também entram</th></tr>
            ${mesas.map((m) => `<tr><td>${tamanho(m)}</td><td>${m.grinch}</td><td><span role="img" aria-label="${m.outros.map((r) => ROLES[r].nome).join(', ')}">${m.outros.map((r) => ROLES[r].emoji).join(' ')}</span></td></tr>`).join('')}
          </table>`,
      },
      {
        name: 'Noite e dia',
        html: `<h3>Quem ganha</h3>
          <ul class="pecas">
            ${peca('🎄', 'A vila', 'Quando não sobrar nenhum Grinch.')}
            ${peca(ROLES.grinch.emoji, 'Os Grinches', 'Quando forem tantos quanto o resto da mesa.')}
            ${peca(ROLES.boneco.emoji, 'O Boneco de neve', 'Se a vila votar para ele sair.')}
          </ul>
          ${PARTIDA.map(([quando, linhas]) => `<h3>${quando}</h3>${lista(linhas)}`).join('')}`,
      },
      {
        name: 'Dúvidas',
        html: `<dl>${DUVIDAS.map(([p, r]) => `<dt>${p}</dt><dd>${r}</dd>`).join('')}</dl>`,
      },
    ];
  }

  const api = { guide, FAZ };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NoiteFelizGuia = api;
})(typeof window !== 'undefined' ? window : globalThis);
