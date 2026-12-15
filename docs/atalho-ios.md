# Atalho do iPhone — “Enviar pro Meu dinheiro”

Comprovante em PDF não cola em app web no iPhone. Este Atalho resolve:
no banco (PicPay), toque em **Compartilhar → Enviar pro Meu dinheiro** e o
comprovante cai na **caixa de entrada** do app. Depois, no Meu dinheiro,
botão **+ → Comprovantes aguardando vínculo**, escolha a conta e pronto —
o arquivo é movido para a pasta da CONTAS com o nome da conta.

> **A URL de conexão é só sua.** O Atalho guarda a URL dentro dele, no seu
> aparelho. Nunca compartilhe o Atalho depois de colar a URL, e nunca
> coloque a URL em repositório público, print ou conversa.

## Montar o Atalho (uma vez, ~3 minutos)

1. Abra o app **Atalhos** → **+** (novo atalho).
2. Toque no nome no topo e renomeie para **Enviar pro Meu dinheiro**.
3. Toque no **ⓘ** (ou nos três pontinhos) → ative
   **Mostrar na Folha de Compartilhamento**.
4. Em **Tipos da Folha de Compartilhamento**, deixe só **PDFs** e
   **Imagens**.
5. Adicione as ações abaixo, nesta ordem:

   1. **Repetir com cada item** em *Entrada do Atalho*.
   2. Dentro do repetir, **Obter Detalhes dos Arquivos** → detalhe
      **Nome** do *Item Repetido*. (Guarde como variável `Nome` se o
      Atalhos pedir.)
   3. **Codificar com Base64** → entrada: *Item Repetido*.
   4. **Dicionário** com esta estrutura:

      ```text
      action  →  receiveInboxDocument
      file    →  (dicionário)
          name    →  Nome (variável do passo 2)
          base64  →  Saída do Base64 (passo 3)
      ```

      O tipo do arquivo (PDF/JPG/PNG/WEBP/HEIC) é reconhecido pelo
      conteúdo no backend (o PicPay compartilha sem extensão); não
      precisa mandar `mimeType`.
   5. **Obter Conteúdo da URL**:
      - URL: **cole aqui a sua URL de conexão com a planilha**
        (a mesma que está em Ajustes > Conexão no Meu dinheiro).
      - Método: **POST**
      - Corpo da solicitação: **JSON** → o **Dicionário** do passo 4.
   6. **Fim do Repetir**.
   7. (Opcional) **Mostrar Notificação**: “Comprovante enviado pro
      Meu dinheiro”.

6. Toque em **OK** para salvar.

## Usar

1. No PicPay, abra o comprovante → **Compartilhar** →
   **Enviar pro Meu dinheiro**.
2. Abra o Meu dinheiro → botão **+** →
   **Comprovantes aguardando vínculo**.
3. Toque em **Vincular** no comprovante e escolha a conta do mês.
   O arquivo vai para a pasta escolhida nos anexos (padrão: pasta do
   mês dentro da CONTAS, ex.: `CONTAS › 12 DEZEMBRO`) já renomeado com
   a descrição da conta.

## Observações

- Limite de **8 MB** por comprovante (PDF do PicPay tem ~41 KB).
- Enviar o mesmo comprovante duas vezes **não duplica**: o backend
  reconhece pelo conteúdo do arquivo.
- Se o Atalho falhar, confira se o backend foi republicado com as ações
  da caixa de entrada (ver `docs/backend/README.md`) e se a URL colada é
  a de conexão atual.
- Imagem HEIC também é aceita; PDF e imagem são os formatos esperados.
