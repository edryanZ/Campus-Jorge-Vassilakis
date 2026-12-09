# Homologação da coleta rápida de iluminação

## Execução isolada

Em uma cópia da branch de testes, com Node.js e Python instalados:

```sh
python -m pip install playwright
python -m playwright install chromium
python scripts/homologar_coleta_iluminacao.py
```

O script sobe servidor somente em 127.0.0.1, usa contextos temporários, bloqueia service workers e toda comunicação externa, substitui a configuração e o módulo remoto apenas nas requisições do navegador. Não modifica os arquivos da aplicação, não acessa o Supabase e não usa dados reais. O IndexedDB é real e descartado ao fechar cada contexto. O script executa a regressão Node e verifica duas larguras de tela, seleção do mapa, três etapas, erro de contagem, fechamento e recuperação, conclusão e indicadores. Não usa GitHub Actions.

## Critérios de liberação

- Regressão Node e os dois cenários Chromium aprovados.
- Revisar visualmente a navegação, o mapa e os campos em Android físico.
- Verificar, com banco isolado e contas de teste autorizadas, criação, retomada, envio, histórico, privacidade e fotografia.
- Conferir backup e amostra antes de publicar em produção.
- Amostra operacional fechada em 09/12/2026: Sala 2 (A), Sala 12 (C) e Sala 18 (D) representam os grupos de salas de aula repetitivas.
- Confirmar explicitamente a publicação; não misturar os registros fictícios com os dados da pesquisa.

**Estado em 07/12/2026:** roteiro executável preparado; execução integral na versão real pendente devido à indisponibilidade de transferência do repositório ao ambiente local. Não equivale a homologação concluída.
