# Plano de migração do perfil mobile

**Versões após a terceira etapa:** global 2.23.25; mobile 2.19.28; desktop 2.16.17.

## Estado inicial
A implementação atual ainda é carregada como um conjunto: `overview-mobile.html` contém navegação, cabeçalho, Visão geral, Entradas, Despesas, Configurações e overlays; `overview-mobile.css` concentra os estilos mobile; `app.js` contém lógica de interface e serviços financeiros compartilhados. O carregador em `index.html` injeta os fragmentos e carrega `mobile-navigation.js`.

## Etapas
1. Inventariar contratos de navegação, IDs, eventos, seletores e dependências entre telas e serviços.
2. Extrair uma tela por vez para `screens/<tela>/index.html`, `styles.css` e `screen.js`, mantendo o carregador antigo como fallback até a validação.
3. Criar/adaptar o registro de telas mobile para carregar módulos sem duplicar inicializações ou listeners.
4. Mover para `shared/` somente serviços comprovadamente transversais; manter uma única fonte de dados e regras financeiras.
5. Validar cada tela e seus fluxos antes de avançar; remover do conjunto antigo somente após equivalência comprovada.
6. Atualizar versão mobile e global apenas quando houver alteração funcional publicada. A versão desktop não deve mudar.

## Ordem de migração
1. Atualizações (já possui estrutura visual própria e escopo mais delimitado).
2. Teste.
3. Configurações e sub telas.
4. Visão geral.
5. Entradas.
6. Despesas e formulário de lançamento.
7. Navegação e overlays restantes, após mapear os contratos compartilhados.

## Limites obrigatórios
- Desktop permanece intocado.
- Preservar o recuo atual da safe area/notch na tela Atualizações.
- Não usar iframe para isolar telas.
- Não duplicar armazenamento, banco, sincronização ou cálculos financeiros.
- Não fazer alterações CSS globais para compensar módulos isolados.
- Não remover arquivos antigos até validar os novos módulos em conjunto com os serviços reais.

## Validação por etapa
- Sintaxe dos scripts e integridade do HTML.
- IDs e seletores existentes; eventos e listeners sem duplicação.
- Navegação entre telas e retorno ao estado anterior.
- Fluxos de criar, editar, pagar, excluir e filtrar lançamentos quando aplicáveis.
- Persistência, sincronização e privacidade.
- Temas claro, escuro e automático.
- Rolagem, cabeçalhos fixos, safe areas e navegação inferior.
- Verificar diff para garantir que arquivos desktop não foram alterados.

## Registro de progresso
- [x] Criar estrutura de pastas e documentar os limites da migração.
- [x] Iniciar o inventário de dependências: o carregador em `index.html` injeta fragmentos por `data-*`; `mobile-navigation.js` controla a navegação; `app.js` contém inicialização e lógica que referencia IDs de telas; o CSS mobile ainda contém regras transversais. O inventário completo por tela continua em andamento.
- [x] Extrair e integrar Atualizações em HTML, CSS e JS próprios; serviços de atualização seguem compartilhados.
- [x] Validar estrutura e referências do módulo Atualizações no GitHub; teste visual em dispositivo ainda pendente.
- [x] Extrair Visão geral, Entradas, Despesas e Configurações para `mobile/screens/<tela>/index.html`; o carregador mobile agora busca cada módulo separadamente e `overview-mobile.html` deixou de conter esses quatro blocos. Desktop preservado. Validação visual e extração dos estilos/lógica específicos ainda pendentes.

- [x] Iniciar a separação do CSS da Visão geral: mover os ajustes finais específicos da tela para `mobile/screens/overview/styles.css` e carregar o arquivo somente no perfil mobile. As regras-base e os estilos compartilhados continuam em `overview-mobile.css`; a migração visual completa será feita por blocos, após validação.

- [x] Extrair o bloco de composição do resumo mensal de Despesas para `mobile/screens/expenses/styles.css`, carregado somente no perfil mobile. Os demais estilos-base e regras de listas/filtros ainda permanecem compartilhados.
