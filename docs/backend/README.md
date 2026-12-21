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

## Implantação segura — corte coordenado

O backend passa a rejeitar edições e alterações de pagamento de clientes que não enviem `expectedFingerprint`, `expectedRevision`, `expectedPaid` e a revisão esperada correspondente. Portanto, não publique o backend estrito com antecedência: os dois aparelhos precisam receber a versão nova do frontend no mesmo corte.

1. Faça backup da planilha e do projeto Apps Script.
2. Prepare os arquivos no editor Apps Script, mas coordene a ativação com a publicação do frontend.
3. Publique/atualize o frontend com a Outbox nos dois aparelhos e confirme que ambos carregaram a nova versão.
4. Ative a nova versão da implantação do Web App.
5. Teste criação, reenvio com o mesmo UUID, edição com expectedFingerprint/expectedRevision, pagamento com expectedPaid/expectedRevision, exclusão e upload repetido.
6. Se um aparelho continuar em uma versão antiga, ele poderá consultar e criar, mas edições e alterações de pagamento sem os tokens serão rejeitadas com segurança.

## Anexos com escolha de pasta (2.26.36)

O app ganhou a seção de anexos no lançamento (PDF/JPG/PNG/WEBP até 8 MB),
com escolha da pasta de destino restrita à subárvore da pasta `CONTAS`
do dono da planilha, ou a pasta automática do mês dentro da `CONTAS`
(ex.: `CONTAS › 12 DEZEMBRO`, reaproveitando a pasta do mês já arquivada
em `CONTAS > 2026` ou `CONTAS > Anos anteriores` quando ela existir).

Para republicar o backend **editando a implantação existente** (nunca
crie uma implantação nova, isso muda a URL de conexão):

1. Substitua o arquivo `documentos.gs` do projeto pelo
   `docs/backend/documentos.gs` atual.
2. No `doPost()` do arquivo principal, adicione **só esta linha** junto
   das outras ações de documentos (não substitua o arquivo inteiro,
   para não perder as ações de Programações):

   ```js
   else if (d.action === 'listFolders') return json_(listFolders_(d));
   ```

3. Salve e publique uma **nova versão da implantação existente**,
   mantendo a mesma URL.

Contrato novo:

- `listFolders` (com `parentId` opcional): lista só as subpastas diretas
  da pasta pedida, ou da `CONTAS` sem `parentId`, com teto de 200 itens.
  Pasta fora da `CONTAS` é recusada.
- `uploadDocument` aceita `folderId` (pasta escolhida, validada:
  existe, não está na lixeira e está dentro da `CONTAS`) ou
  `folderMode: 'month'` com `folderMonth` (pasta automática do mês).
  Sem nenhum dos dois, mantém a pasta fixa antiga — versões antigas do
  app e operações já enfileiradas continuam funcionando.
- Pasta apagada/movida entre o anexo offline e a sincronização devolve
  erro `FOLDER_UNAVAILABLE`: a operação fica preservada para revisão em
  Ajustes > Dados, sem gravar o arquivo em outra pasta em silêncio.
- A aba `Documentos` ganha as colunas `Pasta` e `ID da pasta`
  (cabeçalho completado automaticamente, dados antigos intactos).

## Caixa de entrada de comprovantes + Atalho do iOS (2.28.0)

Comprovante em PDF não cola em app web no iPhone, então o caminho é o
Atalho **"Enviar pro Meu dinheiro"** na folha de compartilhar
(passo a passo em `docs/atalho-ios.md` — a URL de conexão fica só dentro
do Atalho, no aparelho dele, nunca no repo). O comprovante chega sem
vínculo, cai em `CONTAS › Caixa de entrada` e depois é vinculado a uma
conta no app (botão + > Comprovantes aguardando vínculo), sendo movido
e renomeado para a pasta escolhida da CONTAS.

Para republicar o backend **editando a implantação existente** (nunca
crie uma implantação nova, isso muda a URL de conexão):

1. Substitua o arquivo `documentos.gs` do projeto pelo
   `docs/backend/documentos.gs` atual.
2. No `doPost()` do arquivo principal, adicione **só estas linhas**
   junto das outras ações de documentos (não substitua o arquivo
   inteiro, para não perder as ações de Programações). Se as três
   primeiras já estiverem lá, adicione só as do
   `getInboxDocumentContent` e do `listMonthDocuments`:

   ```js
   else if (d.action === 'receiveInboxDocument') return json_(receiveInboxDocument_(d));
   else if (d.action === 'listInboxDocuments') return json_(listInboxDocuments_(d));
   else if (d.action === 'getInboxDocumentContent') return json_(getInboxDocumentContent_(d));
   else if (d.action === 'linkInboxDocument') return json_(linkInboxDocument_(d));
   else if (d.action === 'listMonthDocuments') return json_(listMonthDocuments_(d));
   ```

3. Salve e publique uma **nova versão da implantação existente**,
   mantendo a mesma URL.

Contrato novo:

- `receiveInboxDocument` com `file: {name, mimeType?, base64}`:
  PDF/JPG/PNG/WEBP/HEIC até 8 MB; o tipo é reconhecido pelo conteúdo do arquivo
  (o PicPay compartilha sem tipo e sem extensão no nome), com
  `mimeType`/extensão como reserva. Sem `documentId`,
  o ID é o hash SHA-256 do conteúdo — reenviar o mesmo comprovante
  devolve o já registrado, sem duplicar. O arquivo vai para
  `CONTAS › Caixa de entrada` e a linha na aba `Documentos` fica sem
  lançamento, com tipo `caixa-de-entrada`.
- `listInboxDocuments`: lista os comprovantes aguardando vínculo.
- `listMonthDocuments` com `month` (`YYYY-MM`): lista os comprovantes
  já vinculados a lançamentos daquele mês (a caixa de entrada sem
  vínculo fica fora). É o que alimenta as seções de comprovantes e o
  checklist do PDF do mês; sem essa ação no backend, o PDF avisa na
  seção em vez de fingir a lista.
- `getInboxDocumentContent` com `documentId`: devolve o conteúdo
  (base64) de um comprovante ainda sem vínculo, até 3 MB, para o app
  ler o texto do PDF no aparelho e supor a conta pelo valor e pelo
  recebedor. Vínculo automático só com correspondência única e forte
  (valor exato em uma única conta pendente + nome parecido); em
  dúvida, o app só sugere e Diego confirma num toque. Comprovante já
  vinculado é recusado; arquivo maior devolve `tooLarge` e segue no
  vínculo manual.
- `linkInboxDocument` com `documentId`, `entryId`, `name` opcional e
  `folderId` ou `folderMode: 'month'` (mesma validação de pasta dentro
  da CONTAS do `uploadDocument`): move e renomeia o arquivo, grava o
  vínculo na mesma linha da aba `Documentos`. Repetir o vínculo com a
  mesma conta é idempotente; comprovante já vinculado a outra conta é
  recusado. Descartar usa o `deleteDocument` existente.

## Vencimento opcional (2.31.0)

Conta pode ter data de vencimento; sem data, tudo igual a antes e
nenhuma conta antiga é reescrita. Para republicar o backend
**editando a implantação existente** (nunca crie uma implantação
nova, isso muda a URL de conexão), com backup antes
(`salvarVersaoNoDrive()`):

1. No arquivo principal (`Code.gs` do projeto), aplique as mudanças
   de vencimento de `docs/backend/Code.gs` **sem substituir o arquivo
   inteiro**: o `doPost` publicado tem as linhas que ligam as ações
   de Programações (`handleScheduleAction_`), que não estão no
   arquivo do repo. Confira o diff antes de salvar.
2. Substitua `categorias.gs` pelo atual (a reorganização de aba
   antiga passa a preservar "Pago em" e "Vence em").
3. Substitua o arquivo de Programações do projeto por
   `docs/backend/programacoes.gs` (confira nome e conteúdo atuais
   antes; a aba "Programações" antiga, com 14 colunas, continua
   valendo — a coluna "Vence dia" só nasce ao gravar dia).
4. Não mexa no `appsscript.json` publicado sem conferir os escopos:
   ele precisa do escopo completo de Planilhas
   (`auth/spreadsheets`), corrigido na versão 18.
5. Salve e publique uma **nova versão da implantação existente**,
   mantendo a mesma URL. Verifique `doGet` do mês atual com
   `ok:true` e um lançamento com `venceEm`.

Contrato novo:

- `doGet` devolve `venceEm` (`YYYY-MM-DD` ou `null`) em cada
  lançamento. A coluna **"Vence em"** no fim da aba mensal só é
  criada quando algo é salvo com data naquele mês.
- `save` aceita `venceEm`: campo ausente = não mexe (app antigo
  salvando não apaga a data), `null` = limpar, data = gravar.
  Texto inválido é recusado, nunca vira limpeza silenciosa.
- Fingerprint novo inclui `venceEm`; o backend aceita também o
  fingerprint legado (sem o campo) em edição e exclusão, com a
  revisão conferida do mesmo jeito — app antigo não cai em
  conflito falso.
- Programações ganham `venceDia` (1–31 ou `null`; ausente = não
  mexe). O app desenha a ocorrência com a data do mês (dia 31 em
  mês curto cai no último dia) e a linha real leva a data ao
  pagar/editar.
- Serviço de relatórios semanais (projeto separado): substituir o
  `Code.gs` por `services/weekly-report/Code.gs` e republicar
  editando a implantação existente dele. A cópia ganha `dueDate`;
  cópia antiga sem o campo cai em "Pendentes sem data". Seções
  novas: **Vencidas**, **Vencem em 7 dias**, **Pendentes sem data**.
