# Desktop

Esta pasta é exclusiva para arquivos usados somente pelo perfil desktop.

## Regras
- Só mover um arquivo para cá depois de confirmar que nenhum fluxo mobile o carrega ou referencia.
- Qualquer arquivo usado, importado ou referenciado pelos dois perfis permanece na raiz do repositório.
- Não duplicar HTML, CSS, JavaScript, serviços ou regras compartilhadas.
- Ao migrar um arquivo exclusivo, atualizar de forma coordenada todos os caminhos, verificações de versão, cache/service worker e automações que o referenciam.
- Preservar o comportamento e a estrutura do mobile durante mudanças desktop.

O perfil desktop mantém HTML, CSS e JavaScript exclusivos nesta pasta. O `cabecalho-desktop.html`, `navegacao-desktop.html` e `inicio-desktop.html` identificam os módulos HTML por função. O `index.html` principal é o ponto de entrada e carrega os recursos desktop pelos caminhos `./desktop/`. O CORE e os serviços compartilhados permanecem fora desta pasta.

## Telas desktop modularizadas
- `screens/overview/`: tela Início e seus estilos e controlador.
- `screens/income/`: tela Entradas.
- `screens/expenses/`: tela Despesas.
- `screens/settings/`: telas e opções de Configurações.
- `forms/`: formulário de lançamento.

O `index.html` carrega cada módulo HTML desktop separadamente. O CSS global desktop permanece em `overview-desktop.css` enquanto os estilos compartilhados entre as telas não forem extraídos com segurança.

### Configurações desktop — telas independentes
- `screens/settings/configuracoes-desktop.html`: biblioteca de ícones e estrutura-base da área de Configurações.
- `screens/settings/inicio-configuracoes-desktop.html`: página inicial de Configurações.
- `screens/settings/conexao-planilha-desktop.html`: conexão com a planilha Google.
- `screens/settings/atualizacoes-desktop.html`: atualizações.
- `screens/settings/personalizacao-desktop.html`: personalização e aparência.
- `screens/settings/relatorio-semanal-desktop.html`: relatório semanal.
- `screens/settings/conta-google-desktop.html`: conta Google.
- `screens/settings/dados-seguranca-desktop.html`: exportação e cópias.
- `screens/settings/sobre-desktop.html`: informações do aplicativo.
- `screens/settings/modo-desenvolvedor-desktop.html`: inspeção visual.

O carregador monta cada página pelo seu identificador original. A navegação e os controladores continuam no JavaScript desktop existente; os serviços e cálculos compartilhados não foram duplicados.
