# Serviço de relatórios semanais — Meu Dinheiro

Este projeto é separado da URL privada usada para conectar a planilha pessoal do aplicativo. Ele cria seu próprio banco Google Sheets e envia mensagens pela conta Google que autorizar a implantação.

## Instalação (uma única vez, pelo proprietário)

1. Entre em https://script.google.com/ com a conta Google que será a remetente.
2. Crie um projeto independente chamado **Meu Dinheiro — Relatórios semanais**.
3. Copie o conteúdo de `Code.gs` deste diretório para o editor do Apps Script.
4. No editor, selecione `setupWeeklyReportService` e clique em **Executar**.
5. Autorize o acesso ao Google Sheets, aos acionadores e ao envio de e-mails. A função cria uma planilha de dados separada e um acionador a cada 15 minutos.
6. Em **Implantar → Nova implantação → App da Web**:
   - Executar como: **Eu** (a conta proprietária).
   - Quem pode acessar: **Qualquer pessoa**.
7. Implante e copie a URL terminada em `/exec`. Não use a URL `/dev`.
8. Guarde essa URL: ela será configurada no aplicativo na etapa seguinte.

## Como funciona

- O usuário cadastra e-mail, dia, horário e período no aplicativo.
- O serviço envia um link de confirmação por e-mail; só após clicar o endereço fica habilitado.
- O aplicativo envia ao serviço uma cópia dos lançamentos necessários ao relatório, usando um identificador e uma chave aleatória por instalação.
- O serviço guarda os dados em uma planilha própria, sem acessar nem reutilizar a URL privada da planilha de lançamentos.
- Um acionador do Apps Script verifica os envios a cada 15 minutos e envia o relatório pela conta Google proprietária.
- A desativação apaga a cópia sincronizada daquela instalação.

## Observações importantes

- O e-mail do proprietário é verificado durante a execução manual de `setupWeeklyReportService`. A implantação pública deve permanecer configurada para executar como o proprietário.
- A execução de Web Apps como proprietário não disponibiliza necessariamente a identidade do visitante; por isso a autorização do destinatário é feita por confirmação de e-mail, não pela identidade Google do visitante.
- O Google aplica cotas diárias de envio, que variam conforme o tipo de conta. Consulte https://developers.google.com/apps-script/guides/services/quotas.
- O serviço ainda precisa ser implantado e ter sua URL conectada ao aplicativo antes que os usuários possam ativar o envio.
