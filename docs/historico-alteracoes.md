# Histórico de alterações

## v16.5.4 — Retomada de rascunhos e preservação de respostas (16/11/2026)

- Na retomada, o sistema identifica quando o rascunho tem apenas a data e hora automáticas e explica que isso não representa respostas de coleta. O histórico e o formulário agora mostram avisos claros; o aviso estático "Pronto para iniciar" não permanece indevidamente ao consultar o histórico ou retomar.
- A recuperação remota não pode substituir automaticamente uma auditoria local preenchida por um payload remoto sem respostas, mesmo quando a cópia local aparece como sincronizada.
- Quando essa divergência é detectada no pull do Supabase, são preservados snapshots locais e remotos no mecanismo de conflitos; nenhuma resposta ou fotografia é excluída automaticamente.
- A confirmação de sincronização também preserva os dados locais e marca conflito se a resposta remota vier sem as respostas que ainda estão no navegador.
- Teste de regressão: `tests/retomada-rascunho-v16-5-4.test.cjs`. Testes com dados fictícios e simulação de transação; validação de navegador Android e endereço público permanece necessária.
- Diagnóstico somente leitura de BLOCO-A-SALA-2: as seis revisões do Supabase até 16/11/2026 têm só data e hora na identificação, sem respostas adicionais. Isso não comprova ausência de um rascunho mais completo no IndexedDB de outro dispositivo.
- Nenhuma alteração de banco, migração, permissões ou registros reais faz parte desta correção.


## 2026-11-14 — Varredura final de código e segurança (v16.5.3, somente testes)

- `audit-app.js`: confirmação de auditoria serializada para impedir duplo clique e gravações concorrentes. Reações a respostas remotas verificam identidade/ambiente antes de atualizar a tela. A troca de conta invalida solicitações administrativas antigas e limpa nomes/e-mails da interface.
- `audit-remote.js`: edição compartilhada confirma que a conta ainda é a mesma depois do RPC, impedindo vincular um registro consultado com identidade anterior à conta atual.
- `sw.js`: cache v16.5.3, com bloqueio também de recursos estáticos que contenham parâmetros na URL.
- `tests/varredura-final-v16-5-3.test.cjs`: 9 cenários, incluindo concorrência na conclusão, troca de conta, listas administrativas antigas e RPC compartilhada.
- Nove documentos de orientação requeridos por `AGENTS.md` foram restabelecidos, sem dados inventados, medições presumidas ou aprovação científica implícita.
- Testes estruturais e de comportamento simulados: **66 aprovados** nas sete suítes disponíveis. Sem execução real de `node --test`, câmera, login em produção ou Playwright.
- Não houve alterações nos dados, políticas RLS, branches de produção, deploy ou Actions. A versão publicada continua independente desta branch.


## 2026-11-14 — Limpeza adicional: sincronização parcial, troca de salas e cache seguro

- `audit-remote.js`: depois de enviar auditorias pendentes, falhas de `pullRemote()` não anulam o resultado dos envios. Incluído `recoveryError` distinto e indicação `ALREADY_SYNCING` para evitar mensagem enganosa de falha geral.
- `audit-app.js`: texto de sincronização distingue envio de download; a abertura de auditoria ignora retornos tardios quando outra sala/tela está ativa, sem regravar o formulário errado.
- `sw.js`: navegações interceptadas limitadas a caminhos explícitos do aplicativo; páginas desconhecidas não são capturadas; respostas de navegação com parâmetros de autenticação na URL não são salvas no Cache Storage; cache atualizado para `v16-5-2`.
- `tests/limpeza-estabilidade-v16-5-2.test.cjs`: 5 cenários de regressão novos (troca de salas, sincronização com recuperação indisponível, concorrência, PWA e sintaxe).
- 57 verificações totais de lógica e estrutura aprovadas em simulação JavaScript. Não houve testes de dispositivo real, autenticação de duas contas ou implantação.
- Mantidos todos os rascunhos, evidências, identificadores, políticas Supabase e `main`.


## 2026-11-14 — Revisão de código, desempenho, segurança e interface (branch de testes)

- `audit-app.js`: a captura do formulário agora ignora valores e confirmações idênticos, reduzindo mutações, gravações no IndexedDB e sincronizações desnecessárias. Trocar de etapa sempre cria mutação distinta para impedir confirmação tardia de uma etapa antiga.
- Interface de acesso: envio de login e sincronização protegido contra cliques duplicados. A renovação automática do token não reconstrói a interface e listas administrativas quando a conta não mudou.
- Central de Auditorias: pesquisa com atraso controlado de 130 ms para evitar reconstruir centenas de cartões a cada tecla; temporizador cancelado ao fechar e trocar de conta.
- `audit-storage.js`: removido o método `exportAll` antigo que omitía os bytes das fotografias, substituído pelo backup ZIP completo já disponível. Nenhum registro IndexedDB foi alterado.
- `audit-remote.js`: removida a função `currentUser` sem consumidores na aplicação, que causaria consulta Auth adicional desnecessária se invocada. RLS do Supabase permanece a autoridade sobre permissões.
- `patrimonio.js`: o cadastro permanece aberto durante `TOKEN_REFRESHED` e `INITIAL_SESSION` da mesma conta; fecha ao sair/trocar de usuário. Foco retorna ao acionador ao fechar; CSV é acionado por link temporário anexado ao documento para maior compatibilidade móvel.
- `audit-validation.js`: conferência de data também valida calendário real, rejeitando meses/dias impossíveis sem inventar informações de auditoria.
- `audit-backup.js`: verifica novamente a identidade após montar o arquivo ZIP e recusa exportação caso a conta tenha mudado durante a geração.
- `app.js`: o comando Fixar mapa passa a fixar de fato sem perder o enquadramento, e Visão geral continua restaurando a planta. Painel móvel vazio é ocultado da navegação assistiva.
- `sw.js`: cache limitado a recursos explícitos do aplicativo, descartando apenas caches próprios de versões antigas; falhas de gravação no Cache Storage não impedem que um recurso de rede seja exibido.
- `styles.css`: regras mobile consolidadas sem remover breakpoints relevantes; controles do mapa maiores, foco de teclado destacado, animações reduzidas conforme preferência do sistema.
- Testes de regressão preservados e ampliados em `tests/refino-performance-seguranca.test.cjs`.
- Nenhum commit foi feito na `main`, nem deploy, alteração de estrutura SQL, edição de dados reais, exclusão de fotos ou mudança de permissões.


## 2026-11-13 — Terceira rodada: proteção de coleta, backup e RLS corretamente identificado

- Confirmado por consulta a pg_policies que regras *v161_active* são RESTRICTIVE e não ampliam acesso. Testes SQL de ADMIN e AUDITOR retornaram 3 e 0 auditorias de outro proprietário, respectivamente. Banco real não foi alterado.
- Arquivo SQL anteriormente proposto e inseguro substituído por aviso sem DDL e relatório de segurança corrigido.
- Validação de revisão explícita de sete seções; formulário incompleto não pode ser concluído. Coletas legadas preservadas para revisão.
- Salvamento iniciado ao ocultar/fechar a página e aviso ao deixar a aba com alterações em aberto.
- Backup ZIP local de auditorias, fotografias e conflitos da conta autorizada, com aviso de ausência de bytes e sem sincronização nem restauração automática.
- pullRemote passa a recuperar automaticamente apenas auditorias do proprietário, sem copiar privacidade de outros ao celular do ADMIN.
- Módulos adicionados ao cache da PWA e documentação atualizada; main e dados Supabase preservados.


## 2026-11-13 — Segunda rodada: início de indicadores e tombos

- Novo módulo de indicadores lê resumos de iluminação e instalações hidráulicas já coletados no dispositivo, somente após autorização da conta, sem criar classificações ambientais ou consumo fictício.
- Cadastro auxiliar de tombos: descrição, etiqueta, ambiente confirmado, estado e observações; IndexedDB independente e vinculado à conta, com prevenção de duplicatas na mesma conta e dispositivo.
- Identificação explícita de que não se trata de inventário oficial, não há sincronização de tombos e os indicadores não são consolidados.
- Inventário pode ser filtrado por sala e exportado em CSV; nenhum tombo real foi pré-cadastrado.
- Encontradas políticas de RLS amplas no banco: frontend passou a filtrar consultas privadas pelo dono quando a conta não é ADMIN. Proposta de correção no servidor documentada em docs/seguranca; não aplicada ao banco real.
- Cache do aplicativo atualizado para v16.4 com os novos arquivos; visual mobile adaptado.
- Dados reais, Supabase e main preservados; validação end-to-end segue necessária.


## 2026-11-13 — Primeira rodada: painel, navegação e acesso a auditorias

- Novo resumo abaixo do cabeçalho: energia, água, papel, auditorias e patrimônio. Sem inventar indicadores ou tombos: estados ainda não mensurados estão identificados.
- Mapa inteiro como visão inicial, travado por padrão em telas até 820px; opção explícita para explorar, retorno à visão geral, seletor de salas e detalhes em painel inferior. Indicadores horizontais compactos no mobile para manter a planta visível desde a abertura.
- Corrigido o cálculo do foco da sala e a transformação do zoom sob a proporção real do SVG; limites de arrasto impedem perder o campus fora de vista.
- Consulta de auditorias e busca remota utilizam a sessão existente, evitando chamadas repetitivas desnecessárias ao Auth. Consultas relevantes têm limite de espera com erro explicativo, sem gerar rascunhos duplicados. Permissões continuam verificadas no Supabase e sob RLS.
- Central permite abrir diretamente o registro remoto autorizado selecionado, inclusive para administrador, sem precisar depender apenas do histórico genérico da sala.
- Tela de conta adiciona revalidação manual de permissões, com mensagens de erro sem apagar registros locais.
- Nenhuma alteração SQL, nenhuma publicação de auditoria, nenhuma modificação dos registros reais, nenhuma mudança na main ou deploy automático.
- Validação de login, políticas de leitura e desempenho percebido requer teste em navegador autenticado antes de publicação.


## 2026-10-28 — Revisão v16.2.4: proteção de salvamento, sincronização e evidências

- Nova branch isolada `fix-auditoria-sincronizacao-v16-2`; `main` e o domínio principal não promovidos.
- Corrigido o retorno prematuro de sucesso de operações de escrita do IndexedDB.
- Adicionada persistência atômica de confirmações remotas, preservando edições locais posteriores.
- Corrigida substituição do formulário por respostas antigas de sincronização e reforçado o aviso de falha de armazenamento.
- Corrigida a confirmação de vínculo de fotografias e o tratamento de falha ao concluir uma auditoria.
- Atualizado o cache do service worker para `campus-auditoria-v16-2-4`.
- Política `audit_evidence_insert_owner` corrigida no Supabase original para verificar o identificador da evidência, e não o da auditoria.
- Auditoria real e evidência anterior preservadas: um registro, 33 revisões e uma evidência após a mudança.
- Testes simulados de armazenamento e sincronização (responsável e participante) aprovados; teste humano ponta a ponta continua obrigatório.

Ver: `docs/revisao-sincronizacao-v16-2-2026-10-28.md`.

> Esta entrada foi criada nesta branch para registrar mudanças auditáveis; versões anteriores permanecem documentadas no README e nos relatórios existentes.

## 2026-10-29 — Continuação da revisão v16.2

- Não conformidades agora são salvas ao registrar, com descrição obrigatória e limpeza dos campos.
- Datas e horários de campo usam o relógio local; campos ambientais de medição aceitam decimais.
- Operações de salvamento são serializadas; fechar não ignora uma edição pendente.
- Troca de contas oculta o editor e a Central de Auditorias da conta anterior.
- Evidências pendentes são aguardadas antes da conclusão, do fechamento e da saída.
- Testes de regressão adicionados em `tests/auditoria-v16-2.test.cjs`; seis verificações executadas em ambiente de teste JS compatível.
- Service worker atualizado para `v16-2-5`; `main` e dados da Sala 1 preservados.

Relatório complementar: `docs/revisao-sincronizacao-v16-2-2026-10-28.md`.

## 2026-10-29 — Segurança adicional, recuperação offline e regressões

- Pull remoto preserva atomicamente rascunhos pendentes e a identidade de colaboradores.
- Registros com estado `CONFLICT` deixam de ser enviados automaticamente.
- Continuação offline com autorização recente durante indisponibilidade do Supabase, sem criar novas auditorias sem validação do servidor.
- RPC de participação compartilhada corrigida para sinalizar `sync_complete` somente após checagem de evidências; revisão técnica adicional registrada pelo trigger.
- `tests/auditoria-sync-policies.test.cjs` adicionado; GitHub Actions Node 22 configurado apenas na branch de correções.
- Cache atualizado para v16.2.6.
- Proteções testadas com dados fictícios, sem mutação da Sala 1 real. Ver relatório de revisão.

## 2026-11-11 — Revisão v16.3: acesso rápido, histórico completo e preservação de dados

- O botão de auditoria abre feedback imediato de carregamento e permite retomar o rascunho já armazenado no dispositivo sem aguardar toda a sequência de consultas remotas.
- Para iniciar uma auditoria nova, a consulta de ocupação ocorre paralelamente à busca do rascunho remoto, preservando as verificações de unicidade e participação.
- Removida a tentativa recorrente de executar a RPC ausente `resume_or_create_active_audit` no Supabase original; novas auditorias usam `sync_audit` e o índice único existente por ambiente.
- Login não espera upload de pendências; eventos de autenticação são tratados após o callback do SDK, evitando bloqueio da sessão; consultas de perfil simultâneas são compartilhadas, com cache positivo curto, revalidação explícita e timeout.
- Histórico e Central exibem primeiro dados locais; o servidor é consultado em segundo plano, sem mesclar automaticamente rascunhos ou apagar alterações locais. Histórico distingue versão local e revisão do Supabase.
- Consulta do IndexedDB otimizada com índices por ambiente e auditoria, incluindo recuperação após bloqueio de abertura em outra aba.
- Fechamento e troca de tela capturam alterações do formulário, aguardam gravação e preservam evidências pendentes.
- Renovado cache PWA e acrescentados testes de abertura, RLS, autorização, concorrência, histórico, documentos e preservação local.
- As auditorias reais no banco do campus não foram modificadas nesta rodada. As Salas 2 e 16 permaneciam na revisão 3, com apenas identificação sincronizada, na última verificação. Qualquer dado posterior deve ser conferido no dispositivo original.
- Acesso privado ao domínio de produção exige configuração de Deployment Protection na Vercel; renomear o domínio, isoladamente, não restringe o público.
- Validação com browser real, dispositivo e conta autorizada é exigida antes de considerar a recuperação dos dados concluída.

## 23/11/2026 — Proteção contra retorno remoto parcialmente preenchido (branch isolada)

- A confirmação remota e a recuperação de rascunhos agora conferem campos coletados individualmente, revisões de etapas, IDs de fotografias e de não conformidades.
- Quando a versão remota deixa de conter informações presentes na cópia local, a cópia local é preservada e a divergência é sinalizada para conferência, mesmo se o servidor contiver outras respostas.
- Mudança restrita ao cliente: não altera o mapa, não executa migrações, não remove registros e não modifica a branch main ou a produção.
- Validação: verificações de sintaxe e cenários da comparação executados em V8; testes completos em Node e testes reais de usuário e servidor ainda precisam ser executados antes de publicar.

## 23/11/2026 — Recuperação da autorização após pausa do banco (branch isolada)

- Confirmado no Supabase: ADMIN e AUDITOR possuem perfis ativos, aprovados, com e-mail confirmado e usuários Auth correspondentes. O banco foi reativado e encontra-se ACTIVE_HEALTHY.
- Revisão somente leitura das RLS: ADMIN consegue consultar auditorias autorizadas; AUDITOR mantém acesso limitado ao proprietário (colaboração por RPC específica). As RPCs administrativas validam ADMIN no servidor.
- Ajustado em branch separada: quando o banco falhar e voltar, revalidar acesso ao retornar à aba/ao foco, com limite de 15 segundos, sem trocar conta ou depender de evento de desconexão da internet.
- Nenhuma mudança de SQL, perfil, auditoria, main ou publicação. Login real com senha e fluxo de aprovação por navegador ainda exigem validação autenticada.

## 23/11/2026 — Integração da versão v16.5.5 na main

- Integra duas correções independentes: proteção de respostas de coleta contra retorno remoto parcial e recuperação de autorização após indisponibilidade do Supabase.
- Atualizada a versão de cache da PWA para distribuir os novos módulos a dispositivos que já utilizaram o aplicativo.
- Sem migrações SQL, sem alterações em auditorias, fotos, mapa, IDs, permissões ou GitHub Actions.
- Os testes simulados não substituem a validação autenticada ponta a ponta e em aparelhos reais.

## 24/11/2026 — Etapa 4: segurança de backup e restauração v16.5.6 (branch isolada)

- Criado leitor seguro para o ZIP V1 do CJV: verificação estrutural, CRC-32 de cada foto, controle de limites, vínculos e dono dos registros.
- Implementada restauração apenas de auditorias ausentes: uma transação IndexedDB adiciona manifesto, fotos e conflitos sem sobrescrever dados existentes. Os registros importados ficam em estado CONFLICT para revisão antes de qualquer sincronização.
- Incluído botão com seleção de ZIP e confirmação explícita em Minha conta, restrito a usuários aprovados, sem upload do arquivo.
- O retorno do Supabase após pausa passa a retomar a sincronização pendente somente depois de revalidar a autorização.
- Cache PWA atualizado para v16.5.6. Nenhuma tabela, política RLS, auditoria remota ou fluxo de produção foi alterado nesta branch.
- Alertas Supabase revisados: funções SECURITY DEFINER, RLS de tabela usada por RPC e múltiplas políticas UPDATE não devem ser alterados automaticamente sem testes autenticados. A proteção de senhas vazadas depende de configuração/plano.
- Validações de navegador real, foto HEIC e restauração a partir de cópia antiga em Android seguem necessárias antes de implantação.

- Verificações simuladas do módulo de ZIP em V8: criação/inspeção de ZIP com foto intacta, importação local aditiva, repetição sem sobrescrever, recusa de CRC corrompido, IDs duplicados, conta divergente e arquivo de foto ausente; inspeção de metadados sem bytes. A suíte Node e Android real continuam pendentes.

## 24/11/2026 — Etapa 5: homologação e lançamento controlado da restauração v16.5.6

- 36 cenários de regressão simulados executados e aprovados em JavaScript V8: 13 de recuperação ZIP, 5 de acesso administrativo, 11 de rascunhos antigos e 7 de respostas parciais. A execução da suíte Node completa e de testes em celular real continua pendente.
- Validada a sintaxe dos 13 módulos JavaScript, a presença dos arquivos da aplicação e a atualização do cache PWA.
- Correções adicionais: manifesto de backup usa o tamanho real do Blob, ZIPs antigos sem tamanho de fotografia são recuperáveis com CRC confirmado, e o ZIP é revalidado após confirmação do usuário. Teste de acesso atualizado para só iniciar sincronização após autorização.
- Consulte `docs/etapa-5-homologacao-v16-5-6-20261124.md` para critérios de teste, limites e cuidados.

## 01/12/2026 — Prioridade 1: proteção preventiva e reativação do Supabase

- Detectado projeto Supabase `ebzsxyxuezugfaumyorn` inativo. Solicitada reativação, com retorno a `ACTIVE_HEALTHY`. Sem alteração de registros, SQL ou configurações de produção.
- Contagens verificadas após retorno: três auditorias, 44 revisões, uma evidência, um arquivo Storage, dois perfis, zero solicitações. Nenhum vínculo órfão entre evidências/revisões e auditorias, nem entre evidência e Storage.
- Criados gerador de backup criptografado `scripts/backup_seguro_cjv.py`, dez testes locais (passaram) e procedimento de execução/recuperação externa. Operação falha quando falta qualquer objeto do Storage ou quando banco muda durante o dump.
- A cópia real do banco ainda exige credenciais locais autorizadas e guarda do segredo fora do Git; apenas o plano, o script e seus testes foram produzidos. Não afirmar que a exportação está concluída.
- Atenção: registro de migrações do Supabase contém quatro entradas, enquanto o Git traz seis arquivos de migração, em razão de duas alterações posteriores não registradas. Não reaplicar migrações antigas automaticamente.


## 01/12/2026 — Prioridade 2: proteção de concorrência local (v16.5.8, branch isolada)

- Corrigido salvamento de snapshots desatualizados entre duas abas do mesmo navegador, sem aumentar a versão do IndexedDB e sem tocar no Supabase.
- O `mutationId` esperado é checado na transação local e a cópia rejeitada é preservada com o registro mais recente em `conflicts`. A auditoria fica em `CONFLICT`.
- Confirmação remota tardia não limpa o estado de revisão; conclusão de auditoria também participa do bloqueio.
- Na interface, abas antigas deixam de editar após persistir a tentativa; histórico apresenta ambas as versões em leitura e reconhecimento consciente mantendo principal sem apagar cópias.
- Adicionados 13 testes de concorrência, rollback de falha, revisão antiga e reconhecimento manual. Executados como simulações JavaScript V8 (13 aprovados); testes Node reais e navegador/Android ainda pendentes.
- Cache PWA incrementado para `campus-auditoria-v16-5-8-concorrencia-local`. Produção permanece v16.5.6.


## 01/12/2026 — Prioridade 3: fotografia atômica e backup verificável (v16.5.9, branch isolada)

- Corrigido o salvamento em duas fases, que podia registrar fotografia sem vínculo ou vínculo sem foto. A gravação de Blob e referência agora ocorre em transação IndexedDB conjunta, com cancelamento integral se houver erro.
- Detectada e protegida fotografia acrescentada por aba antiga: foto e tentativa preservadas em `CONFLICT`, sem upload automático.
- Backup ZIP passou a ler um snapshot único e contar IDs referenciados sem linha local, registrar `incomplete` no manifesto e sinalizar **PARCIAL** ao usuário.
- Sincronização ignora evidências órfãs e conflitantes e sinaliza referências sem registro como erro.
- Recuperação autenticada do Supabase Storage sob comando do responsável, com tamanho e SHA-256 verificados e sem sobrescrever bytes locais.
- Integrada a recuperação de fotos ausentes em auditorias existentes, antes testada em branch de v16.5.7.
- Atualizado cache PWA para v16.5.9. Criados 17 novos testes, com 17 aprovações simuladas; 22 casos de restauração ZIP e 13 de concorrência de abas também passaram na simulação V8. Total: **52 cenários simulados**, ainda sem execução Node integral, navegador/Android real ou dados reais.
- `main` e banco Supabase de produção permanecem inalterados. O backup integral PostgreSQL+Storage da prioridade 1 ainda não foi executado.


## 01/12/2026 — Prioridade 4: privacidade de contas, sessões e permissões (v16.5.10, branch isolada)

- Formulário, histórico, Central de Auditorias e ocupação dos blocos passam a ser ocultados antes de aguardar operações de salvamento quando a sessão muda. Respostas assíncronas da conta anterior não podem reapresentar dados privados.
- Em erro de gravação, snapshot da tentativa pode ficar temporariamente na memória da aba e só pode ser regravado mediante retorno à conta original aprovada. Esta cópia **não sobrevive ao fechamento** sem IndexedDB; o usuário recebe aviso.
- Autorizações ADMIN offline foram limitadas a leitura/edição local própria com papel de AUDITOR; ADMIN online continua exigindo RLS/RPC. Revalidação ao voltar à aba detecta revogações, com intervalos controlados. Não há como revogar instantaneamente uma cópia offline pré-existente.
- Removido sync automático disparado antes da confirmação de login; timers de sync de outra conta são cancelados em troca de identidade, sem descartar timers após SIGNED_IN repetido na mesma conta.
- Consultas e decisões administrativas retardadas e cartões de ocupação são descartados após logout/mudança de conta.
- SQL de produção inspecionado sem alterar: policies ativas, RLS e funções ADMIN/colaboração exigem autorização. Alertas de SECURITY DEFINER requerem acompanhamento, mas não foi confirmada vulnerabilidade nas funções inspecionadas.
- Adicionados 13 testes simulados de segurança (13 aprovações V8), sem testes completos Node/Chromium/Android com contas reais. Cache PWA v16.5.10. **main continua v16.5.6**.


## 01/12/2026 — Prioridade 5: coerência de coleta, retificação e indicadores de estado (v16.5.11; somente branch)

- Validação de contagens inteiras/não negativas e números finitos; coerência de LED/fluorescente/outras e funcionamento/defeitos com total; quantidades coerentes de ar-condicionado; fonte de medição e memória de estimativas.
- Limites conservadores para detectar erros de unidade em temperatura, ruído e iluminância, sem classificar desempenho ambiental.
- Bloqueio de conclusão com dados incoerentes, campos obrigatórios, revisões incompletas, datas inválidas ou não conformidade sem descrição. Rascunhos continuam salvos.
- `validity.badInput` não substitui resposta anterior por vazio. A interface bloqueia avanço, conclusão e fechamento até corrigir o número ilegível, sem inventar zero.
- Distinção visual entre rascunho sem respostas, etapas revisadas, status `COMPLETED` e sincronização `SYNCED`.
- Retificação cria nova auditoria com ID próprio, motivo e referência ao registro concluído/sincronizado anterior, conservando auditoria e evidências originais. Não publica resultados automaticamente.
- `audit-remote.js` faz revisão de `COMPLETED` antes das RPCs próprias/compartilhadas; **não** substitui a validação que ainda deve ser homologada no PostgreSQL.
- `sw.js` incrementado para v16.5.11. Novo arquivo de teste: `tests/validacao-e-retificacao-v16-5-11.test.cjs` (24/24 simulações aprovadas). Testes anteriores de varredura e integridade: 9/9 cada após atualizar fixture do ZIP transacional. Node CLI/browser/Android e backend de produção não testados.
- `main` e dados reais do Supabase não foram modificados; não foram executadas GitHub Actions.


## 07/12/2026 — Escopo congelado para conclusão do TCC em 16/12 (v16.5.12, branch isolada)

- Atendimento ao pedido de retirar **patrimônio** da entrega do TCC: removidos indicador, botão de sala, modal, script ativo, CSS específico e pré-cache PWA. Mantido `patrimonio.js` no Git e preservado o IndexedDB legado, sem destruir informações já registradas.
- Restaram quatro indicadores de cabeçalho: energia/iluminação, água, papel e auditorias. Contagem de equipamentos ambientais segue normalmente.
- Criado o planejamento operacional `docs/PLANO-ENTREGA-TCC-16-DEZ-2026.md`, com preparação do sistema até 09/12, coleta real 10–15/12, entrega e conferência 16/12; escrita até janeiro e defesa prevista em maio.
- Auditada sem alterações uma inconsistência importante do cadastro: existem 46 registros de ambientes, sete no agrupamento 23–26 previamente solicitado para remoção, e Bloco K pendente. Essa lista deve ser conciliada antes de coletar; não houve exclusão automática de IDs.
- Versionado cache `campus-auditoria-v16-5-12-escopo-ambiental`; adicionados cinco testes para evitar retorno acidental do módulo de tombos.
- **Sem alterações na main, banco Supabase, auditorias reais ou GitHub Actions.**


## 07/12/2026 — Limpeza incremental e painel de dúvidas (v16.5.13)

- Integrado `site-help.js` à interface, com perguntas frequentes sobre mapa, iluminação, indicadores, resíduos, acesso, evidências, backups e sincronização. Respostas por correspondência local de termos; nenhuma chamada de rede ou leitura de auditorias privadas.
- Adicionados botão, painel responsivo, controles de teclado, perguntas sugeridas e mensagens acessíveis. Novo módulo incluído no pré-cache do service worker.
- Refatorado `campus-insights.js` com nomes e etapas mais explícitos, preservando regras de permissão e cálculos. A apresentação atual continua restrita a dados locais da conta; agregação geral entre dispositivos segue pendente.
- Reorganizada a construção do cadastro de ambientes em `audit-data.js`; comparação dos resultados antes/depois confirmou **46 registros idênticos**. Limpos cabeçalhos históricos do CSS sem remover regras de segurança.
- Adicionado `.editorconfig` e o padrão editorial `docs/PADRAO-DE-CODIGO.md` para revisões futuras.
- Criados 6 testes para o módulo de ajuda e os indicadores, além da regressão de escopo patrimonial. **11/11 cenários aprovados em simulação de JavaScript V8**, seis arquivos principais compilados sintaticamente; falta teste integral com Node, navegador e Android.
- **Sem alteração na main, banco Supabase, dados de auditoria ou GitHub Actions.**


## 07/12/2026 — Revisão de legibilidade concluída em branch isolada (v16.5.14)

- Revisão incremental dos 10 grupos essenciais: mapa, cadastro, indicadores, formulário, validação, sincronização, IndexedDB, backup, restauração e ajuda.
- Em `audit-app.js`, os limites de campos numéricos passaram a ser definidos fora da função de montagem do HTML; rótulos de situação foram agrupados em tabelas imutáveis, preservando 42 combinações de campos e nove estados comparados antes/depois.
- Em `audit-sync-core.js`, unificada a detecção de respostas substantivas sem perder `0` ou `false` e sem alterar o comportamento de preservação de conflitos (100 comparações de fixtures).
- Em `audit-remote.js`, criada função única para conferir auditorias concluídas antes de envio próprio ou compartilhado, sem alterar mensagens de erro, RPCs, RLS ou permissões (12 cenários comparados).
- Em `audit-validation.js`, extraída verificação de observações substantivas (48 casos de regressão); em `audit-storage.js`, simplificada a seleção de pendências sem alterar transações ou índices.
- Em `app.js`, unificado o despacho de eventos do mapa; no backup, centralizada a tabela de extensões das fotografias (sete formatos); na restauração, simplificada a validação de IDs preservando 11 casos.
- Adicionado `tests/refatoracao-segura-v16-5-14.test.cjs` (sete cenários). Atualizados os testes anteriores para validar o novo helper compartilhado, sem retirar a exigência de revisão.
- **42/42 testes simulados V8 aprovados** na seleção das suites de validação, ajuda, escopo e refatoração; **14 arquivos JS** sem erro de sintaxe nesta conferência. Ainda faltam `node --test tests/*.test.cjs` completo, testes reais Android/IndexedDB/câmera/rede e validação do backup externo.
- Atualizado cache para `campus-auditoria-v16-5-14-revisao-codigo`. Novo escopo do TCC no plano: iluminação por ambiente e resíduos por pontos do campus; formulários/indicadores efetivos ainda exigem implementação.
- Preservados os dados reais e legados; **nenhuma alteração em `main`, produção, Supabase, GitHub Actions ou CI/CD**. O trabalho não altera nem oculta histórico de autoria/proveniência.

## 07/12/2026 — Indicadores temáticos e justificativa do foco em iluminação (v16.5.15)

- Substituído o antigo painel de energia/água/papel por categorias distintas: Iluminação (ativa), Resíduos (em preparação), Água e Climatização (expansões futuras). O botão de auditorias permanece disponível.
- Inserida justificativa pública da escolha da iluminação, com referência técnica ao Inmetro; nenhuma classificação automática de desempenho energético.
- Implementada prévia autorizada de iluminação por sala e agregação entre os ambientes do dispositivo, sem expor registros privados a visitantes. O percentual geral usa a soma ponderada por quantidade de lâmpadas; valores incoerentes são descartados e campos em branco não equivalem a zero. A prévia pode incluir rascunhos e **não substitui indicadores institucionais ou dados concluídos**.
- Atualizada FAQ sobre justificativa e módulos previstos, sem IA generativa e sem consultas externas. Atualizada PWA para `campus-auditoria-v16-5-15-indicadores-tematicos`.
- Criado `docs/INDICADORES-ILUMINACAO-E-MODULOS.md`, definindo fórmula, cobertura e limites científicos dos indicadores.
- Adicionados sete testes temáticos, com sete cenários aprovados em simulação V8; 11 testes de regressão de ajuda/escopo também passaram. Testes completos Node, Android e integração remota ainda pendentes.
- Formulário enxuto, dados consolidados do Supabase e módulo de resíduos por pontos **não foram implementados nesta etapa**. Sem alterações na `main`, no banco de produção ou GitHub Actions.


## v16.5.16 — coleta rápida de iluminação
Novas coletas usam identificação, iluminação e revisão (`collectionScope: lighting`). Rascunhos antigos e retificações de auditorias completas mantêm as nove etapas e respostas; retificações de coletas de iluminação mantêm o escopo específico. Total contado e revisão obrigatórios; contagens desconhecidas ficam em branco com justificativa; fotografia e conclusão textual opcionais. Não exige climatização, equipamentos, água, resíduos ou infraestrutura. Sem alterações de mapa, IDs, RLS, tabelas, publicação automática ou mecanismo de sincronização. Homologação em navegador, Android e servidor pendente.


## v16.5.16.1 — integridade do escopo na sincronização
Divergência de `collectionScope` em snapshots do mesmo registro passa a acionar a proteção de respostas locais já existente, evitando mudança silenciosa entre coleta rápida e auditoria completa. Cache atualizado. Três novos cenários fictícios exercitam a confirmação e recuperação remotas. Sem alteração do banco ou publicação.


## v16.5.16.2 — verificação do fluxo de coleta
Oito testes de integração com interface, armazenamento e servidor simulados exercitam identificação por mapa, navegação, captura, conclusão, reabertura, compatibilidade legada, falhas e indicadores. Ajuda rápida atualizada para três etapas. A execução em navegador real e Supabase isolado permanece pendente; não houve alteração de produção.


## Homologação local — preparação
Roteiro automatizado para Chromium e regressão Node, com rede externa bloqueada, IndexedDB temporário real e conta fictícia. Execução integral pendente; não houve deploy nem alteração de produção.


## v16.5.17 — consolidação de iluminação
A prévia local permanece distinta dos resultados concluídos. A seção privada apresenta a última coleta concluída de cada ambiente cadastrado, exclui conflitos e contagens incoerentes, indica pendências de sincronização e agrupa por ambiente, bloco e conjunto. Percentuais ponderados usam somente ambientes com o respectivo numerador informado. A consulta remota explícita é somente leitura, restrita por RLS, conta e estado COMPLETED/sync_complete, sem combinar dados locais e remotos. Limite de 1.000 registros sinalizado. Ausência de amostra aprovada impede calcular cobertura percentual do campus. Sem alterações de banco, produção ou mapa. Teste real do servidor e navegador pendentes.


## v16.5.18 — apresentação e exportação acadêmica
Resultados concluídos passam a ter gráficos nativos de participação LED e funcionamento por bloco e conjunto, tabelas com contagens por ambiente, e dois CSVs (ambientes; blocos e conjunto). O CSV usa UTF-8 com BOM, separador ponto e vírgula, aspas escapadas e neutralização de fórmulas em textos; campos desconhecidos vazios, zero preservado. Exportação contém fonte, limite da consulta, exclusões, pendências, denominadores e cobertura de numeradores quando agregada. Sem nomes de auditor, observações, fotografias ou identificação de contas. Reconfirma a autorização antes de exportar, invalida o arquivo ao trocar de sessão/fonte e não combina fontes. Sem biblioteca externa, sem classificação automática, sem alterações de banco ou produção. Homologação real pendente.


## v16.5.19 — controle da amostra do TCC
Plano metodológico explícito: demais ambientes identificados + uma sala de aula representativa por bloco quando houver salas repetitivas. O sistema não escolhe automaticamente o representante. Enquanto houver grupos a definir, a amostra permanece em rascunho e o percentual de cobertura não é calculado. Cadastros com identificação pendente ficam fora do denominador. A tela privada mostra selecionados pelo critério, avaliados e pendentes usando apenas coletas concluídas válidas. Sem seleção fictícia, alteração de mapa, banco, produção ou GitHub Actions.


## v16.5.20 — amostra operacional fechada
Para encerrar o fluxo de coleta, foi adotado um critério operacional reproduzível para as salas de aula repetitivas: **a primeira sala cadastrada em ordem numérica de cada bloco**. Assim, os representantes ficam definidos como Sala 2 (Bloco A), Sala 12 (Bloco C) e Sala 18 (Bloco D). Os demais ambientes identificados permanecem incluídos conforme a regra já registrada. Ambientes com identificação pendente continuam fora do denominador. Com todos os grupos representativos resolvidos, o sistema libera a cobertura da amostra (avaliados concluídos válidos / ambientes selecionados), sem chamar esse percentual de cobertura do campus inteiro.


## 10/12/2026 — v16.5.20.1, homologação local da coleta de iluminação

- Corrigido o estado dos representantes na interface da amostra para usar as coletas concluídas da fonte selecionada. Cada bloco passa a ocupar uma linha.
- Corrigida a nota metodológica dos CSVs para descrever o conjunto avaliado e o limite de extrapolação.
- Atualizado o roteiro Chromium com salvamento sem conexão, retomada legada, verificação de bytes de evidência, cobertura da amostra e downloads CSV. Atualizadas regressões antigas e a chave de cache da PWA.
- Aprovados 243 testes JavaScript, 10 testes Python e dois cenários de coleta e um de atualização e reabertura offline da PWA em Chromium. Android físico, Supabase isolado e conferência operacional do backup seguem pendentes. Consulte `docs/HOMOLOGACAO-COLETA-ILUMINACAO.md`.

## 10/12/2026 — v16.5.20.2, ensaio operacional do ZIP local

- Ensaio no Chromium exportou o ZIP pelo aplicativo e restaurou os registros fictícios e a fotografia em IndexedDB limpo. Confirmados escopo de iluminação, legado de nove etapas, IDs, estados, bytes, conflitos e proteção contra sobrescrita. ZIP inválido, CRC corrompido, ID duplicado e conta diferente foram recusados.
- Corrigida a restauração diante de um ID de evidência já vinculado a outra auditoria no dispositivo. A importação agora é cancelada antes de gravar. Atualizado o cache da PWA.
- Aprovados 243 testes JavaScript, 10 testes Python e 4 cenários Chromium. Supabase isolado, backup criptografado PostgreSQL + Storage e Android físico seguem pendentes.

## 10/12/2026 — diagnóstico de instalação local do Supabase

- CLI 3.6.0 inicializado em diretório descartável; stack indisponível por ausência de Docker e Podman.
- Criado fixture SQL mínimo fora das migrações. O ensaio PostgreSQL confirmou a ausência da base no Git e a dependência de ordem entre criação das funções de acesso e endurecimento de políticas. As seis migrações incrementais executaram sobre o fixture com ordem diagnóstica explícita, sem validar Auth, REST ou Storage.
- Regressão integral aprovada com 243 testes JavaScript, 10 testes Python e 4 cenários Chromium. Integração Supabase e Android físico permanecem pendentes.
