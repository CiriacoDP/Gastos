# Desktop

Esta pasta é exclusiva para arquivos usados somente pelo perfil desktop.

## Regras
- Só mover um arquivo para cá depois de confirmar que nenhum fluxo mobile o carrega ou referencia.
- Qualquer arquivo usado, importado ou referenciado pelos dois perfis permanece na raiz do repositório.
- Não duplicar HTML, CSS, JavaScript, serviços ou regras compartilhadas.
- Ao migrar um arquivo exclusivo, atualizar de forma coordenada todos os caminhos, verificações de versão, cache/service worker e automações que o referenciam.
- Preservar o comportamento e a estrutura do mobile durante mudanças desktop.

O perfil desktop mantém HTML, CSS e JavaScript exclusivos nesta pasta. O `cabecalho-desktop.html`, `navegacao-desktop.html` e `inicio-desktop.html` identificam os módulos HTML por função. O `index.html` principal é o ponto de entrada e carrega os recursos desktop pelos caminhos `./desktop/`. O CORE e os serviços compartilhados permanecem fora desta pasta.
