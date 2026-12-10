# Roteiro de validação — Offline First

Executar primeiro em uma cópia da planilha e em uma implantação de teste do Apps Script.

## Backend

1. Criar um lançamento com `id` e `uuid` iguais a um UUID novo e `isCreate: true`.
2. Reenviar exatamente o mesmo corpo.
   - Esperado: a segunda resposta informa `duplicate: true`.
   - Esperado: continua existindo uma única linha com aquele UUID.
3. Editar o mesmo lançamento com `isCreate: false` e `expectedFingerprint` e `expectedRevision` correspondentes à versão lida.
   - Esperado: a linha existente é atualizada, sem criar outra.
4. Repetir a edição com fingerprint/revisão antigos depois de uma alteração concorrente.
   - Esperado: `conflict=true`; nenhum campo é sobrescrito.
5. Alternar pagamento usando UUID, `pago`, `expectedPaid` e `expectedRevision`.
6. Ler o mês e confirmar que o objeto devolve o UUID da coluna `ID`.
7. Ler registros antigos que ainda usam `linha@aba`; editar e pagar somente com os tokens esperados derivados da leitura atual.
8. Organizar uma aba mensal e confirmar que a coluna `ID` é mantida.
9. Enviar duas requisições simultâneas com o mesmo UUID de criação.
   - Esperado: uma única linha.
10. Em dois dispositivos, carregar o mesmo lançamento. No dispositivo A, ficar offline e editar; no dispositivo B, editar e salvar online; depois reconectar A.
   - Esperado: A recebe `conflict=true`; a edição de B permanece intacta; a Outbox de A isola a operação com `status=conflict` e exibe o aviso de conflito.
11. Repetir a edição offline sem que B altere o registro.
   - Esperado: a edição de A é aceita ao reconectar.
12. Em dois dispositivos, marcar o mesmo lançamento como pago (`pago=true`).
   - Esperado: o segundo envio é idempotente e não gera conflito.
13. Em dois dispositivos, alterar o pagamento em sequência e retornar ao estado original antes da sincronização (caso ABA).
   - Esperado: o envio com `expectedRevision` desatualizado recebe `conflict=true` e não altera a planilha.
14. Excluir um lançamento com UUID enviando `expectedDeleteFingerprint` e `expectedRevision`.
   - Esperado: o backend apaga somente se o UUID, o conteúdo e a revisão ainda corresponderem à fotografia original.
15. Alterar o conteúdo ou a revisão de um lançamento com UUID antes de sincronizar uma exclusão offline.
   - Esperado: `conflict=true`; nenhum registro é apagado e o frontend restaura o lançamento local para conferência.
16. Excluir um lançamento legado (`linha@aba`) sem movimentar a planilha.
   - Esperado: o backend encontra uma única correspondência pelo conteúdo e exclui a linha correta.
17. Inserir ou excluir linhas acima de um lançamento legado depois de enfileirar sua exclusão.
   - Esperado: o backend localiza a mesma fotografia em sua nova posição e exclui somente essa linha.
18. Alterar o conteúdo de um lançamento legado ou criar duas linhas com conteúdo idêntico antes da sincronização.
   - Esperado: `conflict=true`; nenhum registro é apagado por ambiguidade ou divergência.
19. Reenviar uma exclusão UUID já concluída.
   - Esperado: resposta idempotente com `deleted=false`, sem afetar outro lançamento.
20. Abrir uma Outbox criada por versão antiga com exclusão sem fotografia/revisão.
   - Esperado: a operação é isolada como conflito, não é enviada automaticamente e o item anterior é restaurado quando sua fotografia estiver disponível.

## Frontend

1. Com internet, criar, editar e salvar uma despesa e uma receita.
2. Desconectar a rede antes de salvar um novo lançamento.
   - Esperado: o lançamento aparece na lista local e a Outbox recebe uma operação no IndexedDB.
   - Esperado: aparece o aviso de lançamento salvo no aparelho.
3. Recarregar o aplicativo ainda offline.
   - Esperado: a operação pendente é restaurada do IndexedDB e o lançamento continua visível.
4. Reconectar a rede.
   - Esperado: a Outbox envia a operação e remove o item somente após resposta de sucesso.
5. Simular perda da resposta depois de o servidor gravar.
   - Esperado: o reenvio do mesmo UUID não cria uma segunda linha.
6. Alterar o estado de pagamento offline, fechar e reabrir o app.
   - Esperado: o estado pendente é restaurado e sincronizado.
7. Simular erro HTTP 5xx e verificar que a operação permanece na fila com intervalo crescente entre tentativas.
8. Confirmar que operações com status=conflict não são reenviadas automaticamente, não reaparecem como dados locais ativos e não são removidas do IndexedDB sem reconciliação.
9. Editar um lançamento offline. Confirmar que o payload da Outbox contém `expectedFingerprint` e `expectedRevision` da versão aberta no formulário.
10. Reconectar após outra pessoa alterar o mesmo lançamento.
   - Esperado: o registro remoto é recarregado, a versão local conflitante deixa de ser aplicada e aparece o toast “Lançamento alterado por outra pessoa. Sua edição offline não foi enviada.”.

## Anexos

O backend aceita `documentId` estável e a fila possui dependência `save:<entryId>`. O frontend deste repositório ainda não contém seletor nem fluxo de upload de arquivos; a integração de interface deve ser validada quando esse fluxo for incorporado.
