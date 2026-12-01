# Dados, fotos, privacidade e recuperação

Os registros de auditoria e os Blobs das fotografias ficam no IndexedDB do dispositivo; os registros sincronizados também ficam no Supabase, sujeitos às autorizações do banco. Dado salvo localmente **não equivale** a envio confirmado.

Preservar `auditId`, `environmentId`, `evidenceId`, `mutationId`, revisões e snapshots de conflito. Não apagar registros, fotos, stores nem alterar chaves durante refatoração. O banco local encontra-se na versão 3.

As fotos anexadas pelo aplicativo têm limite de 10 MB por arquivo. O manifesto da auditoria e os bytes da evidência devem ser persistidos e confirmados; uma falha não pode ser mascarada como sincronização completa.

O botão de backup em Minha conta gera ZIP local com manifesto e arquivos disponíveis. O ZIP é **confidencial, sem criptografia**, pode conter dados pessoais e **não restaura automaticamente** o aplicativo. Se uma foto não tiver bytes locais, isso é indicado; não alegar que esse backup cobre arquivos ausentes. Confirmar a sessão antes de fornecer os dados.

Antes de qualquer migração/deploy, conferir o dispositivo original, não limpar dados do navegador e comparar dados no Supabase com as cópias locais.

## Restaurar backup local (v16.5.6)

A área **Minha conta** oferece importação explícita de arquivos ZIP gerados pelo CJV. O aplicativo valida cabeçalhos, diretório, CRC-32 de todos os arquivos, manifesto e vínculos entre auditorias/fotografias/conflitos, antes de gravar. Apenas ZIP sem compressão, de uma única parte e dentro dos limites aceitos; falhas abortam sem importar dados.

A importação exige conta autorizada e confirmação humana; considera o proprietário de cada auditoria. Registros já existentes no dispositivo **não são sobrescritos**; apenas auditorias ausentes e suas fotografias/conflitos são acrescentadas em uma única transação IndexedDB. Falha da transação impede importação parcial. Fotografias ausentes no arquivo são indicadas explicitamente.

Auditorias importadas recebem estado **CONFLICT**, exigindo conferência manual; não são enviadas automaticamente ao Supabase. Nenhuma restauração altera o banco remoto, publica dados ou vincula contas antigas sem permissão. Não apagar o ZIP original, limpar dados do dispositivo de origem ou assumir que um backup local representa toda a base do Supabase.

## Backup completo externo — prioridade 1

O ZIP local da interface **não** substitui backup do PostgreSQL, das contas, revisões e objetos binários do Supabase Storage nem inclui o inventário auxiliar de tombos. A rotina de recuperação externa foi preparada em `scripts/backup_seguro_cjv.py` e documentada em `docs/seguranca/prioridade-1-kit-backup-20261201.md`; armazena um dump e os arquivos físicos em arquivo criptografado com chave pública do operador. Falta realizar uma exportação real e uma restauração de teste isolada. Não copiar senhas, chaves privadas nem backups para este repositório.


## Colisão de duas abas (prioridade 2, branch v16.5.8)

O editor informa o último `mutationId` persistido e o IndexedDB compara esse valor na mesma transação que gravaria a nova auditoria. Caso outra aba tenha salvado antes, a tentativa fica em `conflicts` junto da versão anterior, a auditoria principal fica em `CONFLICT` e o editor antigo não pode continuar editando. Confirmações RPC atrasadas não eliminam essa quarentena. O histórico apresenta as duas versões em leitura, e o usuário autenticado pode reconhecer a decisão de manter a versão principal sem eliminar snapshots. Reentrada de dados da tentativa antiga é **manual**, com consentimento explícito. A alteração é apenas de metadados/snapshots locais, sem SQL de produção. A validação em navegador real ainda está pendente.


## Prioridade 3 — Fotografia e auditoria inseparáveis na gravação

Na branch v16.5.9, `saveEvidenceWithAudit` grava auditoria, vínculo e Blob na mesma transação IndexedDB. Uma falha de cota desfaz tudo; uma versão antiga de outra aba preserva a foto em quarentena `CONFLICT`. O autosave não mantém um ID provisório se o arquivo não foi gravado. A sincronização nunca envia fotografias órfãs ou em conflito e considera erro qualquer ID referenciado mas sem registro local.

O backup local usa `readBackupSnapshot`, que lê auditorias, evidências e conflitos em uma transação. Inclui marcadores explícitos das linhas de evidência ausentes e informa `PARCIAL`. Um ZIP com aviso PARCIAL permite recuperar respostas, mas **não prova que todas as fotos foram preservadas**.

No histórico, o proprietário autenticado pode optar por baixar fotos ausentes do Supabase Storage. A rotina confirma identificação, caminho canônico, tamanho e SHA-256, não substitui Blob local e não publica os dados. O ZIP v16.5.7 de fotos faltantes de uma auditoria já existente também é protegido por verificação de ID/proprietário e estado `CONFLICT`; esse comportamento está integrado à branch v16.5.9.

Leia `docs/seguranca/prioridade-3-fotografias-backup-20261201.md`. Ainda é obrigatório testar tudo em navegador e Android reais antes de usar em coleta.
