# Perfil mobile

Esta pasta é exclusiva para arquivos usados somente pelo perfil mobile.

## Regras
- Só mover um arquivo para cá depois de confirmar que nenhum fluxo desktop o carrega ou referencia.
- Qualquer arquivo usado, importado ou referenciado pelos dois perfis permanece na raiz do repositório.
- Não criar uma pasta `shared` dentro de `mobile` nem duplicar serviços, armazenamento, sincronização ou regras financeiras.
- Cada tela mobile pode ter seu próprio HTML, CSS e JavaScript dentro de `screens/`.
- Ao migrar um arquivo exclusivo, atualizar de forma coordenada todos os caminhos, verificações de versão, cache/service worker e automações que o referenciam.
- Preservar o comportamento desktop durante mudanças mobile.

## Organização
- `screens/`: módulos exclusivos, isolados por tela.
- `migration/`: inventário, etapas, dependências e validações.

Os arquivos de perfil que ainda são carregados por caminhos na raiz permanecem lá até que todas as referências sejam migradas e verificadas.
