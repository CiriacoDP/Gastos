# Auditoria da separação dos controladores

Branch: `refactor/concluir-separacao-perfis`  
Base: `main`  
Escopo: `desktop/desktop-ui.js`, `mobile/mobile-ui.js`, `core.js` e `app.js`.

## Resultado da primeira classificação

A auditoria confirmou **67 nomes de funções presentes nos dois controladores**. A classificação foi feita pela responsabilidade e pelas dependências, não apenas pelo nome.

### 1. Núcleo compartilhado — extraído

Estas funções não dependem do DOM nem de elementos visuais e agora têm uma única implementação em `core.js`:

| Função | Responsabilidade |
|---|---|
| `parseAmountField` | Interpretar valores monetários digitados |
| `formatAmountField` | Normalizar a apresentação de valores monetários |
| `entryFingerprint` | Gerar identidade estável dos dados de um lançamento |
| `calculateMonthlyTotals` | Consolidar entradas, despesas, valores pagos, pendentes, saldo e disponibilidade do mês |
| `filterEntriesByCriteria` | Aplicar critérios financeiros e de busca aos lançamentos |
| `filterIncomeEntriesByCriteria` | Aplicar critérios de situação e busca às entradas |
| `calculateMonthlyTotals` | Consolidar entradas, despesas, valores pagos, pendentes, saldo e disponibilidade do mês |

### 2. Serviço compartilhado da aplicação — extraído

Estas funções são utilitários de aplicação, não componentes visuais nem regras financeiras. Agora têm uma única implementação em `app.js`:

| Função | Responsabilidade |
|---|---|
| `compareAppVersions` | Comparar versões semânticas do aplicativo |
| `validAppVersion` | Validar o formato de versão |
| `createWeeklyReportInstallationId` | Criar identificador da instalação |
| `formatWeeklyReportDate` | Formatar datas do relatório |
| `weeklyReportDefaults` | Definir valores padrão do relatório semanal |
| `readAppSettings` | Ler e normalizar preferências locais |
| `saveAppSettings` | Persistir preferências locais |
| `readGoogleAccount` | Ler a conta vinculada nesta instalação |
| `readWeeklyReportSettings` | Ler e normalizar as preferências do relatório semanal |
| `loadGoogleIdentityServices` | Carregar uma única vez o SDK de identidade Google |

### 3. Comportamento de interface — manter separado por perfil

Estas 44 funções manipulam DOM, formulários, eventos, navegação, feedback, apresentação ou elementos específicos das telas. Os adaptadores `visible` e `visibleIncome` continuam nos perfis, mas agora delegam os predicados de filtragem ao núcleo. Permanecem nos respectivos controladores para que a interface mobile não passe a depender da estrutura desktop, nem o contrário.

- `appAlert`
- `appConfirm`
- `applyAppearance`
- `applyScreenSettings`
- `categoryIconMarkup`
- `closeAppUpdate`
- `closeSheet`
- `downloadSettingsFile`
- `handleRowClick`
- `initAppSettings`
- `initPrivacyMode`
- `initWeeklyReportSettings`
- `message`
- `openSettingsPage`
- `openSheet`
- `render`
- `renderAnalytics`
- `renderCategoryBreakdown`
- `renderCategoryFilterOptions`
- `renderGoogleAccount`
- `renderIncomeView`
- `renderWeeklyReportSettings`
- `select`
- `setDisplayedVersionRows`
- `setIncomeSearchOpen`
- `setLastSyncLabel`
- `setNature`
- `setPendingDeleteState`
- `setPrivacyMode`
- `setStatus`
- `setTransactionSearchOpen`
- `setType`
- `showAppDialog`
- `showAppUpdate`
- `showBanner`
- `showPendingReminder`
- `showSettingsHome`
- `startVoiceEntry`
- `switchView`
- `syncPrivacyHistoryTitles`
- `toast`
- `updateAdvancedFilterUI`
- `visible`
- `visibleIncome`

### 4. Responsabilidades mistas — separar em etapas próprias

Estas 10 funções misturam interface com regras, integração externa ou processamento de dados. As quatro funções de leitura/gravação de preferências e o carregador do SDK Google foram extraídos para `app.js`. Não devem ser movidas integralmente para o núcleo: primeiro será necessário separar a parte independente de UI e manter um adaptador em cada perfil.

| Função | Parte a centralizar | Parte que permanece no perfil |
|---|---|---|
| `checkForAppUpdate` | consulta, validação e decisão de atualização | mensagens, estados e apresentação do aviso |
| `exportLoadedEntriesCsv` | serialização CSV e regras de exportação | download e feedback |
| `exportLoadedEntriesJson` | montagem e serialização do backup | download e feedback |
| `exportMonthPdf` | cálculos e composição dos dados do relatório | layout e geração visual do PDF |
| `fillEntryFromSpeech` | interpretação do texto e extração dos campos | preenchimento e estado do formulário |
| `initAppUpdateChecker` | política de consulta e estado do verificador | eventos e apresentação por perfil |
| `initGoogleAccount` | fluxo de autenticação e estado da conta | botões, mensagens e renderização |
| `persistWeeklyReportSettings` | validação e persistência das preferências | leitura dos campos e feedback |
| `saveOverviewBudget` | validação financeira e comando de gravação | leitura do formulário e mensagens |
| `validateEditingSnapshot` | verificação de integridade do lançamento | confirmação e alertas da interface |


## Alterações já realizadas nesta branch

1. Extraídas para `core.js` as funções financeiras puras e os predicados de filtragem da seção 1, incluindo a consolidação mensal usada pelo renderizador e pelo lembrete financeiro.
2. Extraídas para `app.js` as cinco funções utilitárias da seção 2.
3. Removidas as implementações duplicadas correspondentes dos controladores desktop e mobile.
4. Mantidos os nomes globais das funções, evitando alterar os pontos de chamada existentes.
5. Centralizada em `app.js` a leitura/gravação de preferências locais e conta vinculada.
6. Centralizado em `app.js` o carregamento do SDK de identidade Google.
5. Preservada a separação dos controladores e a estrutura independente das telas.

## Validação realizada

- Sintaxe JavaScript verificada em `core.js`, `app.js`, `desktop/desktop-ui.js` e `mobile/mobile-ui.js`.
- Testes rápidos dos utilitários extraídos: interpretação de `1.234,56`, formatação de `1234.5`, fingerprint de lançamento, consolidação mensal com entradas/despesas pagas e pendentes, filtros de despesas/entradas e comparação/validação de versão.
- As funções financeiras e os filtros extraídos aparecem uma única vez em `core.js`; os controladores mantêm apenas adaptadores de leitura dos controles.
- As cinco funções utilitárias extraídas aparecem uma única vez em `app.js` e não permanecem nos controladores.
- Os controladores passaram de 67 para **54 nomes duplicados**.

## Estado atualizado da auditoria

- 6 funções de domínio/filtragem centralizadas em `core.js`.
- 10 utilitários e serviços compartilhados centralizados em `app.js`.
- 44 funções de interface permanecem isoladas nos controladores.
- 10 funções mistas continuam pendentes de decomposição.
- Permanecem 54 nomes duplicados nos controladores; parte deles são adaptadores visuais intencionais e não devem ser removidos apenas para reduzir a contagem.

## Pendências antes de concluir a fase

- Separar os 17 casos mistos descritos na seção 4.
- Revisar dependências globais e ordem de inicialização após cada extração.
- Validar o fluxo real de criar, editar, excluir e pagar lançamentos.
- Validar atualização, exportações, autenticação, configurações e relatório semanal.
- Fazer validação visual independente em desktop e em dispositivo mobile.
- Comparar o resultado final com `main` e abrir PR para revisão.

**Status:** fase em andamento. Nenhuma alteração foi integrada à `main`.
