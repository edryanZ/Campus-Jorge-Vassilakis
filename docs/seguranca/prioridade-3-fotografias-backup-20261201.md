# Prioridade 3 — Integridade de fotografias, ZIP e recuperação de outro dispositivo
Data: 01/12/2026 · versão de testes v16.5.9 · branch `fix-cjv-prioridade3-evidencias-backup-20261201`.

## Falhas corrigidas na branch
1. **Fotografia órfã ou referenciada sem bytes**: o fluxo antigo gravava primeiro a fotografia e só depois adicionava o ID à auditoria; uma falha entre as etapas podia deixar registros incoerentes. Agora `AUDIT_STORAGE.saveEvidenceWithAudit` faz ambos numa transação `audits` + `evidence` + `conflicts`. Uma falha interrompe tudo, sem marcar sucesso.
2. **Concorrência entre duas abas**: se a auditoria mudou desde o último `mutationId`, a foto da tentativa é preservada no IndexedDB com estado `CONFLICT` e seu snapshot permanece na tabela de conflitos. A auditoria principal não recebe o ID da foto de outra aba automaticamente. A sincronização ignora fotos órfãs e conflitos.
3. **Backup ZIP incompleto que parecia completo**: o backup lê todas as três tabelas em um snapshot transacional, compara `audit.evidenceIds` com as linhas do IndexedDB e cria entradas explícitas sem bytes para referências ausentes. Sinaliza `incomplete=true`, o número de linhas locais faltantes e a palavra `PARCIAL` no nome do ZIP. Fotos presentes têm seu Blob incluído. O ZIP não é criptografado.
4. **Restauração de fotografia em auditoria local já existente**: integrada a proteção da branch de estabilidade v16.5.7. Fotos faltantes são anexadas somente se ID, proprietário, ambiente, referência e integridade do ZIP conferirem. O registro principal fica `CONFLICT` com revisão obrigatória, e nenhuma resposta existente é substituída.
5. **Recuperação de fotografias pelo Supabase**: botão explícito no histórico da auditoria, apenas para seu responsável autenticado. Antes de guardar a foto baixada, verifica RLS do servidor, auditId, ownerId, caminho canônico, tamanho e SHA-256. Nunca sobrescreve um Blob já presente. Baixar pode consumir dados móveis. Não tenta baixar arquivos automaticamente.
6. **Coerência na sincronização**: somente fotos de `audit.evidenceIds` podem ser enviadas ao Storage; foto sem metadados locais é contabilizada como erro, nunca como sincronização completa.

## Testes
- 17 casos novos para salvar/transação, rollback, IDs duplicados, ZIP completo e parcial, privacidade, restauração de Blob sem substituição e verificação de hash remota: aprovados em simulação V8 de APIs de navegador.
- 22 casos preexistentes da restauração ZIP de v16.5.7 integrados à branch, sujeitos a nova execução das regressões.
- Os testes simulados não são prova de comportamento real de IndexedDB, navegador, sistema operacional móvel ou autenticação Supabase. Realizar `node --test tests/*.test.cjs` em checkout local e testes reais com perfil autorizado antes de publicar.

## Critérios de aceitação em navegador e Android
- Criar auditoria fictícia, anexar 3 fotos e interromper a operação antes/durante o commit: nunca pode haver referência sem arquivo nem perda de outra resposta.
- Salvar uma foto em duas abas com IDs diferentes: manter versão atual e cópia rejeitada, sem upload órfão. Conferir Centro de Auditorias.
- Criar ZIP, ler manifesto, contar `evidenceIds` vs evidências e verificar integridade CRC; se faltar uma linha ou Blob, informar claramente que é **parcial**.
- Restaurar ZIP no navegador de teste e tentar restaurar novamente, preservando dados já existentes.
- Em um segundo dispositivo, recuperar as fotografias a partir do Supabase com download autorizado e SHA-256 validado.
- Simular sessão revogada/trocada, hash errado, foto vazia, quota excedida, falha de conexão e comportamento offline.
- Não usar registros de auditorias reais no teste e não limpar o dispositivo original.

## Pendências fora desta etapa
- O backup **integral** do PostgreSQL e dos objetos remotos da prioridade 1 ainda requer execução e teste de restauração isolada, sem enviar segredos ao GitHub.
- Os testes de navegador desktop, Android e conta real, mais a execução Node completa, ainda não foram feitos.
- O inventário auxiliar de tombos possui backup separado ainda pendente de implementação (prioridade 7).
- A `main` ainda está em v16.5.6; esta branch é apenas uma prévia para revisão e homologação.
