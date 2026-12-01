# Prioridade 5 — Validação da coleta, estados e retificação rastreável

Data: 01/12/2026. Código de testes: v16.5.11. Branch: `fix-cjv-prioridade5-validacao-coleta-20261201`.

## Proteções adicionadas

**Integridade de valores.** `audit-validation.js` valida todas as quantidades inteiras não negativas do formulário, sem converter vazio em zero. Rejeita texto inválido, valores fracionários em contagens, notação exponencial para quantidades, Infinity/NaN e inteiros fora de `Number.isSafeInteger`. Medições e estimativas devem ser números finitos; exceto temperatura, não podem ser negativos. Faixas conservadoras de conferência detectam possíveis enganos de unidade/digitação: temperatura -50 a 70 °C, ruído 0 a 200 dB e iluminância 0 a 200.000 lux. Essas faixas **não** constituem critério científico de conformidade ou classificação ambiental.

**Coerência interna.** Impede que a soma LED + fluorescente + outras ultrapasse o total, e exige correspondência quando as três categorias foram informadas. Proíbe “funcionando + defeituosas” acima do total e respostas contraditórias sobre quantidade de aparelhos de ar-condicionado. Quantidades não medidas podem ficar em branco, com justificativa em Observações; nunca preencher zero por suposição. A estimativa de consumo ou de potência requer memória do cálculo; a presença de medições exige fonte válida (`OBSERVED`, `MEASURED`, `REPORTED`, `DOCUMENT`, `ESTIMATED`). Uma não conformidade precisa de descrição e prazo válido, se informado.

**Preservação de rascunhos.** Campos preenchidos parcialmente continuam salvando. Ao avançar numa etapa com valores inconsistentes, o aplicativo mostra erros e retorna ao campo. A conclusão requer todas as sete revisões, responsável, data válida, conclusão geral e coerência das respostas. Mesmo que a função de sincronização seja chamada diretamente pelo aplicativo, ela verifica novamente registros `COMPLETED` antes de enviar a RPC, tanto para a conta proprietária quanto para participante autorizado. Semântica: `SYNCED` significa registro transmitido/confirmado; `reviewedSteps` representa revisão de conteúdo; `COMPLETED` indica conclusão; não são sinônimos.

**Número inválido no HTML.** Quando `input[type=number]` sinaliza `validity.badInput`, o aplicativo não usa a string vazia que alguns navegadores repassam ao `FormData`. Impede avançar, concluir, anexar foto ou fechar o editor com esse conteúdo não interpretável; o valor anterior persiste no modelo local. A troca de sessão ainda precisa ocultar a interface imediatamente, mas sinaliza a falha de captura e mantém a proteção de quarentena da prioridade 4. A suspensão abrupta de navegador não é substituto de backup.

## Retificações de auditorias já concluídas

A opção “Registrar retificação em nova auditoria” aparece no histórico para o responsável por um registro `COMPLETED`, com `SYNCED` e revisão remota confirmada. Exige conexão, verificação da conta, justificativa de 12 a 500 caracteres e confirmação explícita. Não abre a auditoria concluída para edição.

A retificação inicia um **novo** registro com `auditId` distinto, campo `correctionOfAuditId` apontando para a original, `correctionReason` e `correctionCreatedAt`. Dados, evidências e não conformidades originais **não** são copiados nem removidos. O novo rascunho precisa passar por todos os passos. A unicidade de auditoria ativa por sala continua sendo aplicada: se já houver uma ativa, não criar outra.

O vínculo e a justificativa são exibidos no editor, histórico e detalhe privado. Não existe mesclagem automática nem substituição de publicação. Se a original foi publicada, o administrador deve avaliar como publicar o novo resultado e preservar a rastreabilidade. Não considerar a retificação um laudo ou corrigenda institucional automática.

## Evidências, limitações e homologação

- Novo arquivo de teste: `tests/validacao-e-retificacao-v16-5-11.test.cjs` com 24 cenários. **24/24 aprovados em simulação de JavaScript V8.**
- Regressões verificadas em V8: 9 casos em `tests/varredura-final-v16-5-3.test.cjs` e 9 em `tests/auditoria-integridade-v16-5.test.cjs`; ambos **9/9** após adaptar o mock de backup ao snapshot único da prioridade 3.
- Executar no checkout local, sem GitHub Actions: `node --test tests/*.test.cjs`. Ainda não foi possível comprovar essa suíte integral em Node ou os testes reais de IndexedDB, câmera e Android.
- **Limite de segurança:** este trabalho valida o formulário e os envios realizados pelo código do aplicativo; as RPCs do PostgreSQL ainda não aplicam estas novas regras numéricas/retificações como política de banco. Um cliente malicioso pode tentar contornar validação de navegador. A validação de backend, com testes de ADMIN/AUDITOR e backup do projeto, deve ser homologada antes de usar o sistema como única fonte de evidências.
- Não alterar a `main`, o banco real, políticas RLS ou registros concluídos sem backup e aprovação. Não executar GitHub Actions.
- As faixas de medição são filtros conservadores para erros de digitação, não limites de legislação ou índice de sustentabilidade. Metodologia, amostragem, instrumento e indicadores exigem validação acadêmica.

## Aceite em ambiente real

1. Testar formulário com valores inválidos, decimais em contagens, campo numérico temporariamente inválido, zerado e em branco, inclusive mobile.
2. Reabrir rascunho inválido e verificar que nenhuma resposta anterior foi descartada.
3. Concluir uma coleta fictícia válida e verificar `COMPLETED`, `SYNCED` e etapas revisadas separadamente.
4. Tentar concluir com incoerências; nenhum registro deve ser publicado nem concluído.
5. Criar uma retificação de uma auditoria fictícia concluída/sincronizada, com novo ID, motivo preservado, sem copiar ou modificar a original.
6. Simular criação concorrente na mesma sala; não permitir dois rascunhos ativos.
7. Testar conta revogada, colaboração sem aprovação e mudança de sessão durante criação de retificação.
8. Confirmar com acesso real que o banco preserva a revisão anterior e rejeita alterações indevidas em auditorias concluídas.
9. Validar regressões em Node, Chromium desktop e Android, e restaurar backup real isolado antes da liberação definitiva.

**Estado:** correções implementadas e testadas em simulação na branch v16.5.11. Não homologado nem publicado em produção.
