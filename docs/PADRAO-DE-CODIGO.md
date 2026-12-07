# Padrão de código do CJV

Este documento orienta as próximas alterações no aplicativo até a entrega de 16/12/2026. O objetivo é manter o sistema simples de ler, testar e explicar, sem alterar sua arquitetura ou perder dados durante a revisão.

## Estilo

- JavaScript, HTML e CSS: indentação de dois espaços, codificação UTF-8, fim de linha LF e linha final.
- Preferir nomes descritivos e consistentes com os módulos existentes. Nomes de variáveis e funções JavaScript permanecem em inglês quando seguem a convenção já adotada; textos apresentados ao usuário ficam em português claro.
- Funções curtas com uma responsabilidade identificável; separar busca de registros, cálculo e apresentação quando isso melhorar o entendimento.
- Comentários devem explicar **por que** uma regra existe, especialmente proteção contra perda de dados e restrições científicas. Evitar repetir literalmente o que uma instrução simples já faz.
- Datas, versões e histórico de alterações devem ficar no histórico do projeto e no Git, não dispersos em títulos de seções CSS.
- Não adicionar dependências ou arquitetura complexa sem necessidade para a coleta e os resultados do TCC.

## Regras de preservação

- Não alterar IDs permanentes de salas, auditorias e evidências para fins de refatoração.
- Não remover validações de valores, permissões de conta, backup, controle de concorrência e sincronização.
- Não substituir valores ausentes por zero, não preencher observações como se fossem medições e não criar classificações sem critérios aprovados.
- Manter o arquivo legado de patrimônio e seus dados, embora esse módulo esteja fora da interface atual.
- Todo ajuste que alterar comportamento requer teste de regressão, documentação e homologação antes de publicação.
- Não apagar histórico, autoria, créditos, licenças ou documentação de uso de ferramentas para sugerir origem diferente da real.

## Revisão incremental

1. **UI e ajuda:** limpar marcação, estilos e respostas, sem acessar os dados privados do navegador ou da conta.
2. **Indicadores:** separar leitura, soma e exibição; conferir as mesmas saídas antes e depois da refatoração.
3. **Cadastro do mapa:** manter correspondência de ambientes e IDs permanente.
4. **Coleta e sincronização:** revisar somente junto aos testes de dados, fotos, sessão e falha de conexão; não aplicar formatação ou reestruturação em massa sem cobertura.
5. **Relatórios e indicadores novos:** desenvolver usando esta convenção desde o início.

O painel de perguntas frequentes implementado em `site-help.js` utiliza correspondência de termos e textos escritos para o aplicativo. **Não utiliza IA generativa**, não envia perguntas a outros serviços e não precisa de credenciais. Isso deve ser descrito corretamente em qualquer documentação acadêmica.

## Verificação

Executar localmente `node --test tests/*.test.cjs` e testar a interface no navegador e celular antes de publicar. Os testes de simulação de JavaScript usados durante o desenvolvimento não substituem esses testes completos.
