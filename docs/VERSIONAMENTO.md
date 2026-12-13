# Versionamento do Meu dinheiro

Regra definida pelo Diego em 13/12/2026. A versão tem três números: `A.B.C`
(ex.: 2.27.0).

- **Conserto** (correção de erro, ajuste pequeno): sobe o último número.
  Ex.: 2.27.0 → 2.27.1.
- **A cada 20 consertos**: sobe o número do meio e zera o último.
  Ex.: 2.27.19 + um conserto → 2.28.0.
- **Novidade** (funcionalidade nova): sobe o número do meio e zera o último.
  Ex.: 2.27.5 → 2.28.0.
- **A cada 15 no meio**: sobe o primeiro número e zera o resto.
  Ex.: 2.41.3 + uma novidade → 3.0.0. (O meio conta a partir do 27 atual:
  ao chegar em 42, a próxima subida do meio vira 3.0.0.)

## Como aplicar

Ao publicar qualquer mudança na `main`, atualizar a versão em todos os
lugares: `version.json` (campo `version` e uma nota nova no topo de
`notes`), `sw.js` (`APP_VERSION`) e `index.html` (meta `app-version`,
textos de versão e os `?v=` dos arquivos).

## Histórico da regra

- 13/12/2026: regra criada. Como a versão estava em 2.26.42 (último número
  já acima de 20), ela foi aplicada na hora: 2.26.42 → **2.27.0**.
