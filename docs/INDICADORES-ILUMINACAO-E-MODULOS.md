# Indicadores ambientais do CJV — recorte de iluminação (07/12/2026)

## Por que estudar iluminação?

O CJV é um **protótipo extensível de apoio à auditoria ambiental**, mas a aplicação de campo de dezembro concentra-se na **iluminação de ambientes selecionados**. A escolha busca um escopo mensurável no prazo disponível:

- cada sala fornece dados contáveis (total de lâmpadas; quantidades LED, fluorescentes e outras; funcionamento);
- os resultados podem ser vinculados a um identificador estável de ambiente no mapa;
- a composição tecnológica pode ser apresentada por sala, por bloco e pelo conjunto efetivamente levantado;
- as diferenças encontradas permitem identificar oportunidades de manutenção ou investigação para modernização.

A base conceitual para avaliar eficiência de lâmpadas deve considerar a **eficácia luminosa (lm/W)** e o serviço de iluminação efetivamente prestado. Segundo o Inmetro, a etiqueta ENCE e a eficácia luminosa ajudam a comparar produtos; **percentual de LED não é, isoladamente, uma nota de eficiência energética**.

Referências técnicas públicas:
- Inmetro — Orientações sobre eficiência de lâmpadas LED: https://www.gov.br/inmetro/pt-br/acesso-a-informacao/perguntas-frequentes/avaliacao-da-conformidade/lampadas-e-luminarias-led-portaria-inmetro-no-231-2026-consumidores/para-pagar-uma-conta-de-energia-mais-barata-devo-comprar-lampadas-e-luminarias-de-luz-201cfria201d
- Inmetro — Tabelas do Programa Brasileiro de Etiquetagem para lâmpadas: https://www.gov.br/inmetro/pt-br/assuntos/regulamentacao/avaliacao-da-conformidade/programa-brasileiro-de-etiquetagem/tabelas-de-eficiencia-energetica/lampadas/

Esta justificativa é **proposta metodológica para revisão pelo orientador**, não uma decisão institucional da UNIR.

## Organização dos módulos

| Tema | Estado nesta versão | Coleta de dezembro |
|---|---|---|
| Iluminação | Interface e prévia numérica de dados locais implementadas | **Principal: ambiente por ambiente na amostra aprovada** |
| Resíduos | Categoria identificada, formulário por ponto ainda pendente | Próxima frente, sem obrigatoriedade de ficha completa por sala |
| Água | Somente espaço de expansão na interface | Não exigida |
| Climatização | Somente espaço de expansão na interface | Não exigida |

As telas antigas de auditoria ainda exigem simplificação das etapas: apresentar o menu temático **não** significa que todo o fluxo novo de coleta está pronto.

## Indicadores de iluminação propostos

**Dados primários por ambiente:** data, ambiente, responsável, total de lâmpadas, número LED, fluorescentes, outras, funcionando, defeituosas, observações e fotografia quando necessária. Campos desconhecidos permanecem vazios; zero só pode ser usado após conferência.

**1. Participação LED por ambiente (%):** 100 × LED / total. Somente quando ambos forem válidos e o total for maior que zero.

**2. Participação LED no conjunto avaliado (%):** 100 × soma de LED / soma dos totais **dos mesmos ambientes** que têm total e LED válidos. Não calcular média simples dos percentuais das salas.

**3. Funcionamento (%):** 100 × soma de lâmpadas funcionando / soma dos totais dos ambientes com esses dois campos válidos.

**4. Cobertura do levantamento:** quantidade de ambientes com contagem válida e relação explicitada com a amostra definida. Não afirmar cobertura do campus todo com base no cadastro técnico atual (46 registros não conferidos).

**5. Consumo estimado de iluminação (futuro, condicionado à coleta):** kWh/dia = Σ(quantidade × potência em W × horas/dia) / 1.000. Potência e tempo de uso exigem origem, unidade e registro de fonte. A contagem de lâmpadas, sozinha, **não** demonstra consumo energético.

**Classificação baixo/médio/alto:** não implementar automaticamente antes de definir limites, variáveis e justificativa com o orientador. O mesmo vale para classificação geral de eficiência, sustentabilidade ou desempenho de um bloco.

## Implementação e limites de acesso

A v16.5.15 apresenta abas de temas, justificativa pública da escolha e resumo preliminar de iluminação na tela. Os números vêm **somente de registros locais da conta autorizada**, sem consulta agregada ao Supabase nem apresentação pública de respostas privadas. O sistema elimina duplicidade de ambientes por revisão mais recente e descarta incoerências quantitativas evidentes.

A prévia local inclui rascunhos e, portanto, **não é resultado científico final**. Para a entrega de 16/12, implementar: versão enxuta do formulário, consolidação de registros concluídos e autorizados no servidor, relatório de resultados, garantia de sincronização, amostra validada e cobertura documentada.

Nenhum dado real foi preenchido nesta alteração. A `main` e o banco de produção não foram modificados.


## v16.5.16 — coleta rápida de iluminação
Novas coletas usam identificação, iluminação e revisão (`collectionScope: lighting`). Rascunhos antigos e retificações de auditorias completas mantêm as nove etapas e respostas; retificações de coletas de iluminação mantêm o escopo específico. Total contado e revisão obrigatórios; contagens desconhecidas ficam em branco com justificativa; fotografia e conclusão textual opcionais. Não exige climatização, equipamentos, água, resíduos ou infraestrutura. Sem alterações de mapa, IDs, RLS, tabelas, publicação automática ou mecanismo de sincronização. Homologação em navegador, Android e servidor pendente.


## v16.5.17 — consolidação de iluminação
A prévia local permanece distinta dos resultados concluídos. A seção privada apresenta a última coleta concluída de cada ambiente cadastrado, exclui conflitos e contagens incoerentes, indica pendências de sincronização e agrupa por ambiente, bloco e conjunto. Percentuais ponderados usam somente ambientes com o respectivo numerador informado. A consulta remota explícita é somente leitura, restrita por RLS, conta e estado COMPLETED/sync_complete, sem combinar dados locais e remotos. Limite de 1.000 registros sinalizado. Ausência de amostra aprovada impede calcular cobertura percentual do campus. Sem alterações de banco, produção ou mapa. Teste real do servidor e navegador pendentes.


## v16.5.18 — apresentação e exportação acadêmica
Resultados concluídos passam a ter gráficos nativos de participação LED e funcionamento por bloco e conjunto, tabelas com contagens por ambiente, e dois CSVs (ambientes; blocos e conjunto). O CSV usa UTF-8 com BOM, separador ponto e vírgula, aspas escapadas e neutralização de fórmulas em textos; campos desconhecidos vazios, zero preservado. Exportação contém fonte, limite da consulta, exclusões, pendências, denominadores e cobertura de numeradores quando agregada. Sem nomes de auditor, observações, fotografias ou identificação de contas. Reconfirma a autorização antes de exportar, invalida o arquivo ao trocar de sessão/fonte e não combina fontes. Sem biblioteca externa, sem classificação automática, sem alterações de banco ou produção. Homologação real pendente.


## v16.5.19 — controle da amostra do TCC
Plano metodológico explícito: demais ambientes identificados + uma sala de aula representativa por bloco quando houver salas repetitivas. O sistema não escolhe automaticamente o representante. Enquanto houver grupos a definir, a amostra permanece em rascunho e o percentual de cobertura não é calculado. Cadastros com identificação pendente ficam fora do denominador. A tela privada mostra selecionados pelo critério, avaliados e pendentes usando apenas coletas concluídas válidas. Sem seleção fictícia, alteração de mapa, banco, produção ou GitHub Actions.


## v16.5.20 — amostra operacional fechada
Para encerrar o fluxo de coleta, foi adotado um critério operacional reproduzível para as salas de aula repetitivas: **a primeira sala cadastrada em ordem numérica de cada bloco**. Assim, os representantes ficam definidos como Sala 2 (Bloco A), Sala 12 (Bloco C) e Sala 18 (Bloco D). Os demais ambientes identificados permanecem incluídos conforme a regra já registrada. Ambientes com identificação pendente continuam fora do denominador. Com todos os grupos representativos resolvidos, o sistema libera a cobertura da amostra (avaliados concluídos válidos / ambientes selecionados), sem chamar esse percentual de cobertura do campus inteiro.
