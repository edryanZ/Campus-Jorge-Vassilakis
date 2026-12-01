# CJV — Kit de proteção dos dados (prioridade 1)

**Estado: implementação e testes locais concluídos; backup do projeto REAL ainda não executado.**

Este kit prepara uma cópia externa e criptografada do PostgreSQL (via `pg_dump`) e dos arquivos de evidências do bucket privado `audit-evidence` (baixados previamente). Um `recibo.json` público, sem dados pessoais nem nomes de arquivos, registra contagens e SHA-256 do arquivo criptografado. Não substitui a homologação de restauração em ambiente separado.

A investigação de 01/12/2026 encontrou o Supabase com status `INACTIVE`, e a reativação foi solicitada com sucesso. O projeto voltou a **ACTIVE_HEALTHY** em 01/12/2026. As contagens foram novamente confirmadas: **3 auditorias, 44 revisões, 1 registro de evidência, 1 arquivo no Storage, 2 perfis, 0 solicitações de participação**, sem vínculos órfãos detectados. Estes dados comprovam o estado atual do banco, não a criação de backup.

## Requisitos do computador (Windows ou Linux)

- Python 3.10+ e as ferramentas `pg_dump`, `pg_restore` e `psql` do PostgreSQL (versão 17 ou compatível com o servidor).
- `age` e `age-keygen` instalados para criptografia por chave pública. Consulte https://github.com/FiloSottile/age
- Permissão autorizada de leitura na instância PostgreSQL do CJV.
- Unidade protegida por criptografia de disco (BitLocker ou equivalente), pois um arquivo temporário de backup em texto claro é criado e apagado depois da criptografia. Apagar arquivo não equivale a apagamento seguro.
- Acesso autorizado ao Storage privado do Supabase; baixar todos os objetos em uma pasta com os caminhos originais.

## Preparar a chave de criptografia

Em um terminal autorizado:

```powershell
age-keygen -o 'D:\CJV-CHAVES\identidade.txt'
```

Guarde a **chave privada** `identidade.txt` em local seguro *fora do Git, fora da pasta de backup e fora do ChatGPT*. Registre a **chave pública** que começa com `age1` para configurar o script. Se perder a chave privada, não conseguirá abrir os backups. Guarde uma segunda cópia da chave privada em local físico confiável e separado.

## Conexão segura ao banco

No painel Supabase do CJV, abra **Connect** e copie o host, a porta e o nome de usuário específicos da conexão PostgreSQL (direta ou pooler de sessão). **Não compartilhe a senha aqui.** Configure o arquivo `pgpass.conf` em pasta privada usando o formato padrão PostgreSQL `host:porta:database:usuário:senha` e aponte `PGPASSFILE` para ele. Ajuste as permissões do arquivo para somente seu usuário.

No PowerShell:

```powershell
$env:CJV_PGHOST = 'HOST_EXATO_OBTIDO_EM_CONNECT'
$env:CJV_PGPORT = '5432'
$env:CJV_PGUSER = 'USUARIO_EXATO_OBTIDO_EM_CONNECT'
$env:CJV_PGDATABASE = 'postgres'
$env:PGPASSFILE = 'D:\CJV-CHAVES\pgpass.conf'
$env:CJV_AGE_RECIPIENT = 'age1SUA_CHAVE_PUBLICA_AQUI'
```

O programa recusa uma conexão que não corresponda ao identificador do projeto CJV (`ebzsxyxuezugfaumyorn`). Senhas **não aparecem como argumentos na linha de comando**. Não salve o `pgpass.conf` no repositório.

## Fotografias antes do backup

No painel do projeto, abra **Storage → audit-evidence**. Baixe **todos** os objetos do bucket privado, preservando os caminhos de cada arquivo *dentro* da pasta de destino, por exemplo:

`D:\CJV-Storage\<pasta-do-proprietário>\<pasta-da-auditoria>\<arquivo-da-evidência>`

Não crie pastas baseadas em nomes imaginados; use os caminhos reais apresentados no Storage. O script compara o nome e o tamanho de **cada arquivo** com o catálogo do servidor e falha se faltar qualquer um. O script não busca arquivos privados automaticamente porque isso exigiria uma credencial específica que não deve entrar no site nem no GitHub.

## Executar e conferir

```powershell
python scripts\backup_seguro_cjv.py --output-dir 'D:\CJV-Backups' --storage-dir 'D:\CJV-Storage'
python -m unittest discover -s tests -p 'test_backup_seguro_cjv.py' -v
```

Se estiver usando o ZIP deste kit, execute o programa a partir da pasta descompactada. O diretório de saída **não pode** ficar dentro do repositório.

Resultados esperados:

- `cjv-backup-AAAAMMDDTHHMMSSZ.tar.gz.age` — arquivo **criptografado** com a cópia do PostgreSQL e objetos binários do Storage.
- `cjv-backup-AAAAMMDDTHHMMSSZ.recibo.json` — contagens, tamanho e SHA-256 para conferência; não contém senhas, e-mails ou nomes dos arquivos privados.

Sem fotos suficientes, sem conexão ou se o estado do banco mudar entre as verificações, o programa **aborta** e não considera o backup aprovado. O banco de produção nunca é escrito por ele.

### A etapa só estará concluída quando

1. O projeto Supabase voltar a `ACTIVE_HEALTHY` e os totais atuais forem registrados.
2. O backup `.age` for gerado e armazenado fora do computador original; a chave privada ficar em outro local seguro.
3. A integridade do arquivo (`SHA-256`) for conferida com o recibo.
4. Uma cópia **isolada** de teste for descriptografada, a lista de objetos PostgreSQL for validada e ao menos uma auditoria fictícia e uma foto forem restauradas e comparadas. **Nunca restaurar o dump de teste sobre o banco de produção.**
5. O inventário auxiliar do navegador de origem for exportado separadamente em CSV, pois não está incluído no PostgreSQL nem no ZIP de auditorias; ele não possui importador automático nesta versão.

**Limites técnicos:** `pg_dump` inclui dados e estrutura acessíveis à conta do PostgreSQL (inclusive metadados de Storage), mas **não** os bytes armazenados no Storage; estes são adicionados separadamente ao arquivo criptografado. `pg_dump` não exporta papéis globais, segredos do projeto, configurações OAuth/SMTP nem arquivos de configuração fora do banco. A restauração completa do ambiente exige procedimentos adicionais e testes de compatibilidade, principalmente com esquemas administrados do Supabase.

Referências: [Supabase — Database backups](https://supabase.com/docs/guides/platform/backups), [CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump), [Restaurar projeto para ambiente isolado](https://supabase.com/docs/guides/self-hosting/restore-from-platform).