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


## Novo prazo e escopo aprovado — 07/12/2026

O inventário patrimonial (tombos e bens) foi **retirado do escopo atual**, sem exclusão de dados legados. A entrega de **16/12/2026** exige sistema com auditorias reais da **amostra metodologicamente definida** já coletadas, sincronizadas e exportadas em relatórios/tabelas/gráficos. Os 46 registros atuais do instrumento ainda precisam de conferência, pois há um agrupamento 23–26 anteriormente solicitado para remoção e o Bloco K está pendente. A escrita do TCC ficará concentrada no recesso 20/12–10/01 e no restante de janeiro, com versão integral planejada para 31/01/2027, revisão de fevereiro a abril e apresentação prevista para maio. Plano detalhado: `docs/PLANO-ENTREGA-TCC-16-DEZ-2026.md`.
