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

- A coluna mensal ID foi adicionada a MONTHLY_HEADERS.
- readSheet_ devolve o ID persistido; registros antigos sem ID continuam usando o formato legado linha@aba.
- Novos lançamentos recebem UUID antes do envio e o backend grava esse UUID na coluna ID.
- save_ reconhece reenvios de criação pelo mesmo UUID sem inserir uma segunda linha. O ScriptLock já existente em doPost protege a consulta e a gravação contra requisições concorrentes do mesmo projeto; edições continuam atualizando o registro.
- parseId_ aceita UUID e identificadores legados para edição, pagamento e exclusão.
- organizarAbaMensal_ preserva IDs existentes e escreve a coluna ID.
- uploadDocument_ aceita documentId estável e devolve o documento já registrado quando o mesmo upload é repetido.

## Implantação segura

1. Faça backup da planilha e do projeto Apps Script.
2. Atualize os arquivos no editor Apps Script.
3. Salve e crie uma nova versão da implantação do Web App.
4. Teste criação, reenvio com o mesmo UUID, edição, pagamento, exclusão e upload repetido.
5. Somente depois habilite a versão do frontend com Outbox.

## Limite atual dos anexos

O backend possui as ações de documentos, mas não foi localizado no frontend deste repositório um seletor/fluxo de upload de arquivos. O contrato da Outbox permite enfileirar uploadDocument dependente de um lançamento; a integração com uma interface de anexos existente deverá ocorrer quando esse fluxo estiver presente.
