# Ritmo: treino intervalado

PWA para montar treinos de corrida, caminhada e tiro, com avisos por voz e bipe por cima da música.

- `core.js`: regras do treino (etapas, avisos, tempos) e modelos prontos (`MODELS`). `app.js`: tela, som, trava. `gps.js`: distância e ritmo. `tracks.js`: rotas no aparelho. `sw.js`: uso sem internet.
- Rodar: `npm start` e abrir `http://localhost:8080`. Testar: `npm test`.
- Publicar: qualquer hospedagem estática com HTTPS. Não há build. Ao mudar arquivos, troque a versão em `sw.js` e na tela Ajustes do `index.html`.

## Limites no iPhone

- Use o Safari. No teste do dono do app, os avisos não tocaram no Chrome do iPhone; a causa não foi identificada.
- Os avisos usam a sessão de áudio `ambient`, que se mistura ao Spotify. O iOS silencia essa sessão com a tela bloqueada ou no modo silencioso, por isso o app mantém a tela acesa (iOS 18.4 ou mais novo quando instalado).
- Um site não consegue saber se o iPhone está no modo silencioso. O teste de som mede se o app gerou o áudio.
- A trava vale só dentro do app. O botão lateral e o gesto de voltar à tela inicial continuam funcionando.
- Um web app não consegue baixar o volume do Spotify durante o aviso.

## Registro de treinos

Fica primeiro em `localStorage`, na chave `registros`, e vai para a conta de quem entrou com Google. Formato: `{ v: 1, items: [{ id, start, name, done, completed, gps? }] }`. `done` traz os segundos feitos por tipo de bloco. Treinos com menos de 1 minuto não entram.

`gps` é o resumo `{ m, moving, by }`: metros, segundos em movimento e, por tipo de bloco, metros e segundos. Os limites de `core.js` e de `firestore.rules` precisam ser iguais.

## Fim do treino

Quando os blocos acabam, o app avisa e entra em tempo extra: cronômetro, distância e ritmo seguem até a pessoa tocar em Finalizar. O tempo extra conta como o tipo do último bloco. Se o app fechar antes disso, a lista oferece finalizar com o tempo até a última vez em que ele esteve aberto.

## GPS e rotas

- O navegador só entrega posição com o app visível. Com a tela bloqueada ou em outro app, a distância para e a rota abre um trecho novo.
- São descartadas posições com precisão pior que 25 m e saltos acima de 12 m/s. Movimento abaixo de 5 m é tratado como tremor.
- A rota é gravada no IndexedDB do aparelho (banco `ritmo`) e depois enviada para a conta. Nunca vai para o repositório. A cópia de segurança em arquivo inclui as rotas.
- Apagar um treino apaga a rota dele.

## Conta (Firebase)

Tudo é gravado primeiro no aparelho, para funcionar sem internet, e enviado para a conta em seguida. Cada pessoa só acessa `users/{uid}`:

| Caminho | Conteúdo |
| --- | --- |
| `runs/{id}` | treino registrado |
| `runs/{id}/route/gps` | rota em texto compacto (`packPoints`, em `gps.js`) |
| `workouts/{id}` | treino montado, com posição na lista e hora da última mudança |
| `settings/app` | ajustes |

- Treino montado ou ajuste mudado em dois aparelhos: vale a mudança mais recente (`applyWorkouts`, em `core.js`).
- O treino em andamento fica só no aparelho até ser finalizado.
- Treinos de exemplo só vão para a conta se ela estiver vazia.

- Projeto `app-corrida-52117`, plano Spark (sem cobrança), banco em São Paulo.
- `cloud.js` tem a configuração web, que é pública por natureza. A proteção está em `firestore.rules`; mudou o arquivo, publique as regras no console, sempre antes de publicar o app.
- `firebase.js` é o SDK empacotado, para funcionar sem CDN: `npx esbuild tools/firebase-entry.js --bundle --minify --format=esm --target=safari16 --legal-comments=eof --outfile=firebase.js`, com `firebase@13.5.1` instalado.

## Créditos

Voz: modelo Piper `pt_BR-faber-medium` (base de voz CC0). Fonte: Archivo (OFL, licença em `fonts/`).
