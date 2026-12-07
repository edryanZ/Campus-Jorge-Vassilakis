# Regras das auditorias ambientais

Fluxo do protótipo: identificar o ambiente, consultar ocupação/autorização, criar ou reabrir rascunho, preencher dados, anexar evidências e revisar as etapas antes de concluir. Os registros privados não devem ser publicados automaticamente.

Os estados atuais incluem `DRAFT`, `IN_PROGRESS` e `COMPLETED`. Auditorias concluídas são tratadas como imutáveis no armazenamento local. Reabrir, corrigir ou criar versão posterior exige procedimento explícito e preservação de histórico.

A validação da conclusão exige identificação do auditor, data válida, conclusão geral e confirmação de revisão das seções previstas em `audit-validation.js`. Registro não avaliado deve ser justificado: jamais transformar ausência de medição em zero, suposição ou índice automático.

O proprietário mantém seus IDs e evidências; colaboração autorizada deve usar a RPC específica, com revisão e conflitos preservados. Não sobrescrever automaticamente uma cópia com `LOCAL_ONLY`, `PENDING`, `ERROR` ou `CONFLICT` por uma versão remota.

Antes de alterar a gravação, executar testes de fechamento, foto pendente, conclusão, reconexão, sincronização com falha e alternância de conta.


## Concorrência local
Não deixar uma aba desatualizada substituir respostas da outra aba. Antes de salvar ou concluir, comparar a mutação persistida e a esperada. Em divergência, preservar os snapshots das duas edições em uma única transação, não enviar para o Supabase automaticamente e bloquear o editor antigo. O auditor pode conferir as duas cópias no histórico e reconhecer expressamente que quer manter a versão principal. Isso **não** equivale a mesclar automaticamente dados: campos adicionais devem ser transcritos com revisão humana. A operação nunca deve apagar registros de conflito.


## Autorização e edição compartilhada — prioridade 4
O cache de autorização offline pode permitir apenas a continuidade da coleta local previamente autorizada, nunca funções ADMIN. A revogação online é decidida pelo banco e revalidada ao retornar à aba. Como o dispositivo sem conexão não recebe revogação instantânea, não alegar acesso revogado em tempo real sobre dados já armazenados localmente. Login não deve disparar envio pendente antes da confirmação da sessão e identidade; operações agendadas da conta anterior devem ser canceladas ao mudar de usuário. Colaboração precisa manter ID do proprietário e exigir a RPC com participação APPROVED; funções de ADMIN exigem perfil ativo com role ADMIN no servidor.


## Prioridade 5 — Coerência de respostas e retificações

Antes de avançar com valores incoerentes ou concluir, verificar quantitativos inteiros e não negativos, soma de tipos de lâmpadas, unidades de climatização, medição finita, fontes e base de cálculo das estimativas. Não transformar branco em zero; registros parciais são preservados como rascunho. Números inválidos no navegador não podem substituir silenciosamente um valor já salvo. Etapa marcada como revisada não equivale à aprovação da auditoria; sincronização confirma transmissão e não qualidade de preenchimento.

Auditoria `COMPLETED` permanece imutável. A retificação é outra auditoria para a mesma sala, com novo identificador, `correctionOfAuditId`, motivo e data. Somente o responsável pela original concluída e sincronizada pode iniciar o processo online, após conferir que não há auditoria ativa concorrente e confirmar justificativa. Não copiar automaticamente respostas/fotos nem substituir uma publicação anterior sem revisão institucional.


## v16.5.16 — coleta rápida de iluminação
Novas coletas usam identificação, iluminação e revisão (`collectionScope: lighting`). Rascunhos antigos e retificações de auditorias completas mantêm as nove etapas e respostas; retificações de coletas de iluminação mantêm o escopo específico. Total contado e revisão obrigatórios; contagens desconhecidas ficam em branco com justificativa; fotografia e conclusão textual opcionais. Não exige climatização, equipamentos, água, resíduos ou infraestrutura. Sem alterações de mapa, IDs, RLS, tabelas, publicação automática ou mecanismo de sincronização. Homologação em navegador, Android e servidor pendente.
