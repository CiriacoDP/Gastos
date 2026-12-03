# Roteiro de validação — Offline First

Executar primeiro em uma cópia da planilha e em uma implantação de teste do Apps Script.

## Backend

1. Criar um lançamento com `id` e `uuid` iguais a um UUID novo e `isCreate: true`.
2. Reenviar exatamente o mesmo corpo.
   - Esperado: a segunda resposta informa `duplicate: true`.
   - Esperado: continua existindo uma única linha com aquele UUID.
3. Editar o mesmo lançamento com `isCreate: false`.
   - Esperado: a linha existente é atualizada, sem criar outra.
4. Alternar pagamento, editar e excluir usando o UUID.
5. Ler o mês e confirmar que o objeto devolve o UUID da coluna `ID`.
6. Ler e editar registros antigos que ainda usam `linha@aba`.
7. Organizar uma aba mensal e confirmar que a coluna `ID` é mantida.
8. Enviar duas requisições simultâneas com o mesmo UUID de criação.
   - Esperado: uma única linha.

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

## Anexos

O backend aceita `documentId` estável e a fila possui dependência `save:<entryId>`. O frontend deste repositório ainda não contém seletor nem fluxo de upload de arquivos; a integração de interface deve ser validada quando esse fluxo for incorporado.
