# Homologação da coleta rápida de iluminação

## Execução isolada

Em uma cópia da branch de testes, com Node.js e Python instalados:

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/homologar_coleta_iluminacao.py
```

O script sobe servidor somente em 127.0.0.1, usa contextos temporários, bloqueia comunicação externa e substitui a configuração remota nas respostas do servidor local. Nos ensaios de coleta, bloqueia o service worker e simula o módulo remoto. Um terceiro contexto usa o service worker real para conferir a troca de cache e a reabertura offline. Não modifica os arquivos da aplicação, não acessa o Supabase e não usa dados reais. O IndexedDB é real e descartado ao fechar cada contexto. O script executa a regressão Node e testa o fluxo em duas larguras de tela. Ele seleciona o ambiente pelo mapa, percorre as três etapas, rejeita contagem incoerente, salva ao fechar sem conexão, retoma depois de recarregar, conclui com foto em desktop e sem foto na tela móvel, retoma um rascunho de nove etapas e confere a amostra e os dois downloads CSV. Não usa GitHub Actions.

## Critérios de liberação

- Regressão Node, os dois cenários de coleta e a verificação da PWA em Chromium aprovados.
- Revisar visualmente a navegação, o mapa e os campos em Android físico.
- Verificar, com banco isolado e contas de teste autorizadas, criação, retomada, envio, histórico, privacidade e fotografia.
- Conferir backup e amostra antes de publicar em produção.
- Amostra operacional fechada em 09/12/2026: Sala 2 (A), Sala 12 (C) e Sala 18 (D) representam os grupos de salas de aula repetitivas.
- Confirmar explicitamente a publicação; não misturar os registros fictícios com os dados da pesquisa.

## Resultado local em 10/12/2026

Executado na branch `feat-cjv-coleta-rapida-iluminacao-20261207`, a partir de `64ea911d19703bc178342f5738433bef1beccce9`.

- **243 testes JavaScript e 10 testes Python aprovados.** As regressões antigas foram atualizadas para os contratos atuais de formulário, sincronização, amostra, backup e cache.
- **2 cenários Chromium 141 aprovados**, em 1280 × 800 e 390 × 844. Os registros fictícios foram gravados e reabertos no IndexedDB. A foto de teste foi conferida byte a byte depois de recarregar a página.
- **PWA aprovada no Chromium.** O service worker removeu o cache fictício da versão anterior, preservou o cache de outro aplicativo e reabriu o mapa sem rede.
- **Amostra operacional conferida.** Sala 2 (A), Sala 12 (C) e Sala 18 (D) representam seus respectivos grupos de salas repetitivas. Os ambientes com identificação pendente, incluindo a Sala 30, ficam fora do denominador. O Bloco K segue fora do cadastro de coleta.
- **Indicadores corrigidos.** Os representantes aparecem em linhas separadas e mudam para “avaliado” quando há uma coleta válida na fonte exibida. Os CSVs descrevem o conjunto avaliado da fonte consultada e registram o limite de extrapolação para o campus.

A liberação integral segue pendente de Android físico, autenticação e sincronização com Supabase isolado, incluindo permissões e evidências, e conferência operacional do backup.

## Ensaio operacional do ZIP local em 10/12/2026

Ensaio da branch de iluminação a partir de `cb2cc0c3fac7df2560cceb61cf08b6658ffe496e`, em dois contextos limpos de Chromium, com IndexedDB real, acesso simulado para `AUDITOR-FICTICIO` e rede externa bloqueada.

- Exportação pelo aplicativo e importação pelo seletor de arquivos. O ZIP continha apenas o manifesto e a foto fictícia, excluiu a auditoria de outra conta e avisou sobre uma foto referenciada sem registro local.
- Após restauração e recarga, a coleta concluída manteve `collectionScope: "lighting"`, a auditoria legada permaneceu com nove etapas e o rascunho manteve seu estado. IDs, revisões, vínculo e bytes da foto e conflito não resolvido foram preservados. Registros restaurados ficaram em `CONFLICT`, sem horário de sincronização confirmada. A foto ausente ficou em `ERROR`.
- Um ZIP divergente não sobrescreveu os registros existentes. O importador recusou ID duplicado, auditoria de outra conta, ZIP inválido, CRC incorreto e ID de fotografia local vinculado a outra auditoria. Após as recusas, o estado local conferiu com a cópia anterior à tentativa.
- Resultado da regressão integral: **243 testes JavaScript, 10 testes Python e 4 cenários Chromium aprovados**.

**Pendências.** Ainda falta um projeto Supabase identificado como laboratório e o schema-base autorizado. Os SQLs versionados são migrações incrementais que pressupõem tabelas e funções já instaladas. Portanto, login/logout real, autorização, RLS, sincronização, retomada remota, histórico, conflitos entre revisões no servidor e Storage ainda não foram homologados. O backup criptografado PostgreSQL + Storage também segue pendente: `scripts/backup_seguro_cjv.py` passou nos testes Python, mas sua configuração atual admite apenas o projeto CJV indicado para produção. O script não foi executado contra produção. Android físico permanece pendente.

## Diagnóstico do Supabase local em 10/12/2026

A partir de `9747438ddcb9d40e7e5ed96e4624a1d010364965`, o Supabase CLI **3.6.0** inicializou uma configuração descartável em diretório separado. `supabase start` falhou pois Docker e Podman estavam indisponíveis. O reset local não aplicou migrações. Nenhuma stack, conta ou chave de teste foi criada em serviço hospedado.

A busca no histórico Git não encontrou `schema.sql`, `rls.sql`, a migração v14 ou `202610140001_v15_resume_active_audit.sql`, citados no README. As migrações versionadas pressupõem:

- As tabelas `profiles`, `audits`, `audit_revisions` e `audit_evidence` e as políticas-base de propriedade, incluindo `audit_evidence_insert_owner`.
- As estruturas gerenciadas do Supabase (`auth.users`, `auth.uid()`, papéis `anon` e `authenticated` e `storage.objects`). A criação do bucket privado `audit-evidence` também precisa ser fornecida pelo schema completo.
- Os contratos históricos de `published_audits`, `sync_audit`, `finalize_audit_sync` e `authorize_audit_publication`, e os gatilhos de sanitização (`v14_enforce_public_payload`) e revisão (`audits_record_revision`), necessários ao fluxo completo. `audit_participation_requests` é criada por uma das migrações presentes.

O fixture [supabase-base-local.sql](../tests/fixtures/supabase-base-local.sql) contém somente as estruturas mínimas para diagnosticar as migrações, sem dados, RPCs históricas ou acesso permissivo. Em PostgreSQL embutido (PGlite 0.6.3), a migração de acesso falhou sem `profiles` (SQLSTATE `42P01`). Com o fixture, a ordem alfabética falhou porque o endurecimento chama `is_active_staff()` antes de sua criação (SQLSTATE `42883`). As seis migrações executaram no ensaio de diagnóstico ao aplicar a criação das funções de acesso antes do endurecimento. Quatro arquivos têm o mesmo prefixo de versão `20261021`; essa sequência diagnóstica precisa ser reconciliada com o histórico antes de preparar um reset reproduzível. Nenhuma migração existente foi renomeada, reordenada ou regravada.

Regressão aprovada novamente: **243 testes JavaScript, 10 testes Python e 4 cenários Chromium**. **Zero testes integrados do Supabase local foram executados.** Permanecem pendentes Auth, aprovação/revogação, RLS integrada, sincronização, recuperação offline, conflitos remotos, participação, Storage, histórico/revisões, payload público salvo e `listCompletedLighting()` contra o servidor. O ensaio SQL não validou esses serviços. Android físico e homologação de infraestrutura hospedada seguem pendentes.
