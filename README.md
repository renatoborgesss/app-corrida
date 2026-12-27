# Ritmo: treino intervalado

PWA para montar treinos de corrida, caminhada e tiro, com avisos por voz e bipe por cima da música.

- `core.js`: regras do treino (etapas, avisos, tempos). `app.js`: tela, som, trava. `sw.js`: uso sem internet.
- Rodar: `npm start` e abrir `http://localhost:8080`. Testar: `npm test`.
- Publicar: qualquer hospedagem estática com HTTPS. Não há build. Ao mudar arquivos, troque a versão em `sw.js` e no rodapé do `index.html`.

## Limites no iPhone

- Use o Safari. No teste do dono do app, os avisos não tocaram no Chrome do iPhone; a causa não foi identificada.
- Os avisos usam a sessão de áudio `ambient`, que se mistura ao Spotify. O iOS silencia essa sessão com a tela bloqueada ou no modo silencioso, por isso o app mantém a tela acesa (iOS 18.4 ou mais novo quando instalado).
- Um site não consegue saber se o iPhone está no modo silencioso. O teste de som mede se o app gerou o áudio.
- A trava vale só dentro do app. O botão lateral e o gesto de voltar à tela inicial continuam funcionando.
- Um web app não consegue baixar o volume do Spotify durante o aviso.

## Registro de treinos

Fica em `localStorage`, na chave `registros`, só no aparelho: `{ v: 1, items: [{ id, start, name, done, completed }] }`. `done` traz os segundos feitos por tipo de bloco. Treinos com menos de 1 minuto não entram.

## Créditos

Voz: modelo Piper `pt_BR-faber-medium` (base de voz CC0). Fonte: Barlow Condensed (OFL, licença em `fonts/`).
