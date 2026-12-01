# Prioridade 4 — Segurança de sessões, contas e permissões
Data: 01/12/2026 · código de teste v16.5.10 · branch `fix-cjv-prioridade4-sessoes-permissoes-20261201`.

## Resultado desta implementação
1. **Troca de conta e logout:** o CJV mascara de forma síncrona o formulário, o histórico, a Central de Auditorias, os pedidos administrativos e os cartões de ocupação dos blocos, antes de aguardar fotografia ou gravação do IndexedDB. O antigo editor não pode continuar visível se ocorrer erro no salvamento.
2. **Gravação pendente:** ao ocultar, a última resposta do formulário é capturada antes de limpar a tela. A rotina espera a conclusão de fotografias e o autosave. Se a gravação falhar, mantém uma cópia temporária **somente na memória da aba**, sem exibi-la na identidade seguinte. Uma volta à mesma conta ativa e aprovada tenta regravar o snapshot no IndexedDB, com proteção contra versões concorrentes; não dá acesso à cópia para outra identidade.
3. **Limite inevitável:** em falha total do IndexedDB, a cópia em memória pode ser perdida se a aba for fechada ou o aparelho reiniciar. Exigir notificação explícita e procedimento de contingência; não alegar garantia de persistência se o armazenamento estiver indisponível.
4. **Caminhos de entrada e listas:** respostas de operações administrativas e de ocupação iniciadas antes da troca de identidade são descartadas. A autorização revogada oculta superfícies privadas sem depender de um clique em sair.
5. **Permissões offline:** uma autorização recente (até 24 horas) permite apenas continuar a coleta **local própria**; o cache ADMIN é reduzido a papel de auditor local e não libera funções administrativas. O servidor continua exigindo autenticação e RLS para ler/editar dados remotos.
6. **Revalidação:** acesso verificado ao retornar à aba ou recuperar foco, com intervalo mínimo de 60 segundos em condições normais (15 segundos quando o serviço estava indisponível). A troca de conta invalida respostas de autorização anteriores. Renovação de token não é tratada como prova de autorização permanente.
7. **Login e sincronização:** removido o envio automático iniciado antes de verificar a UI e o perfil do novo usuário. Envios programados são cancelados em eventos de entrada/saída de sessão. Sincronização autenticada continua disponível na interface e nos fluxos de reconexão.
8. **Colaboração e ADMIN:** verificação somente leitura de RLS e funções SQL no Supabase confirmou política restritiva `is_active_staff()` para as tabelas de auditoria/evidência e os controles de `is_active_admin()` e participação autorizada em `get_shared_audit` e `sync_shared_audit`. Não foi feita nenhuma mudança de banco.

## Segurança do Supabase observada
- Projeto `ebzsxyxuezugfaumyorn` estava `ACTIVE_HEALTHY` durante a verificação de 01/12/2026.
- `audits`, `audit_evidence`, `audit_revisions` possuem RLS com restrições adicionais para funcionário ativo.
- `audit_participation_requests` tem RLS habilitada **sem políticas diretas**; a aplicação acessa os registros por funções autorizadas `SECURITY DEFINER`.
- Os alertas do Advisor sobre 11 funções `SECURITY DEFINER` executáveis por `authenticated` devem ser revisados periodicamente. As funções específicas inspecionadas verificam identidade e autorização antes da leitura ou escrita, mas só testes de penetração e contas reais podem demonstrar isolamento completo.
- A revogação ocorrida enquanto o dispositivo está **offline** não pode ser conhecida instantaneamente: dados locais já recebidos não são revogados remotamente. O acesso online e operações de banco exigem verificação vigente. Evite computadores compartilhados para auditorias confidenciais.

## Verificações
- Adicionados 13 testes de isolamento e troca de sessão, acesso ADMIN offline, revogação online e respostas assíncronas atrasadas; 13/13 passaram em simulação V8.
- Análise estática de funções de banco, permissões de RPC e RLS somente leitura; nenhuma mutação de tabela, sessão ou política no Supabase.
- Testes reais com duas contas ADMIN/AUDITOR, revogação, edição compartilhada, dois navegadores, Android e execução de `node --test tests/*.test.cjs` **ainda pendentes**. Não divulgar a branch como homologada em produção.

## Testes de aceitação obrigatórios antes de liberar
1. A abrir auditoria privada e editar campo; entrar com B em outra aba; na primeira, o conteúdo de A desaparece, inclusive se IndexedDB falhar.
2. Trocar de A para B com foto pendente, simultaneamente com troca de sala e consulta administrativa: nenhuma resposta privada de A volta à tela de B.
3. Reabrir A após falha de gravação: cópia em quarentena só é regravada para A, nunca para B; avisar sobre risco de perda em memória.
4. Revogar AUDITOR no servidor; ao renovar foco e verificar autorização, bloquear leitura/edição privada e sincronização. Sem internet, reconhecer o limite do cache local e impedir funções ADMIN.
5. ADMIN aprovar/revogar conta e participação; AUDITOR não deve conseguir executar RPC administrativa. Participante sem aprovação, rejeitado ou revogado não pode editar.
6. Apurar RLS efetiva do Storage em downloads privados: usuário B não consegue obter foto de A; ADMIN apenas com conta ativa.
7. Validar recuperação de conexão com o Supabase, token renovado, mudança de conta em outro dispositivo e falha de sessão.
8. Executar testes automatizados reais em Node, navegadores desktop e Android e conferir atualizações do cache da PWA.
9. Revisar o kit da prioridade 1: backup real criptografado e restauração isolada continuam pendentes antes da publicação.

**Nenhum commit na main, mudança na produção, execução de GitHub Actions ou mutação de dados reais foi realizada nesta etapa.**
