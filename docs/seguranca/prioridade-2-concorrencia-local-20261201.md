# Prioridade 2 — Salvamento seguro quando duas abas editam a mesma auditoria
Data: 01/12/2026. Código de teste: v16.5.8 na branch `fix-cjv-prioridade2-concorrencia-local-20261201`.

## Contexto
A auditoria técnica reproduziu uma perda silenciosa de respostas: duas abas abriram a mesma auditoria; a primeira alterou iluminação, e a segunda, partindo de uma versão antiga, alterou água. A segunda gravação antes usava `put()` sem verificar se `mutationId` havia mudado no IndexedDB, substituindo a coleta da primeira aba.

## Proteção implementada
1. O editor memoriza por auditoria o `mutationId` **último confirmado localmente**. Cada salvamento compara o identificador esperado ao último `mutationId` existente **na mesma transação IndexedDB**.
2. Quando existe edição mais recente, a transação **não aplica** a tentativa antiga. Em vez disso, salva um conflito `LOCAL_CONCURRENT_EDIT` com `localSnapshot` (registro principal) e `remoteSnapshot` (tentativa de outra aba), preservando os campos, IDs, evidências referenciadas e revisões. O registro principal muda apenas o estado para `CONFLICT` e mantém todos os dados coletados.
3. A confirmação RPC tardia mantém o estado de conflito, sem sobrescrever o registro com uma resposta antiga.
4. A aba desatualizada, depois de confirmar que a última digitação está guardada no registro de conflito, bloqueia o editor e indica ao usuário onde conferir as duas cópias. Caso falhe a gravação adicional, **não** afirma que os dados foram preservados e não libera o fechamento.
5. Tanto o botão de conclusão quanto o autosave usam a verificação. Retomar pelo mapa ou pelo histórico um registro `CONFLICT` abre **somente leitura**.
6. O histórico permite consultar as duas versões, inclusive para o próprio AUDITOR autorizado, sem exibir conflitos de outras contas. O usuário pode optar explicitamente por **manter a versão já salva**; a segunda versão continua no histórico como `ACKNOWLEDGED`. **Não há mesclagem automática**. Para usar informações da tentativa antiga, o auditor deve lê-las e registrá-las manualmente na auditoria principal após reconhecer a decisão.
7. A operação de reconhecimento não altera respostas, fotografias ou IDs; mantém todas as cópias históricas. Outros conflitos remotos não são automaticamente liberados.

## Limites relevantes
- A proteção atua quando o código atualizado salva pelo aplicativo. Uma aba executando **versão antiga ainda carregada em cache** não participa do protocolo; por isso a versão PWA foi incrementada e é necessário homologar a atualização de todas as abas/dispositivos antes do uso de campo.
- As cópias locais permanecem sujeitas à cota do navegador. Se o IndexedDB ficar indisponível ou sem espaço, a transação é cancelada e a coleta deve permanecer na tela para exportação/contingência.
- Fotografias e vínculo de evidências ainda precisam de transação atômica (prioridade 3). Não interpretar este trabalho como correção dessa pendência.
- Os testes de duas abas foram simulados em JavaScript V8, não com dois contextos Chromium/Android reais. Exige execução de `node --test tests/*.test.cjs` e homologação com IndexedDB real antes de merge.
- A branch inclui o código do kit de backup da prioridade 1. Ainda não foi obtida uma exportação integral, criptografada e testada do Supabase real; por segurança, esta versão **não deve substituir a produção** antes da comprovação de recuperação.

## Cenários obrigatórios para homologação real
1. Abrir a mesma auditoria em duas abas do mesmo perfil e conferir M0/M1/M2 com respostas diferentes.
2. Salvar primeiro A, depois B, verificar conteúdo A imutável e conflito com conteúdo B completo.
3. Digitar mais enquanto a gravação está pendente e conferir que a **última** digitação aparece no histórico.
4. Testar o conflito ao clicar `Concluir auditoria`; conclusão não pode ser confirmada por uma aba antiga.
5. Enviar uma RPC, criar conflito e receber a confirmação atrasada; `CONFLICT` deve prevalecer.
6. Abrir o histórico como dono e como outra conta, garantindo privacidade da tentativa.
7. Reconhecer uma decisão mantendo principal; verificar os dois snapshots, reabrir formulário e sincronizar apenas após autorização.
8. Repetir com navegador offline, dois dispositivos e instabilidade de armazenamento.
9. Testar PWA atualização entre v16.5.6 e v16.5.8 sem perder dados.
10. Rodar as suites Node completas, navegador desktop e Android, sem GitHub Actions.
