# Arquitetura do protótipo

O sistema do Campus Jorge Vassilakis é uma aplicação estática HTML/CSS/JavaScript, com mapa SVG, PWA opcional e Supabase para autenticação/sincronização. Não depende de build para abrir a interface.

- `index.html`: estrutura e ordem de carregamento dos módulos.
- `campus-data.js`, `app.js`: representação e interação com o mapa (não devem atribuir localizações não confirmadas).
- `audit-data.js`, `audit-validation.js`, `audit-app.js`: formulário, navegação e revisão das coletas.
- `audit-storage.js`: IndexedDB local, versão 3, com stores `audits`, `evidence`, `meta`, `conflicts`.
- `audit-sync-core.js`, `audit-remote.js`: mutações, conflitos, sessões e sincronização Supabase.
- `audit-backup.js`: exportação de ZIP local com manifesto e bytes das evidências disponíveis.
- `audit-restore.js`: importação manual de ZIP verificado, estritamente aditiva e atômica no IndexedDB; nunca sincroniza dados restaurados automaticamente.
- `campus-insights.js`: catálogo de temas ambientais, prévias locais de iluminação e painel por sala; futuras categorias mantidas sem medições simuladas.
- `site-help.js`: perguntas frequentes programadas, sem IA generativa e sem leitura de auditorias.
- `patrimonio.js`: módulo legado preservado no repositório, **não carregado pela interface atual**.
- `sw.js`: cache restrito aos recursos públicos estáticos do aplicativo.

O controle de acesso efetivo é feito pelas RLS e funções SQL verificadas no servidor; esconder botões no frontend não garante autorização. Mudanças de esquema ou RPC exigem testes de ADMIN, AUDITOR e participação compartilhada. Não executar scripts SQL históricos cancelados.

Consulte `README.md`, `docs/historico-alteracoes.md` e `docs/seguranca/revisao-20261114.md`.


A branch v16.5.8 adiciona ao `audit-storage.js` proteção de concorrência por `mutationId` esperado, usando uma transação IndexedDB `audits` + `conflicts`. O `audit-app.js` memoriza a última mutação persistida por aba, preserva tentativas conflitantes, bloqueia o formulário antigo e permite comparação/reconhecimento consciente no histórico. O cache PWA é versionado. Ver `docs/seguranca/prioridade-2-concorrencia-local-20261201.md`.


A v16.5.9 na branch de testes acrescenta `saveEvidenceWithAudit` (transação `audits` + `evidence` + `conflicts`) e `readBackupSnapshot` (leitura atômica de três stores), integra recuperação do ZIP v16.5.7 e inclui `saveRecoveredEvidence` (somente se Blob ausente, conferindo propriedade e referência dentro da transação). O `audit-remote.js` valida SHA-256/tamanho/caminho antes do download autenticado e só envia evidências pertencentes a `audit.evidenceIds`. O histórico fornece ação explícita para baixar fotos ausentes. Cache PWA: `campus-auditoria-v16-5-9-fotografias-integrais`. Esta integração permanece sem homologação em navegador/Android.


A branch v16.5.10 implementa isolamento de sessões no `audit-app.js`: máscara síncrona das superfícies privadas, persistência posterior, cópia temporária em memória quando o IndexedDB falha e recuperação apenas pelo mesmo editor autenticado. O `audit-remote.js` limita cache de ADMIN offline, revalida perfis e cancela envios pendentes quando o usuário muda, sem cancelar em eventos repetidos da mesma conta. As políticas RLS e RPC foram auditadas somente para leitura; a produção não foi alterada. Cache PWA: `campus-auditoria-v16-5-10-acesso-privado`.


A branch v16.5.11 reforça `audit-validation.js` (validação numérica e cruzada), `audit-app.js` (bloqueio de avanço/conclusão e captura segura de campo numérico inválido), `audit-remote.js` (validação de registros concluídos antes de RPC), histórico/Central (estados de coleta, revisão e sincronização separados) e fluxo de retificação como novo registro `correctionOfAuditId`/`correctionReason`/`correctionCreatedAt`. Nenhuma RPC, RLS ou tabela real foi alterada. Cache PWA: `campus-auditoria-v16-5-11-validacao-coleta`. Falta verificação de backend contra clientes externos e homologação real.

## Módulos ambientais da pesquisa — 07/12/2026

O CJV mantém um protótipo com categorias extensíveis, mas Iluminação é o recorte principal para a coleta de dezembro. Os temas aparecem em `campus-insights.js` como entradas independentes (`lighting`, `waste`, `water`, `climate`). Somente o primeiro possui prévia operacional local. A interface pública apresenta a justificativa e os módulos futuros sem gerar dados fictícios. Os formulários antigos ainda devem ser simplificados antes de permitir uma conclusão restrita à iluminação.

Os dados são vinculados ao `environmentId`, que não pode ser renumerado durante a refatoração. O percentual LED é calculado sobre os totais dos **mesmos ambientes** com ambas as contagens válidas; a atualização geral por Supabase exigirá a mesma regra, sem expor rascunhos privados. Regras acadêmicas: `docs/INDICADORES-ILUMINACAO-E-MODULOS.md`.


## v16.5.16 — coleta rápida de iluminação
Novas coletas usam identificação, iluminação e revisão (`collectionScope: lighting`). Rascunhos antigos e retificações de auditorias completas mantêm as nove etapas e respostas; retificações de coletas de iluminação mantêm o escopo específico. Total contado e revisão obrigatórios; contagens desconhecidas ficam em branco com justificativa; fotografia e conclusão textual opcionais. Não exige climatização, equipamentos, água, resíduos ou infraestrutura. Sem alterações de mapa, IDs, RLS, tabelas, publicação automática ou mecanismo de sincronização. Homologação em navegador, Android e servidor pendente.
