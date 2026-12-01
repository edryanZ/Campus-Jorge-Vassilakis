# Roteiro de validação do protótipo

Este roteiro é operacional, sem prometer entregas ou datas não confirmadas.

1. **Integridade:** garantir que auditorias antigas e evidências sejam acessíveis, preservando IDs e conflitos.
2. **Segurança:** validar RLS e RPCs com administrador, auditor e participante autorizado em ambiente seguro.
3. **Coleta móvel:** testar preenchimento, foto, segundo plano, fechamento abrupto, modo offline e retomada.
4. **Sincronização:** confirmar status de cada auditoria e evidência no servidor, inclusive falhas e reconciliação manual.
5. **Acessibilidade:** verificar contraste, teclado, leitor de tela, controles de mapa e telas pequenas.
6. **Método acadêmico:** obter aprovação dos critérios de coleta, indicadores e amostragem antes de analisar resultados.
7. **Publicação:** comparar branch de teste e `main`, fazer backup e publicar apenas após autorização explícita, com testes no domínio de destino.

Não ativar deploy, Actions, serviços pagos ou publicar registros privados para realizar esta validação.


## Estado da etapa de validação de dados (01/12/2026)

O código da prioridade 5 foi implementado na branch de testes v16.5.11, com 24 testes simulados próprios e regressões parciais. Não é autorização para iniciar coletas reais: o checklist de campo ainda depende de backup PostgreSQL+Storage, testes com perfis ADMIN/AUDITOR em browser/Android, verificações no banco e conclusão das próximas prioridades.
