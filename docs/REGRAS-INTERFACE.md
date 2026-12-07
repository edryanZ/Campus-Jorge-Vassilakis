# Regras de interface e acessibilidade

Priorizar coleta confiável em aparelhos Android com pouca memória: layout responsivo, formulários legíveis, botões com área de toque adequada, contraste e foco visível. Não ocultar informações fundamentais atrás de animações ou controles inacessíveis.

O mapa deve oferecer navegação fixa e modo de exploração; o comando **Fixar mapa** não deve apagar a seleção ou o enquadramento, enquanto **Visão geral** restaura a planta.

Mensagens devem distinguir: salvo localmente, sincronizado no servidor, evidência pendente, conflito preservado e falha de conexão. Nunca apresentar falha de recuperação como perda dos envios já confirmados.

Fechar/trocar de tela deve tentar gravar alterações pendentes e fotos; avisar sobre dados não salvos. Não reexibir listas administrativas depois de logout ou troca de identidade. Respeitar `prefers-reduced-motion`.

Não acumular novas regras CSS apenas para cobrir antigas: verificar as media queries existentes e testar desktop e telas estreitas.


## Sessões privadas — prioridade 4
Ao trocar conta, sair ou identificar permissão revogada, ocultar imediatamente o formulário, histórico, Central de Auditorias, ocupação de ambientes e listas administrativas, mesmo com salvamento pendente ou falho. Nunca manter dados privados no DOM esperando o IndexedDB ou a rede. Preservar o máximo possível do formulário antes de limpar a tela, sinalizar se houve falha de persistência e não mostrar uma cópia temporária para a próxima conta. Ao retornar à sessão original, retentar a gravação sem sobrescrever versão mais recente. Respostas de chamadas antigas precisam ser ignoradas após mudança de geração/identidade.


## Prioridade 5 — Números e estados de coleta

O formulário deve mostrar erros de campos incoerentes antes de avançar e apontar o campo problemático, mantendo a versão parcial recuperável. `input[type=number]` com `validity.badInput` não pode virar campo vazio no `FormData`; bloquear fechamento/conclusão até correção. A interface separa status do documento (rascunho, em andamento, concluído), etapas revisadas e estado do envio (local, pendente, sincronizado, erro, conflito). Na Central, registro sincronizado sem coleta não deve aparecer como auditoria preenchida. A retificação precisa exibir o ID e a justificativa da auditoria anterior, sem prometer publicação automática.


## Ajuda rápida do site — v16.5.13

O painel de perguntas frequentes deve ser discreto, responsivo e utilizável com teclado e leitor de tela. Exibe respostas estáticas para dúvidas sobre funções existentes. Não precisa de login, não lê auditorias privadas, não utiliza APIs externas e não deve prometer relatórios ainda não disponíveis. A interface identifica explicitamente que são respostas programadas, não IA generativa.


## Indicadores temáticos — v16.5.15

O painel apresenta Iluminação como tema principal, Resíduos como categoria em preparação e Água/Climatização como expansões futuras. As categorias não implementadas nunca exibem dados simulados como se fossem reais. O botão de auditorias deve continuar acessível em qualquer tema. A seleção de sala inclui um resumo local de iluminação **apenas após autorização**. Nenhuma visita pública pode revelar dados privados do IndexedDB.

O painel no celular deve continuar horizontalmente navegável sem ocultar a planta. O texto "Por que a iluminação foi escolhida?" explica recorte de pesquisa, vantagens da contagem por ambiente e limites dos percentuais de LED. Resumos preliminares precisam indicar origem local e ausência de homologação geral.
