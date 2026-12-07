'use strict';

const CJV_HELP = (() => {
  const topics = Object.freeze([
    {
      id: 'site',
      label: 'Para que serve o site?',
      terms: ['site', 'sistema', 'projeto', 'funciona', 'funcionalidade', 'objetivo', 'para que serve', 'o que faz', 'sobre'],
      answer: 'O CJV oferece um mapa interativo do campus para localizar ambientes, consultar informações e apoiar o registro de auditorias ambientais. O acompanhamento da iluminação e os indicadores dependem dos dados efetivamente coletados.'
    },
    {
      id: 'map',
      label: 'Como encontro uma sala?',
      terms: ['mapa', 'sala', 'encontrar', 'localizar', 'buscar', 'pesquisar', 'bloco', 'zoom', 'mover', 'explorar', 'andar'],
      answer: 'Use a busca na parte superior ou o seletor “Localizar sala ou setor”. Toque em um ambiente para abrir os detalhes. No celular, use “Explorar mapa” para movimentar e “Visão geral” para voltar ao enquadramento inicial.'
    },
    {
      id: 'lighting',
      label: 'Como registrar lâmpadas?',
      terms: ['lampada', 'lampadas', 'led', 'fluorescente', 'fluorescentes', 'iluminacao', 'luz', 'quantidade', 'contagem'],
      answer: 'Entre com uma conta de auditor autorizada, escolha o ambiente e inicie ou continue a auditoria. Na etapa Iluminação, registre o total, quantas são LED, fluorescentes ou outras, e eventuais defeitos. Não registre zero quando a quantidade não foi verificada. As etapas do formulário estão sendo simplificadas para a coleta de dezembro.'
    },
    {
      id: 'lightingReason',
      label: 'Por que estudamos a iluminação?',
      terms: ['por que', 'porque', 'escolhemos', 'escolheram', 'justificativa', 'motivo da escolha', 'tema escolhido', 'luz no tcc'],
      answer: 'A iluminação foi escolhida porque podemos contar lâmpadas por ambiente, comparar tecnologias LED e fluorescente e identificar oportunidades de melhoria. A porcentagem de LED mostra a composição da iluminação, não comprova eficiência energética sozinha. O consumo depende de potência e horas de uso documentadas.'
    },
    {
      id: 'indicatorModules',
      label: 'Quais temas o protótipo contempla?',
      terms: ['modulos', 'modulo', 'categorias ambientais', 'outros indicadores', 'outros temas', 'temas do prototipo', 'expansao futura'],
      answer: 'O protótipo foi organizado por temas. Iluminação é o módulo principal da pesquisa; resíduos está em preparação para os pontos do campus; água e climatização são possibilidades de expansão. Os módulos futuros não representam coletas ou indicadores já realizados.'
    },
    {
      id: 'indicators',
      label: 'Como funcionam os indicadores?',
      terms: ['indicador', 'indicadores', 'indice', 'indices', 'painel', 'percentual', 'porcentagem', 'campus todo', 'geral', 'grafico', 'resultado'],
      answer: 'Selecione a aba Iluminação no painel. O resumo mostra contagens locais de ambientes com total informado; o percentual de LED considera apenas ambientes com total e quantidade LED válidos. A visualização atual é preliminar e restrita à conta autorizada. A consolidação dos dados do campus e a classificação de desempenho ainda dependem de implementação e metodologia.'
    },
    {
      id: 'energy',
      label: 'Como é estimado o consumo?',
      terms: ['energia', 'consumo', 'kwh', 'watts', 'potencia', 'gasto', 'economia', 'hora de uso', 'horas'],
      answer: 'O consumo estimado de iluminação usa a quantidade de lâmpadas, a potência de cada tipo e as horas de uso: kWh/dia = soma(quantidade × potência em W × horas)/1.000. Sem potência e tempo de uso documentados, o site não deve informar consumo nem economia como se fossem medidos.'
    },
    {
      id: 'waste',
      label: 'Como registrar resíduos?',
      terms: ['residuo', 'residuos', 'lixo', 'lixeira', 'lixeiras', 'coleta seletiva', 'separacao', 'reciclagem', 'descarte', 'reciclavel'],
      answer: 'O levantamento de resíduos será realizado nos pontos de descarte e áreas coletivas definidos na amostra, observando lixeiras, identificação, separação, tipos de resíduos e fotografias. O fluxo específico por ponto está em preparação; não considere o cadastro atual de cada sala uma avaliação completa dos resíduos do campus.'
    },
    {
      id: 'account',
      label: 'Preciso de uma conta?',
      terms: ['entrar', 'login', 'senha', 'conta', 'cadastro', 'autorizacao', 'permissao', 'auditor', 'admin', 'administrador', 'acesso'],
      answer: 'O mapa pode ser consultado sem entrar. Para criar ou editar auditorias, é necessário solicitar uma conta e aguardar autorização. O administrador controla as permissões; resultados só ficam públicos após publicação autorizada.'
    },
    {
      id: 'sync',
      label: 'Meus registros foram salvos?',
      terms: ['salvar', 'salvo', 'salvou', 'salvei', 'gravou', 'salvamento', 'sincronizar', 'sincronizado', 'internet', 'offline', 'pendente', 'nuvem', 'perder dados', 'dados perdidos', 'concluida'],
      answer: '“Salvo localmente” confirma a gravação neste dispositivo; “Sincronizado” indica confirmação pelo Supabase, e “Concluída” depende de revisão da auditoria. São situações diferentes. Antes de trocar de aparelho ou limpar o navegador, confira a sincronização e mantenha um backup.'
    },
    {
      id: 'photos',
      label: 'Como funcionam as fotografias?',
      terms: ['foto', 'fotos', 'fotografia', 'fotografias', 'imagem', 'evidencia', 'camera', 'anexo', 'anexar'],
      answer: 'Fotografias devem ser anexadas à auditoria correspondente. O arquivo é salvo primeiro no dispositivo e só é considerado sincronizado após confirmação do armazenamento remoto. Não fotografe pessoas ou dados pessoais sem autorização.'
    },
    {
      id: 'backup',
      label: 'Como faço um backup?',
      terms: ['backup', 'copia', 'exportar', 'restaurar', 'zip', 'recuperar', 'restauracao'],
      answer: 'Na área da conta autorizada, existe a opção de exportar um ZIP das auditorias e fotografias disponíveis neste dispositivo. Esse arquivo é confidencial e não substitui o backup completo do banco e do armazenamento remoto. Se indicar arquivo parcial, confira as fotografias ausentes.'
    },
    {
      id: 'guide',
      label: 'Este assistente utiliza IA?',
      terms: ['chatbot', 'assistente', 'duvidas', 'ajuda', 'inteligencia artificial'],
      answer: 'Este assistente usa respostas previamente programadas para dúvidas sobre o site. Ele não se conecta a um modelo de inteligência artificial, não acessa auditorias privadas e não envia as perguntas para outro serviço.'
    },
    {
      id: 'reports',
      label: 'Como vejo os resultados?',
      terms: ['relatorio', 'relatorios', 'pdf', 'csv', 'planilha', 'tabela', 'tabelas', 'publicar', 'publicacao', 'baixar'],
      answer: 'A Central de Auditorias permite consultar registros autorizados e resultados publicados. O relatório analítico consolidado e sua exportação para os dados do TCC ainda estão em desenvolvimento; por isso, não há garantia de um PDF final disponível nesta versão.'
    }
  ]);

  const normalize = value => String(value || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const specificTerms = new Set([
    'backup', 'salvou', 'salvei', 'sincronizar', 'residuo', 'residuos',
    'lampada', 'lampadas', 'iluminacao', 'indicador', 'indicadores',
    'energia', 'consumo', 'chatbot', 'assistente'
  ]);

  function resolve(question) {
    const search = normalize(question);
    if (!search) return null;
    const padded = ' ' + search + ' ';
    let best = null;
    let bestScore = 0;

    for (const topic of topics) {
      let score = 0;
      for (const term of topic.terms) {
        const key = normalize(term);
        if (!key) continue;
        if (padded.includes(' ' + key + ' ')) {
          score += key.includes(' ') ? 7 : specificTerms.has(key) ? 5 : 2;
        }
        else if (key.length > 5 && search.split(' ').some(word =>
          word.length > 5 && (word.startsWith(key) || key.startsWith(word)))) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = topic;
      }
    }
    return bestScore ? best : null;
  }

  function answer(question) {
    if (!normalize(question)) return 'Escreva sua dúvida ou selecione um dos assuntos sugeridos.';
    const match = resolve(question);
    return match?.answer ||
      'Consigo orientar sobre o mapa, auditorias, iluminação, resíduos, indicadores, contas, fotografias, sincronização e backup. Escolha um dos assuntos sugeridos ou tente perguntar com outras palavras.';
  }

  function initialize() {
    const toggle = document.getElementById('helpToggle');
    const panel = document.getElementById('helpPanel');
    const close = document.getElementById('helpClose');
    const log = document.getElementById('helpMessages');
    const questions = document.getElementById('helpQuestions');
    const form = document.getElementById('helpForm');
    const input = document.getElementById('helpQuestion');
    if (!toggle || !panel || !close || !log || !questions || !form || !input) return;

    function addMessage(message, sender) {
      const item = document.createElement('p');
      item.className = 'help-message help-message-' + sender;
      item.textContent = message;
      log.append(item);
      while (log.childElementCount > 24) log.firstElementChild.remove();
      log.scrollTop = log.scrollHeight;
    }

    function submit(question) {
      const text = String(question || '').trim().slice(0, 200);
      if (!text) return;
      addMessage(text, 'visitor');
      addMessage(answer(text), 'guide');
      input.value = '';
    }

    function setOpen(open) {
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open) input.focus();
      else toggle.focus();
    }

    for (const topic of topics.filter(item =>
      ['site', 'map', 'lighting', 'lightingReason', 'indicatorModules', 'waste', 'indicators', 'sync'].includes(item.id))) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'help-question-choice';
      button.textContent = topic.label;
      button.addEventListener('click', () => submit(topic.label));
      questions.append(button);
    }

    addMessage('Olá! Posso explicar como usar o mapa, registrar auditorias e entender os indicadores. Escolha uma pergunta ou escreva sua dúvida.', 'guide');
    toggle.addEventListener('click', () => setOpen(panel.hidden));
    close.addEventListener('click', () => setOpen(false));
    form.addEventListener('submit', event => {
      event.preventDefault();
      submit(input.value);
    });
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading')
      document.addEventListener('DOMContentLoaded', initialize, { once: true });
    else initialize();
  }

  return Object.freeze({ answer, resolve, topics });
})();

globalThis.CJV_HELP = CJV_HELP;
