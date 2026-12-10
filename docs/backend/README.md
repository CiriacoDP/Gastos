# Backend Google Apps Script — Offline First

Arquivos extraídos do código-fonte fornecido na conversa. Code.gs, categorias.gs e documentos.gs incluem as alterações propostas para UUID e idempotência.

## Atualizar no Apps Script

Copie cada arquivo para o projeto vinculado à planilha, substituindo o conteúdo do arquivo de mesmo nome:
- appsscript.json
- Code.gs
- categorias.gs
- documentos.gs
- Backup.gs

## O que mudou

- As colunas mensais ID e Versão foram adicionadas a MONTHLY_HEADERS; a revisão é incrementada em cada gravação do aplicativo.
- readSheet_ devolve o ID persistido; registros antigos sem ID continuam usando o formato legado linha@aba.
- Novos lançamentos recebem UUID antes do envio e o backend grava esse UUID na coluna ID.
- save_ reconhece reenvios de criação pelo mesmo UUID sem inserir uma segunda linha.
- Edições existentes exigem expectedFingerprint e expectedRevision. O backend compara o conteúdo e a revisão monotônica dentro do ScriptLock; isso detecta inclusive alterações que depois voltaram aos valores originais (caso ABA). Se outra pessoa editou ou removeu o lançamento, responde com conflict=true e não grava a versão antiga.
- togglePaid_ exige expectedPaid e expectedRevision. Se o estado atual já for igual ao desejado, trata o reenvio como idempotente; caso contrário, exige a revisão original e rejeita operações obsoletas.
- Exclusões offline exigem `expectedDeleteFingerprint` e `expectedRevision`. Para UUID, o backend confere conteúdo e revisão do registro localizado pelo ID persistente antes de apagar.
- Para registros legados `linha@aba`, a exclusão procura uma única correspondência pelo conteúdo na aba original; se houver divergência ou duplicidade, retorna conflito em vez de apagar uma linha possivelmente incorreta.
- Exclusões antigas da Outbox sem fotografia/revisão são isoladas como conflito pelo frontend e não são sincronizadas automaticamente.
- Clientes antigos que enviem edições ou pagamentos sem esses tokens recebem rejeição segura e precisam ser atualizados. Não remova essa exigência para recuperar compatibilidade, pois isso reabre a possibilidade de sobrescrita concorrente.
- parseId_ aceita UUID e identificadores legados para edição, pagamento e exclusão.
- organizarAbaMensal_ preserva IDs existentes e revisões e escreve as colunas ID e Versão.
- uploadDocument_ aceita documentId estável e devolve o documento já registrado quando o mesmo upload é repetido.
- `normMonth_` valida mês e ano completos, sem aceitar sufixos; preserva `YYYY-M`, `M/YYYY`, nomes completos e abreviações de meses, com ano opcional nas abas legadas.
- `save_` aceita somente valores enviados como número finito maior que zero (sem coerção de booleanos ou strings) e valida os marcadores de recorrência e parcelas antes de gravar; `recorrenciaAte` também precisa ser um mês válido igual ou posterior ao mês do lançamento.
- `togglePaid_` aceita `pagoEm` somente no formato ISO 8601 UTC canônico enviado pelo aplicativo.
- Consultas `state` com mês explicitamente inválido retornam erro, em vez de consultar silenciosamente o mês atual.

## Implantação segura — corte coordenado

O backend passa a rejeitar edições e alterações de pagamento de clientes que não enviem `expectedFingerprint`, `expectedRevision`, `expectedPaid` e a revisão esperada correspondente. Portanto, não publique o backend estrito com antecedência: os dois aparelhos precisam receber a versão nova do frontend no mesmo corte.

1. Faça backup da planilha e do projeto Apps Script.
2. Prepare os arquivos no editor Apps Script, mas coordene a ativação com a publicação do frontend.
3. Publique/atualize o frontend com a Outbox nos dois aparelhos e confirme que ambos carregaram a nova versão.
4. Ative a nova versão da implantação do Web App.
5. Teste criação, reenvio com o mesmo UUID, edição com expectedFingerprint/expectedRevision, pagamento com expectedPaid/expectedRevision, exclusão e upload repetido.
6. Se um aparelho continuar em uma versão antiga, ele poderá consultar e criar, mas edições e alterações de pagamento sem os tokens serão rejeitadas com segurança.

## Limite atual dos anexos

O backend possui as ações de documentos, mas não foi localizado no frontend deste repositório um seletor/fluxo de upload de arquivos. O contrato da Outbox permite enfileirar uploadDocument dependente de um lançamento; a integração com uma interface de anexos existente deverá ocorrer quando esse fluxo estiver presente.
