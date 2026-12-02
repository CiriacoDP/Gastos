# Desktop

Esta pasta é exclusiva para arquivos usados somente pelo perfil desktop.

## Regras
- Só mover um arquivo para cá depois de confirmar que nenhum fluxo mobile o carrega ou referencia.
- Qualquer arquivo usado, importado ou referenciado pelos dois perfis permanece na raiz do repositório.
- Não duplicar HTML, CSS, JavaScript, serviços ou regras compartilhadas.
- Ao migrar um arquivo exclusivo, atualizar de forma coordenada todos os caminhos, verificações de versão, cache/service worker e automações que o referenciam.
- Preservar o comportamento e a estrutura do mobile durante mudanças desktop.

Arquivos atualmente na raiz permanecem lá enquanto o aplicativo os carregar por seus caminhos atuais. A classificação por responsabilidade não autoriza mover arquivos sem atualizar e validar todas as dependências.
