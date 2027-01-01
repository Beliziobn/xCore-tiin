# THE GATE — Constituição de Produto, Design System e Engenharia do SIGRE

> **Protocolo Anti-Frankenstein:** Nenhuma alteração visual, fluxo operacional ou componente novo pode ser integrado ao SIGRE sem cumprir integralmente esta constituição. Aplica-se de forma unificada à **Web**, **APK (Android)** e **EXE (Desktop)**.

---

## 1. Fonte Única de Verdade Visual (Tokens `--sigre-*`)

Definidos exclusivamente em `src/index.css` (`@theme` e `:root`). É **proibido** introduzir cores hexadecimais arbitrárias, forks de paleta por plataforma (Web vs APK/EXE) ou overrides forçados `:is(...)` para mascarar incoerências.

| Token | Valor Oficial | Papel Semântico |
| --- | --- | --- |
| `--sigre-accent` | `#E05A4F` | Vermelho institucional oficial — CTA primário, foco activo e insígnia |
| `--sigre-accent-hover` | `#C94237` | Estado hover/press do acento institucional |
| `--sigre-accent-soft` | `#FDECEB` | Realce suave de alerta institucional e fundo de destaque |
| `--sigre-ink` | `#1E2024` | Texto principal de alto contraste |
| `--sigre-ink-secondary` | `#383B42` | Texto secundário e corpos de leitura |
| `--sigre-muted` | `#6E6E73` | Metadados, rótulos e descrições auxiliares |
| `--sigre-bg` | `#F3F5F8` | Fundo de aplicação e superfícies rebaixadas |
| `--sigre-surface` | `#FFFFFF` | Cartões, folhas de pauta, tabelas e modais |
| `--sigre-border` | `#E8E8ED` | Bordas e divisórias subtis |
| `--sigre-success` / `--sigre-success-soft` | `#15803D` / `#DCFCE7` | Homologado, sincronizado, selado |
| `--sigre-warning` / `--sigre-warning-soft` | `#B45309` / `#FEF3C7` | Modo Caderneta Offline, pendências em fila |
| `--sigre-danger` / `--sigre-danger-soft` | `#B91C1C` / `#FEE2E2` | Acções destrutivas, devoluções e bloqueios reais |

---

## 2. Primitivos Oficiais (`src/components/ui/SigrePrimitives.tsx`) & Iconografia

Todos os ecrãs devem compor a interface com os primitivos oficiais abaixo. Não reimplementar botões primários soltos, tabelas manuais ou modais artesanais:

- **`ActionProgressButton`**: Botão oficial de acção com variantes (`primary`, `secondary`, `ghost`, `danger`), bloqueio síncrono contra duplo-clique (`submitGuard`) e preenchimento de progresso integrado. **Proibido** importar `@/components/ui/button`.
- **`SoftTableShell`**: Contentor oficial de tabelas (`rounded-[28px]`, `overflow-x-auto`, cabeçalho e rodapé estruturados).
- **`ModalShell`**: contentor único para modais, conferências pré-envio e diálogos de selo institucional.
- **`SoftTabs` & `FilterToolbar`**: Navegação por separadores e barras de pesquisa/filtro sem colisões.
- **`StatusPill`**: Semântica fechada (`neutral`, `success`, `warning`, `alert`, `alert-soft`).
- **`ConfirmDestructiveAction`**: Confirmação explícita obrigatória para acções destrutivas irreversíveis.
- **`SigreIcon`** (`src/components/ui/SigreIcon.tsx`): 100% **Material Symbols Rounded**. É proibido adicionar novos ícones de `lucide-react` em componentes novos ou refatorados.

---

## 3. Verdade Offline, Feedback Único & Recuperação Empática

- **Barramento Único (`SaveFeedbackProvider`)**: Toda a notificação de gravação, erro, desfazer ou confirmação passa por `useSaveFeedback()` (`src/components/ui/SaveFeedbackProvider.tsx`). **Zero `window.alert`**, **zero banners duplicados** e **zero jargão técnico** ao utilizador (nunca expor `"Supabase"`, `"VITE_SUPABASE_*"`, `"[42501]"`, stack traces ou códigos de erro brutos).
- **Verdade Offline (`OfflineVaultBanner`)**: Quando `!isOnline` ou `saveRes.offline || saveRes.queued`, **nunca** afirmar que os dados foram sincronizados com a nuvem. Informar claramente: *"Guardado na Caderneta Offline"* e exibir o contador real da fila `sigre_pending_outbox` no `OfflineVaultBanner`.
- **Desfazer Real (`onUndo`)**: Operações de preenchimento/edição em lote (como notas em grelha) devem capturar snapshot antes da mutação e oferecer o botão **"Desfazer"** no `SaveFeedbackProvider` (com restauração real de memória + persistência).
- **Ilusão do Trabalho Transparente (`ProcessingProgressDialog`)**: Exportações A4/PDF e processamentos pesados devem apresentar progresso em etapas reais, nunca um congelamento mudo da interface.

---

## 4. Momentos Assinatura & Missão Imediata por Cargo

- **`InstitutionalSealCard`** (`src/components/common/InstitutionalSealCard.tsx`): Todo acto oficial solene — submissão de Mini-Pauta pelo Professor, Homologação de Pauta pela Direcção, Aprovação de Candidatura pela DME e Emissão de Edital Municipal — culmina num selo institucional com **Código de Autenticidade SIGRE** (`SIGRE-YYYY-...`), assinatura digital do responsável, data/hora, rasto de auditoria (`wf.historico`) e **1 CTA primário + 1 CTA secundário** de próximo passo claro.
- **`RoleMissionCockpit`** (`src/components/common/RoleMissionCockpit.tsx`): A Home do SIGRE abre sempre com a missão imediata do cargo autenticado:
  - **Professor**: *"Caderneta de Hoje"* (1 clique directo para `'lancar-notas'` com a turma/disciplina pendente pré-seleccionada) + indicador tangível *"Integridade das Cadernetas"* (*Em Rascunho* → *Pronta para Selar* → *Selada pela Direcção*).
  - **Director de Escola**: *"Mesa da Direcção — Acções de Hoje"* (pautas a homologar, livro de ponto docente de hoje, comunicados DME) + progresso *"Fecho Trimestral da Escola"*.
  - **DME / Admin**: *"Radar Municipal do Dia"* (escolas em atraso, candidaturas pendentes com idade da mais antiga, edital municipal activo) + barra de cobertura.
- **Zero CTAs Cegos e Zero Cards Mortos**: Na Home do SIGRE (`sessionsData.ts`, `StatCards.tsx`, `App.tsx`) é **proibido** usar `actionText: 'Ver mais'` ou cartões com `isClickable: false`. Cada acção deve declarar exactamente o que acontece ao clicar.
- **Primeiro Minuto Sem Atrito**: `TeacherClassPage` abre directamente em `'lancar-notas'` para docentes com turma/disciplina/trimestre pré-seleccionados e barra compacta **Quick Switcher**; `PendingApprovalPage` usa verificação assíncrona real (sem `setTimeout` artificial) e checklist interactiva de preparação do cargo.

---

## 5. Checklist Obrigatória "The Gate" (3 Perguntas Antes de Qualquer Merge)

Antes de aceitar qualquer alteração de código ou interface no SIGRE, o engenheiro deve responder **SIM** às 3 perguntas abaixo:

1. **Consistência Visual e Estrutural:** *Todo o componente usa exclusivamente os tokens `--sigre-*` de `src/index.css`, os primitivos de `SigrePrimitives.tsx` (`ActionProgressButton`, `SoftTableShell`, `ModalShell`, `StatusPill`) e ícones `SigreIcon` (sem hexes soltos, sem `button.tsx` legado e sem novos `lucide-react`)?*
2. **Verdade Operacional e Confiança:** *Todos os feedbacks passam pelo `SaveFeedbackProvider` em português claro e humano, respeitando a verdade offline (`Guardado na Caderneta Offline` quando sem rede), sem `window.alert` e sem vazar termos técnicos (`Supabase`, `VITE_*`, códigos SQL)?*
3. **Missão Clara e Sem Atrito:** *Todos os botões, cards e momentos finais dizem exactamente o que acontece a seguir (zero `'Ver mais'`, zero cards mortos na Home, próximo passo explícito no `InstitutionalSealCard`) e a suite de testes (`npm test`, `npm run lint`, `npm run build`) passa 100% verde?*
