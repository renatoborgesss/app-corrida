# Running 67: treino intervalado

PWA para montar treinos de corrida, caminhada e tiro, com avisos por voz e bipe por cima da música.

- `core.js`: regras do treino (etapas, avisos, tempos) e modelos prontos (`MODELS`). `app.js`: tela, som, trava. `gps.js`: distância e ritmo. `tracks.js`: rotas no aparelho. `map.js`: desenho da rota e GPX. `programs.js`: programas de semanas e modelos (`PROGRAMS`). `plans.js`: planos por objetivo (`GOALS`), datas e ajustes depois de uma parada. `calendar.js`: o que há em cada dia e a conta do mês. `sw.js`: uso sem internet.
- Rodar: `npm start` e abrir `http://localhost:8080`. Testar: `npm test`.
- Publicar: qualquer hospedagem estática com HTTPS. Não há build. Ao mudar arquivos, troque a versão em `sw.js` e na tela Ajustes do `index.html`.

## Limites no iPhone

- Use o Safari. No teste do dono do app, os avisos não tocaram no Chrome do iPhone; a causa não foi identificada.
- Os avisos usam a sessão de áudio `ambient`, que se mistura ao Spotify. O iOS silencia essa sessão com a tela bloqueada ou no modo silencioso, por isso o app mantém a tela acesa (iOS 18.4 ou mais novo quando instalado).
- Um site não consegue saber se o iPhone está no modo silencioso. O teste de som mede se o app gerou o áudio.
- A trava vale só dentro do app. O botão lateral e o gesto de voltar à tela inicial continuam funcionando.
- Um web app não consegue baixar o volume do Spotify durante o aviso.

## Registro de treinos

Fica primeiro em `localStorage`, na chave `registros`, e vai para a conta de quem entrou com Google. Formato: `{ v: 1, items: [{ id, start, name, done, completed, gps?, tag?, manual?, m? }] }`. `done` traz os segundos feitos por tipo de bloco. Treinos com menos de 1 minuto não entram.

`gps` é o resumo `{ m, moving, by }`: metros, segundos em movimento e, por tipo de bloco, metros e segundos. Os limites de `core.js` e de `firestore.rules` precisam ser iguais.

`tag` é `plano` ou `extra`. Só existe se havia um plano em andamento no dia, e treinos antigos continuam sem ela. `manual` marca o treino anotado à mão, e `m` são os metros informados nele. `dirty` existe só no aparelho: etiqueta mudada que ainda vai subir. Se um extra cai num dia com treino do plano, a tela Treinos pergunta se ele conta. Extra de 45 minutos ou mais na véspera de um treino do plano faz o app sugerir descanso (`restAdvice`, em `plans.js`).

Treino do plano com o dia vencido e sem marca de feito aparece como Não feito (`isMissed`). Dias de plano pausado não contam: ao retomar, eles recebem `away`. Marcar depois grava o meio-dia do dia previsto (`markTime`).

Corrida livre é um treino com `free: true` e um bloco aberto (`OPEN`): só começa e finaliza.

## Fim do treino

Quando os blocos acabam, o app avisa e entra em tempo extra: cronômetro, distância e ritmo seguem até a pessoa tocar em Finalizar. O tempo extra conta como o tipo do último bloco. Se o app fechar antes disso, a lista oferece finalizar com o tempo até a última vez em que ele esteve aberto.

## GPS e rotas

- O navegador só entrega posição com o app visível. Com a tela bloqueada ou em outro app, a distância para e a rota abre um trecho novo.
- São descartadas posições com precisão pior que 25 m e saltos acima de 12 m/s. Movimento abaixo de 5 m é tratado como tremor.
- A rota é gravada no IndexedDB do aparelho (banco `ritmo`) e depois enviada para a conta. Nunca vai para o repositório. A cópia de segurança em arquivo inclui as rotas.
- O app se chamava Ritmo. O nome antigo continua no banco do aparelho, no prefixo do cache e na marca da cópia (`app: 'ritmo'`): trocar perderia rotas e recusaria cópias antigas.
- Apagar um treino apaga a rota dele.
- O mapa é desenhado pelo app. No Registro, cada corrida com rota mostra o mapa direto na lista, com a rota em vermelho. As ruas só são buscadas depois que a pessoa toca em Mostrar ruas, em `tile.openstreetmap.org`, sem chave. O serviço recebe a região vista e o endereço de internet. A [política de uso](https://operations.osmfoundation.org/policies/tiles/) exige o crédito visível e proíbe guardar o mapa para uso sem internet, por isso `sw.js` não guarda os quadros. Também proíbe buscar o que não está à vista: cada mapa só é desenhado quando entra na tela.
- O GPX traz um `trkseg` por trecho. Em corridas da versão 10 ou anterior trazidas da conta, a hora pode ter alguns segundos de diferença.

## Agenda e programas

- A agenda (`days`, em `settings/app`) liga cada dia da semana a um treino montado ou ao valor `programa`, que pede o próximo treino do programa seguido.
- O próximo treino é o primeiro ainda não feito: faltar um dia não pula nada. Finalizar um treino do programa marca ele como feito; encerrar antes do fim não marca.

## Semana e calendário

- A faixa da semana e o calendário usam a mesma lista por dia (`byDay`) e os mesmos símbolos: círculo cheio falta, visto feito, X não feito, + fora do plano, círculo vazado agenda. Tocar em um dia da faixa abre o calendário nele.
- O treino do plano conta uma vez, no dia marcado. Se foi corrido em outro dia, a corrida aparece também no dia dela, sem contar de novo. Corridas fora do plano ficam fora do total.
- O calendário não grava nada: é montado com os planos e o Registro. Deslizar a faixa troca a semana, menos a partir das bordas, onde o gesto é do Safari.

## Treino por distância

Um treino com um único bloco `{ type: 'correr', m }` dura até o GPS somar os metros (`metersOf('correr')`): aquecimento e caminhada final não contam. Durante o treino o bloco fica aberto; ao completar, `took` guarda os segundos que ele levou e o resto do treino passa a ter hora certa. Sem GPS, a pessoa pode fazer o bloco pelo tempo estimado com o ritmo dela nos últimos 30 dias. O app avisa cada quilômetro, a metade e os últimos 500 m.

## Planos por objetivo

- Um plano é um programa com o mapa `plan` (`goal`, `days`, `long`, `start`, `base`, `paused?`, `ended?`) e, em cada treino, `day`, `kind` e `skip?`. Só um fica ativo: o seguido em `settings/app`.
- O treino longo sobe no máximo 10% sobre o maior dos últimos 30 dias, com uma semana leve a cada quatro. Só o dia do objetivo passa disso. O treino do dia é conferido de novo com o Registro na hora de começar (`safeItem`).
- Faltou até 6 dias: passa para um dia livre da semana ou segue sem ele. De 7 a 13 dias: uma semana de volta a 70%. De 14 a 28: duas semanas, a 50% e 75%. Mais que isso: refaz o plano pelo que a pessoa corre hoje. A data final anda o necessário.
- Editar um treino vale só para aquele dia: o treino guarda em `orig` o que o plano previa. Ao mudar os dias ou voltar de uma parada, o plano é refeito pelo `orig`, e a edição vai junto (`carry`). Refazer o plano do zero, depois de mais de 28 dias, começa sem edições.
- Versões anteriores à 14 ignoram os planos e os treinos por distância que estão na conta.

## Conta (Firebase)

Tudo é gravado primeiro no aparelho, para funcionar sem internet, e enviado para a conta em seguida. Cada pessoa só acessa `users/{uid}`:

| Caminho | Conteúdo |
| --- | --- |
| `runs/{id}` | treino registrado |
| `runs/{id}/route/gps` | rota em texto compacto (`packPoints`, em `gps.js`) |
| `workouts/{id}` | treino montado, com posição na lista e hora da última mudança |
| `programs/{id}` | programa de semanas ou plano, com os treinos feitos |
| `settings/app` | ajustes, agenda e programa seguido |

- Treino montado ou ajuste mudado em dois aparelhos: vale a mudança mais recente (`applyWorkouts`, em `core.js`).
- O treino em andamento fica só no aparelho até ser finalizado.
- Treinos de exemplo só vão para a conta se ela estiver vazia.

- Projeto `app-corrida-52117`, plano Spark (sem cobrança), banco em São Paulo.
- `cloud.js` tem a configuração web, que é pública por natureza. A proteção está em `firestore.rules`; mudou o arquivo, publique as regras no console, sempre antes de publicar o app.
- `firebase.js` é o SDK empacotado, para funcionar sem CDN: `npx esbuild tools/firebase-entry.js --bundle --minify --format=esm --target=safari16 --legal-comments=eof --outfile=firebase.js`, com `firebase@13.5.1` instalado.

## Créditos

Voz: modelo Piper `pt_BR-faber-medium` (base de voz CC0). Letra: a do próprio aparelho.
