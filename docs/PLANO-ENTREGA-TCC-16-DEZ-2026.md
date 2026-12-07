# Plano de entrega do CJV e preparação do TCC — 07/12/2026 a maio/2027

**Meta de produto:** em **16 de dezembro de 2026**, ter o protótipo estabilizado, publicado somente após autorização, com **100% das auditorias da amostra efetivamente aprovada preenchidas com dados reais, validados e exportáveis**. Não é promessa de censo de 100% das salas do campus. Cada indicador precisa de fonte clara; informações não obtidas devem ser marcadas como não avaliadas, não imputadas ou inventadas.

**Meta acadêmica:** até **31 de janeiro de 2027**, ter texto completo do TCC para envio ao orientador. **Fevereiro a abril:** orientações, ajustes, adequação ABNT e preparação da apresentação. **Maio:** defesa prevista, conforme cronograma oficial a confirmar.

## Escopo congelado a partir de 07/12

### ESSENCIAL
- Mapa confiável e utilizável no celular, com ambientes, posições e rótulos conferidos.
- **Iluminação por ambiente:** total de lâmpadas, LED, fluorescentes, outras, em funcionamento, defeituosas, observações e potência/horas somente se documentadas.
- **Resíduos por pontos do campus:** lixeiras, identificação, segregação, tipos observados e fotos. Não repetir um inventário completo em cada sala.
- Coleta rápida com identificação, data e evidências. Manter outros módulos no código somente para expansão futura.
- Fotografias e observações identificadas, com vínculo seguro com a auditoria.
- Dados inseridos **no site** e sincronizados, com identificação de fonte de medição/estimativa e conferência de divergências.
- **Indicadores por sala e gerais:** total de lâmpadas, participação LED e percentual em funcionamento. Consumo da iluminação apenas como estimativa, quando potência e horas de uso forem comprovadas. Exibir cobertura da amostra e agregação por bloco/campus, sem confundir amostra com censo.
- **Resíduos:** indicar pontos vistoriados, tipos observados e presença de segregação; não afirmar massa gerada sem medições.
- Visualização de resultados, tabelas, gráficos, relatório exportável e dados CSV utilizáveis nos capítulos de resultados/discussão.
- Autenticação, preservação de rascunhos, funcionamento com conexão instável, backup real e recuperação verificada.
- Homologação de coleta no desktop e Android, inclusive foto, logout, falha de rede e reabertura.

### FORA DO ESCOPO DE DEZEMBRO
- **Patrimônio/tombos/inventário de bens**: já retirado da interface; dados antigos preservados.
- **Climatização, equipamentos, água, temperatura e infraestrutura completa:** fora do formulário essencial de dezembro, com estrutura técnica preservada para expansão.
- Novas páginas que não contribuam diretamente com dados, segurança e resultados da amostra.
- Pontuação/semáforo de sustentabilidade sem indicadores e critérios aprovados pelo orientador.
- Consumo real de energia, água e papel sem dados institucionais ou método transparente. Em caso de ausência, manter *não mensurado* ou retirar a métrica dos gráficos finais, nunca preencher zero.
- Integrações novas e sofisticadas que aumentem o risco de falha na entrega.

## Cadastros e revisão de integridade ANTES da coleta

Inventário técnico da branch v16.5.11 em 07/12: `AUDIT_DATA.environments` possui **46 registros**, incluindo **7 do agrupamento 'bloco-salas-23-26'** (4 salas + 3 pontos de apoio), com divergência entre orientações anteriores e o arquivo `AGENTS.md` (que registra confirmação posterior dessas salas). **Não excluir automaticamente:** conferir a planta antes da definição amostral. **Bloco K** consta como pendente. Esses 46 registros **não** equivalem a 46 espaços físicos confirmados ou 46 auditorias obrigatórias. O mapa/ficha precisam ser reconciliados com o levantamento real antes de definir a amostra. **Não apagar IDs nem resultados preexistentes automaticamente.** Confirmar correspondência com a planta e decidir com o orientador quais ambientes entram na amostra.

No Supabase, a verificação somente leitura de 07/12 registrou **3 auditorias IN_PROGRESS, 0 COMPLETED, 1 evidência fotográfica, 44 revisões**; nenhuma coleta final deve ser considerada concluída sem validar esses dados.

## Cronograma diário e critério de aceite

| Data | Entrega do sistema | Entrega dos dados/metodologia |
|---|---|---|
| **07/12 (seg)** | Retirar patrimônio da UI/PWA; delimitar escopo, listar bloqueadores e checar ambiente de testes | Fechar a relação de ambientes, conferir divergências 23–26/Bloco K e definir amostra de iluminação e pontos de resíduos |
| **08/12 (ter)** | Simplificar o formulário de iluminação, preparar registros de resíduos por ponto e preservar backup, offline e sincronização | Confirmar com orientador o recorte amostral e campos necessários; preparar formulário de contingência fora do site |
| **09/12 (qua)** | Concluir indicadores por sala e gerais, relatórios CSV/PDF, filtros por bloco e correções críticas | Teste piloto com dados explicitamente fictícios, instrumentos e fotos autorizadas |
| **10/12 (qui)** | Verificar piloto Android e restauração/sync entre dispositivos | **Iniciar coleta real** de salas representativas dos blocos |
| **11/12 (sex)** | Correções decorrentes do piloto; congelar novas funcionalidades opcionais | Contar lâmpadas na amostra e registrar os pontos de resíduos previstos, sem inventário de equipamentos |
| **12–13/12 (sáb–dom)** | Organizar indicadores, relatórios e revisão de inconsistências, sem depender de acesso ao campus | Conferir registros e imagens coletados; preparar lista precisa de lacunas para segunda ida |
| **14/12 (seg)** | Resolver pendências prioritárias do app e do relatório | Segunda ida ao campus para **coletar faltantes**, confirmar medições/quantidades e revisar amostra |
| **15/12 (ter)** | Homologar exportações, PDF, CSV, permissões, PWA e backup | Encerrar digitação e revisão dos dados reais; gerar tabelas e resultados definitivos |
| **16/12 (qua)** | Teste final, conferência do banco e publicação **após autorização explícita** | **100% da amostra aprovada preenchida** e material de resultados exportado e guardado em duas cópias |

**Pontos de parada:** se o aplicativo ainda não for seguro em 09/12, usar fichas locais ou planilha de contingência na coleta, preservar os dados primários e importar somente após verificação. Não sacrificar o levantamento de campo para construir novas funcionalidades. Se uma informação não puder ser obtida até 16/12, registrar a limitação e discutir seu efeito no TCC; não completar artificialmente.

## Depois do dia 16 — a escrita

- **17–19/12:** conferir arquivo final de dados, salvar cópias externas, obter imagens de telas e organizar referências e formulários.
- **20/12 a 10/01 (recesso estimado):** redigir Introdução, Problema/Justificativa, Objetivos, Referencial Teórico e Metodologia, sem depender de novas coletas.
- **11–20/01:** redigir Resultados e Discussão usando tabelas, gráficos, mapas e dados já exportados.
- **21–31/01:** redação de Conclusão, Resumo, revisão de citações/referências e padronização ABNT; entregar versão integral ao orientador.
- **Fevereiro:** correções sugeridas pelo orientador e versão pronta para entrega acadêmica, observando regras do curso.
- **Março–abril:** preparação de slides, fala, ensaios, leitura crítica e ajustes finais.
- **Maio:** apresentação do TCC, conforme data efetiva definida pela instituição.

## Critério formal de “100% pronto em 16/12”

- [ ] Escopo final sem patrimônio, mapa e lista de ambientes realistas, IDs preservados.
- [ ] Amostra documentada com justificativa metodológica.
- [ ] **Todas as unidades da amostra efetivamente medidas/observadas** com data, responsável e fonte.
- [ ] Cada auditoria da amostra concluída e confirmada no banco; anexos íntegros e localizáveis.
- [ ] Quadro de LED, fluorescentes, funcionamento e índices por sala/campus (com cobertura declarada), além de resíduos por ponto, exportável sem generalização indevida.
- [ ] Relatório e gráficos das informações efetivamente coletadas, com unidades e limitações.
- [ ] Fluxo Android/desktop homologado, testes Node executados localmente e funções ADMIN/AUDITOR verificadas.
- [ ] Backup criptografado do banco+Storage e restauração verificada em ambiente isolado.
- [ ] Versão final autorizada na produção, com recurso de reversão e cópia das evidências.
- [ ] Diretório de apoio à redação: tabelas, gráficos, metodologia da amostra, capturas da interface e lista de referências.

Responsabilidades: **desenvolvimento/testes** na branch isolada; **coleta presencial e conferência dos dados** com os pesquisadores; **definição e validação da amostra/indicadores** com o orientador. Nenhuma data garante a conclusão sem os dados e a autorização institucional.

**Regras de segurança:** não apagar registros reais ou legados, não mexer em `main` sem aprovação explícita, não criar/ativar GitHub Actions ou CI/CD e não executar alterações destrutivas no Supabase.

## Bloqueadores técnicos confirmados — resolver antes de depender dos resultados

1. **Indicadores apenas locais:** `campus-insights.js` atualmente soma LED/fluorescentes consultando `AUDIT_STORAGE.listAudits()` do navegador atual. Ainda **não** representa automaticamente os dados consolidados disponíveis no Supabase em outros dispositivos. Antes da entrega, implementar visão agregada autorizada, com recorte da amostra, origem dos dados, duplicidade removida por ambiente e relatório consistente. Não mostrar contagem local como total geral do campus.
2. **Relatório final para a redação:** o código atual do mapa não apresenta uma rotina própria completa de exportação analítica PDF/CSV por ambiente/bloco para os resultados do TCC. Tratar esse requisito como **bloqueador prioritário** para 09–15/12, não como melhoria estética.
3. **Mapa vs instrumento de coleta:** conferir os sete registros do agrupamento 23–26 e a divergência com o `AGENTS.md` antes de definir a amostra. Não apagar registros reais ou fictícios já existentes: primeiro identificar e documentar quais locais devem ser excluídos ou corrigidos e ajustar seus IDs de forma não destrutiva.
4. **Banco existente:** só há 3 auditorias `IN_PROGRESS` e 0 `COMPLETED` na checagem de 07/12. Nenhum documento pode declarar “dados completos” só porque o ambiente está cadastrado ou sincronizado.
5. **Disponibilidade do campus:** garantir horários, entrada e consentimento para fotografias com antecedência. Atraso no acesso presencial é risco maior que pequenos ajustes de design.

Todos esses bloqueadores são requisitos reais, não itens já concluídos.

## Situação da revisão de código em 07/12/2026

**Limpeza de legibilidade: 10/10 grupos de módulos revisados.** Foram reorganizados trechos de mapa, cadastro, indicadores, auditoria, validação, sincronização, armazenamento, backup, restauração e ajuda. Na seleção executada, **42/42 testes passaram em simulação JavaScript V8**, com sintaxe verificada em **14 arquivos JS**. Ainda faltam testes completos no Node, navegador, IndexedDB real, Android e recuperação externa. Essa etapa concluída **não significa que o site ou os dados de campo estejam 100% prontos**.

Próximos marcos para a entrega: (1) escopo definido; (2) coleta simplificada; (3) indicadores por sala e campus; (4) relatório/exportações; (5) dados reais da amostra inseridos e conferidos; (6) homologação, backup e autorização para produção. Avaliar cada marco apenas quando comprovado.


## Entrega parcial de 07/12 — painel por módulos (v16.5.15)

**Implementado na branch isolada de testes:** escolha entre Iluminação, Resíduos, Água e Climatização; iluminação como tema inicial; explicação pública da escolha das lâmpadas; resumos preliminares de contagem/percentuais LED e funcionamento por ambiente e no dispositivo da conta autorizada. As outras categorias não simulam medições. O assistente de perguntas frequentes explica o recorte e os módulos futuros. Criados testes de coerência, autorização e interface.

**Ainda não implementado:** formulário simplificado sem etapas antigas obrigatórias, sistema de resíduos por pontos, consolidação real de todos os dispositivos no Supabase, relatórios finais, classificação metodológica e publicação da versão estável. **Prioridade imediatamente seguinte: simplificação do formulário de iluminação**, antes de iniciar a coleta de campo. O percentual total do projeto não deve ser aumentado apenas por ter a navegação temática pronta.
