# Noite Feliz

Um cidade dorme de Natal para jogar junto, na mesma sala, cada um no seu celular. Não precisa de
narrador: o app conduz a noite e conta o que aconteceu de manhã.

Jogue em https://igorcruzf.github.io/noite-feliz/ — faz parte da [Igoteca](https://igorcruzf.github.io/).

## Papéis

| Papel | Lado | O que faz |
|---|---|---|
| 🧒 Criança boazinha | vila | Sem poder. De noite marca de quem desconfia (anônimo); de dia vota. |
| 😈 Grinch | Grinch | Toda noite os Grinches combinam e levam alguém. Ganham ao empatar em número com a vila. |
| 🎅 Papai Noel | vila | Protege uma pessoa por noite (pode ser ele mesmo), nunca a mesma duas noites seguidas. |
| 🧝 Duende | vila | Espia uma pessoa por noite e descobre se é Grinch. |
| 🤶 Mamãe Noel | vila | Vê quem o Grinch atacou. Uma vez no jogo salva (chocolate quente); uma vez dá carvão (a pessoa sai). |
| 🦌 Rena | vila | Quando sai do jogo, dá um coice em alguém, que sai junto. |
| ⛄ Boneco de neve | sozinho | Ganha se a vila votar nele de dia. |

Os papéis especiais entram sozinhos conforme o tamanho da mesa (dá para mudar no lobby): 4 pessoas
têm 1 Grinch e Papai Noel; a partir de 5 entra o Duende, 7 a Rena e o 2º Grinch, 8 a Mamãe Noel,
9 o Boneco de neve, 11 o 3º Grinch e 15 o 4º.

## Como funciona

- A sala usa a biblioteca de salas da Igoteca (`vendor/salas.js`, do repositório
  `academia_boardgame_backend`): a partida é um log de eventos que todo celular tem. Quem fecha a aba
  volta com o mesmo papel; quem organiza pode sair e o próximo assume; quem some vira ausente e a
  noite não espera por essa pessoa.
- De noite **todo mundo** mexe no celular ao mesmo tempo, então ninguém descobre papel olhando quem
  está tocando na tela.
- Toda ação leva o número da fase: um toque atrasado não cai na fase seguinte.
- Limite honesto: o papel de cada um está no armazenamento de todos os celulares (é como a sala
  funciona sem servidor). Quem abrir as ferramentas do navegador consegue espiar. É um jogo entre
  amigos; não é à prova de trapaça.

## Rodar e testar

```
npm start        # http://localhost:3000
npm test         # regras
```

Ponta a ponta (6 navegadores, retransmissor local): `node lib/e2e/noite-feliz.e2e.mjs ../noite-feliz`
no repositório do backend.
