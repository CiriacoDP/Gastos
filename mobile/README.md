# Perfil mobile

Esta pasta concentra a futura implementação independente do perfil mobile.

## Regras
- Não alterar `overview-desktop.html`, `overview-desktop.css` nem o comportamento desktop.
- Não remover nem substituir os arquivos atuais do perfil antes da migração e validação equivalentes.
- Cada tela migrada terá estrutura, estilos e lógica próprios.
- Código realmente transversal permanece em `shared/`; não duplicar banco, armazenamento, sincronização ou regras financeiras.
- Preservar o comportamento atual, inclusive navegação, acessibilidade, temas, safe areas e instalação/atualização.

## Organização
- `screens/`: módulos isolados por tela.
- `shared/`: contratos e serviços comuns ao mobile.
- `migration/`: inventário, etapas, dependências e validações.
