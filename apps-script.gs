/**
 * Estás a Ler? — servidor leve (Google Apps Script + Folha de Cálculo Google)
 * Versão do script: 1.0.0 · schemaVersion: 1
 *
 * O QUE FAZ
 *   Recebe pedidos da app (index.html) e guarda/lê os dados na Folha de Cálculo
 *   à qual este script está ligado. Um script e uma folha por professor.
 *
 * COMO INSTALAR (resumo — o guia completo está na app e no README.md)
 *   1. Criar uma Folha de Cálculo Google nova na conta institucional.
 *   2. Menu Extensões › Apps Script. Apagar o código de exemplo e colar este ficheiro. Guardar.
 *   3. Voltar à folha e recarregar a página. Aparece o menu «Estás a Ler?».
 *   4. Estás a Ler? › Configurar (1.ª vez). Autorizar. Copiar o TOKEN DE PROFESSOR mostrado.
 *   5. No editor do Apps Script: Implementar › Nova implementação › Tipo: Aplicação Web
 *      Executar como: Eu · Quem tem acesso: Qualquer pessoa. Copiar o URL (termina em /exec).
 *   6. Na app: colar o URL e o token › Testar ligação.
 *
 * SEGURANÇA (limites reais)
 *   - O token de professor e os códigos dos alunos NUNCA ficam em claro: guarda-se um hash
 *     SHA-256 (com um segredo aleatório, «pepper») nas Propriedades do script.
 *   - Quem tiver o URL do script e um código válido consegue escrever como esse aluno.
 *     Quem tiver o URL e o token consegue ler tudo. Guarde o token como uma palavra-passe.
 *   - A folha contém alcunhas e registos de leitura (sem nomes). Não partilhe a folha com alunos.
 *
 * ESQUEMA DE DADOS (schemaVersion 1) — um separador por entidade, todos com coluna «turma»:
 *   Turmas        turma, nome, anoLetivo, estado(ativa|arquivada), moderacaoPrevia(sim|nao), limiares(JSON), criadoEm, atualizadoEm, servidorEm
 *   Alunos        alunoId, turma, alcunha, estado(ativo|revogado), criadoEm, atualizadoEm, servidorEm
 *   Livros        id(=turma|livroId), turma, livroId, isbn, titulo, autor, paginas, sinopse, capaUrl, origem, validadoProf(sim|nao), criadoPor, atualizadoEm, servidorEm
 *   Estantes      id(=alunoId:livroId), turma, alunoId, livroId, estado(a_ler|lido|abandonado|quero_ler), paginasTotal, paginaAtual, inicio, fim, classifFinal, atualizadoEm, apagado(sim|nao), servidorEm
 *   Sessoes       id(UUID), turma, alunoId, livroId, data(AAAA-MM-DD), pagina, estrelas(1-5), frase, partilhar(sim|nao), estadoModeracao(|pendente|aprovada|oculta), criadoEm, atualizadoEm, servidorEm
 *   Opinioes      id(UUID), turma, alunoId, livroId, estrelas, texto, estado(pendente|aprovada|oculta), atualizadoEm, servidorEm
 *   Recomendacoes id(UUID), turma, alunoId, livroId, nota, criadoEm, lidaEm, atualizadoEm, servidorEm
 *   Registo       quando, acao, codigoErro, versaoCliente   (log técnico, sem dados pessoais)
 *
 * PROTOCOLO
 *   Pedido (POST, corpo JSON enviado como text/plain): { acao, turma, credencial, dados, versaoCliente }
 *   Resposta: { ok: true, dados } ou { ok: false, erro: "codigo_do_erro" }
 */

// ============================================================ CONFIG
var VERSAO_SCRIPT = '1.0.0';
var SCHEMA_VERSION = 1;
var LIMITE_PEDIDO = 200000;        // bytes por pedido
var LOTE_MAX = 50;                 // registos por pedido «enviar»
var LIMITE = { frase: 280, texto: 1000, nota: 500, titulo: 200, autor: 150, sinopse: 3000, alcunha: 30, nome: 60, capaUrl: 300 };
var FALHAS_MAX = 20;               // tentativas de credencial falhadas antes do bloqueio
var BLOQUEIO_S = 600;              // 10 minutos
var ESPERA_LOCK_MS = 30000;
var CAPAS_PERMITIDAS = ['https://covers.openlibrary.org/', 'https://books.google.com/', 'http://books.google.com/', 'https://books.googleusercontent.com/'];

var SEPARADORES = {
  Turmas: ['turma', 'nome', 'anoLetivo', 'estado', 'moderacaoPrevia', 'limiares', 'criadoEm', 'atualizadoEm', 'servidorEm'],
  Alunos: ['alunoId', 'turma', 'alcunha', 'estado', 'criadoEm', 'atualizadoEm', 'servidorEm'],
  Livros: ['id', 'turma', 'livroId', 'isbn', 'titulo', 'autor', 'paginas', 'sinopse', 'capaUrl', 'origem', 'validadoProf', 'criadoPor', 'atualizadoEm', 'servidorEm'],
  Estantes: ['id', 'turma', 'alunoId', 'livroId', 'estado', 'paginasTotal', 'paginaAtual', 'inicio', 'fim', 'classifFinal', 'atualizadoEm', 'apagado', 'servidorEm'],
  Sessoes: ['id', 'turma', 'alunoId', 'livroId', 'data', 'pagina', 'estrelas', 'frase', 'partilhar', 'estadoModeracao', 'criadoEm', 'atualizadoEm', 'servidorEm'],
  Opinioes: ['id', 'turma', 'alunoId', 'livroId', 'estrelas', 'texto', 'estado', 'atualizadoEm', 'servidorEm'],
  Recomendacoes: ['id', 'turma', 'alunoId', 'livroId', 'nota', 'criadoEm', 'lidaEm', 'atualizadoEm', 'servidorEm'],
  Registo: ['quando', 'acao', 'codigoErro', 'versaoCliente']
};

// Colunas numéricas (lidas como número); as restantes são texto.
var NUMERICAS = { paginas: 1, paginasTotal: 1, paginaAtual: 1, classifFinal: 1, pagina: 1, estrelas: 1 };

// ============================================================ MENU E CONFIGURAÇÃO

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('Estás a Ler?')
      .addItem('Configurar (1.ª vez)', 'configurar')
      .addItem('Gerar novo token de professor/mediador', 'novoToken')
      .addItem('Verificar separadores', 'verificarSeparadores')
      .addToUi();
  } catch (e) { /* sem interface (ex.: execução pelo editor) */ }
}

/** Cria os separadores, o segredo («pepper») e o token de professor. Pode ser executada mais do que uma vez. */
function configurar() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Este script tem de ser criado a partir da Folha de Cálculo (Extensões › Apps Script).');
  verificarSeparadores();
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('pepper')) props.setProperty('pepper', aleatorioHex(32));
  if (!props.getProperty('prof')) {
    novoToken();
  } else {
    mostrar('A folha já estava configurada. Os separadores foram verificados.\n\nSe perdeu o token de professor/mediador, use «Gerar novo token de professor/mediador».');
  }
}

/** Gera um novo token de professor (o anterior deixa de funcionar). */
function novoToken() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('pepper')) props.setProperty('pepper', aleatorioHex(32));
  var token = aleatorioHex(24);
  props.setProperty('prof', hash('prof|' + token));
  mostrar('TOKEN DE PROFESSOR/MEDIADOR (copie agora — não volta a ser mostrado):\n\n' + token +
          '\n\nCole-o na app, no assistente de configuração, junto com o URL da aplicação Web.');
}

function verificarSeparadores() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SEPARADORES).forEach(function (nome) {
    var cab = SEPARADORES[nome];
    var sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
    var atual = sh.getRange(1, 1, 1, cab.length).getValues()[0];
    var igual = cab.every(function (c, i) { return String(atual[i]) === c; });
    if (!igual) {
      sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    sh.getRange(1, 1, sh.getMaxRows(), cab.length).setNumberFormat('@');
  });
  // Remove a folha inicial vazia criada pelo Google (ex.: «Folha1»), se existir.
  ss.getSheets().forEach(function (sh) {
    if (/^(Folha|Página|Pagina|Sheet|Planilha)\s?1$/i.test(sh.getName()) && sh.getLastRow() === 0 && sh.getLastColumn() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh);
  });
}

function mostrar(msg) {
  try { SpreadsheetApp.getUi().alert(msg); }
  catch (e) { console.log(msg); } // executado a partir do editor: ver «Registo de execução»
}

// ============================================================ ENTRADA HTTP

function doGet() {
  return json({ ok: true, dados: { servico: "Estás a Ler?", versao: VERSAO_SCRIPT, nota: 'Use a app para comunicar com este servidor.' } });
}

function doPost(e) {
  var pedido;
  try {
    var corpo = e && e.postData && e.postData.contents;
    if (!corpo) return erro('pedido_vazio');
    if (corpo.length > LIMITE_PEDIDO) return erro('pedido_grande');
    pedido = JSON.parse(corpo);
    if (!pedido || typeof pedido !== 'object') return erro('json_invalido');
  } catch (err) {
    return erro('json_invalido');
  }
  var acao = String(pedido.acao || '');
  var fn = ACOES[acao];
  if (!fn || !Object.prototype.hasOwnProperty.call(ACOES, acao)) {
    registar(acao.slice(0, 30), 'acao_desconhecida', pedido.versaoCliente);
    return erro('acao_desconhecida');
  }
  try {
    var dados = pedido.dados && typeof pedido.dados === 'object' ? pedido.dados : {};
    return json({ ok: true, dados: fn(pedido, dados) });
  } catch (err) {
    if (err && (err.codigoApp || err.motivo)) {
      if (err.registar) registar(acao, err.codigoApp, pedido.versaoCliente);
      return erro(err.codigoApp || err.motivo);
    }
    registar(acao, 'interno: ' + String(err && err.message || err).slice(0, 120), pedido.versaoCliente);
    return erro('erro_interno');
  }
}

var ACOES = {
  ping: acaoPing,
  // aluno
  entrar: acaoEntrar,
  enviar: acaoEnviar,
  mural: acaoMural,
  meusDados: acaoMeusDados,
  // professor
  profVerificar: acaoProfVerificar,
  turmaGuardar: acaoTurmaGuardar,
  alunosCriar: acaoAlunosCriar,
  codigoRevogar: acaoCodigoRevogar,
  alcunhaDefinir: acaoAlcunhaDefinir,
  painel: acaoPainel,
  moderar: acaoModerar,
  recomendar: acaoRecomendar,
  livroCorrigir: acaoLivroCorrigir
};

// ============================================================ AÇÕES — PÚBLICAS

function acaoPing() {
  var configurado = !!PropertiesService.getScriptProperties().getProperty('prof');
  return { versao: VERSAO_SCRIPT, schemaVersion: SCHEMA_VERSION, configurado: configurado, agora: agoraIso() };
}

// ============================================================ AÇÕES — ALUNO

function acaoEntrar(p) {
  var a = autenticarAluno(p);
  var t = obterTurma(a.turma);
  var aluno = lerSeparador('Alunos', a.turma).filter(function (x) { return x.alunoId === a.alunoId; })[0];
  return {
    alunoId: a.alunoId,
    alcunha: aluno ? aluno.alcunha : '',
    turma: a.turma,
    nomeTurma: t ? t.nome : a.turma,
    moderacaoPrevia: t ? t.moderacaoPrevia !== 'nao' : true,
    arquivada: t ? t.estado === 'arquivada' : false
  };
}

/** Recebe um lote de registos do aluno e faz upsert (idempotente por ID). */
function acaoEnviar(p, dados) {
  var a = autenticarAluno(p);
  var t = obterTurma(a.turma);
  if (t && t.estado === 'arquivada') falhar('turma_arquivada');
  var moderacao = t ? t.moderacaoPrevia !== 'nao' : true;
  var registos = Array.isArray(dados.registos) ? dados.registos : [];
  if (registos.length > LOTE_MAX) falhar('lote_grande');

  var grupos = { Livros: [], Estantes: [], Sessoes: [], Opinioes: [], RecLidas: [] };
  var aceites = [], rejeitados = [];
  registos.forEach(function (r) {
    try {
      var reg = r && r.registo;
      if (!reg || typeof reg !== 'object') throw motivo('registo_invalido');
      switch (r.entidade) {
        case 'livro': grupos.Livros.push(validarLivro(reg, a)); break;
        case 'estante': grupos.Estantes.push(validarEstante(reg, a)); break;
        case 'sessao': grupos.Sessoes.push(validarSessao(reg, a)); break;
        case 'opiniao': grupos.Opinioes.push(validarOpiniao(reg, a)); break;
        case 'recomendacaoLida': grupos.RecLidas.push(validarRecLida(reg, a)); break;
        default: throw motivo('entidade_desconhecida');
      }
      aceites.push({ entidade: r.entidade, id: String(reg.id || reg.livroId || '') });
    } catch (err) {
      rejeitados.push({ entidade: String(r && r.entidade || '').slice(0, 20), id: String(r && r.registo && (r.registo.id || r.registo.livroId) || '').slice(0, 60), motivo: err.motivo || 'registo_invalido' });
    }
  });

  comLock(function () {
    var agora = agoraIso();
    // Livros: um aluno só cria fichas novas; não altera fichas existentes.
    upsert('Livros', grupos.Livros, function (atual, novo) { return atual ? null : novo; }, agora);
    upsert('Estantes', grupos.Estantes, fundirPorData(a.alunoId), agora);
    upsert('Sessoes', grupos.Sessoes, function (atual, novo) {
      if (atual && atual.alunoId !== a.alunoId) return null;
      if (atual && maisAntigo(novo, atual)) return null;
      var mudou = !atual || atual.frase !== novo.frase || atual.partilhar !== novo.partilhar;
      novo.estadoModeracao = mudou
        ? (novo.partilhar === 'sim' && novo.frase ? (moderacao ? 'pendente' : 'aprovada') : '')
        : atual.estadoModeracao;
      return novo;
    }, agora);
    upsert('Opinioes', grupos.Opinioes, function (atual, novo) {
      if (atual && atual.alunoId !== a.alunoId) return null;
      if (atual && maisAntigo(novo, atual)) return null;
      var mudou = !atual || atual.texto !== novo.texto;
      novo.estado = mudou ? (novo.texto ? (moderacao ? 'pendente' : 'aprovada') : 'aprovada') : atual.estado;
      return novo;
    }, agora);
    if (grupos.RecLidas.length) {
      upsert('Recomendacoes', grupos.RecLidas, function (atual, novo) {
        if (!atual || atual.alunoId !== a.alunoId || atual.lidaEm) return null;
        atual.lidaEm = novo.lidaEm;
        atual.atualizadoEm = agora;
        return atual;
      }, agora, true);
    }
    marcarAlteracao(a.turma, agora);
  });
  return { aceites: aceites, rejeitados: rejeitados };
}

/** Mural da turma: só dados pseudonimizados e conteúdos aprovados. */
function acaoMural(p, dados) {
  var a = autenticarAluno(p);
  var ult = ultimaAlteracao(a.turma);
  var minhas = lerSeparador('Recomendacoes', a.turma).filter(function (r) { return r.alunoId === a.alunoId; });
  var base = { agora: agoraIso(), recomendacoes: minhas };
  if (dados.desde && ult && String(dados.desde) >= ult) { base.semAlteracoes = true; return base; }

  var ver = PropertiesService.getScriptProperties().getProperty('ver_' + a.turma) || '';
  var cache = CacheService.getScriptCache();
  var chave = 'mural_' + a.turma;
  var guardado = cache.get(chave);
  if (guardado) {
    try { var g = JSON.parse(guardado); if (g.ver === ver) { base.mural = g.mural; return base; } } catch (e) { }
  }
  var mural = calcularMural(a.turma);
  try { cache.put(chave, JSON.stringify({ ver: ver, mural: mural }), 21600); } catch (e) { /* demasiado grande para a cache */ }
  base.mural = mural;
  return base;
}

/** Restauro num dispositivo novo: devolve os dados do próprio aluno. */
function acaoMeusDados(p, dados) {
  var a = autenticarAluno(p);
  var desde = String(dados.desde || '');
  function meus(sep) {
    return lerSeparador(sep, a.turma).filter(function (x) { return x.alunoId === a.alunoId && (!desde || x.servidorEm > desde); });
  }
  var estantes = meus('Estantes'), sessoes = meus('Sessoes'), opinioes = meus('Opinioes'), recs = meus('Recomendacoes');
  var ids = {};
  estantes.concat(sessoes, opinioes, recs).forEach(function (x) { ids[x.livroId] = 1; });
  var livros = lerSeparador('Livros', a.turma).filter(function (l) { return ids[l.livroId]; });
  return { agora: agoraIso(), estantes: estantes, sessoes: sessoes, opinioes: opinioes, recomendacoes: recs, livros: livros };
}

// ============================================================ AÇÕES — PROFESSOR

function acaoProfVerificar(p) {
  autenticarProf(p);
  return { turmas: lerSeparador('Turmas'), versao: VERSAO_SCRIPT };
}

function acaoTurmaGuardar(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var limiares = d.limiares && typeof d.limiares === 'object' ? JSON.stringify(d.limiares).slice(0, 500) : '';
  var obj = {
    id: turma, turma: turma,
    nome: texto(d.nome, LIMITE.nome) || turma,
    anoLetivo: texto(d.anoLetivo, 9),
    estado: d.estado === 'arquivada' ? 'arquivada' : 'ativa',
    moderacaoPrevia: d.moderacaoPrevia === false || d.moderacaoPrevia === 'nao' ? 'nao' : 'sim',
    limiares: limiares,
    criadoEm: agoraIso(), atualizadoEm: agoraIso()
  };
  comLock(function () {
    var agora = agoraIso();
    upsert('Turmas', [obj], function (atual, novo) {
      if (atual) {
        novo.criadoEm = atual.criadoEm;
        if (!novo.limiares) novo.limiares = atual.limiares;
      }
      return novo;
    }, agora, false, 'turma');
    marcarAlteracao(turma, agora);
  });
  return { turma: turma };
}

/** Cria alunos (alunoId + alcunha + código). O código só é guardado como hash. */
function acaoAlunosCriar(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var lista = Array.isArray(d.alunos) ? d.alunos : [];
  if (!lista.length || lista.length > 60) falhar('lista_invalida');
  var props = PropertiesService.getScriptProperties();
  var criados = [], colisoes = [];
  comLock(function () {
    var agora = agoraIso();
    var linhas = [];
    lista.forEach(function (x) {
      var alunoId = validarUuid(x.alunoId);
      var codigo = validarCodigoAluno(x.codigo);
      var h = hashCodigo(turma, codigo);
      if (props.getProperty('c_' + h) || props.getProperty('a_' + alunoId)) { colisoes.push(alunoId); return; }
      props.setProperty('c_' + h, JSON.stringify({ a: alunoId, t: turma }));
      props.setProperty('a_' + alunoId, h);
      linhas.push({ id: alunoId, alunoId: alunoId, turma: turma, alcunha: texto(x.alcunha, LIMITE.alcunha) || 'Leitor', estado: 'ativo', criadoEm: agora, atualizadoEm: agora });
      criados.push(alunoId);
    });
    upsert('Alunos', linhas, null, agora, false, 'alunoId');
    marcarAlteracao(turma, agora);
  });
  return { criados: criados, colisoes: colisoes };
}

/** Revoga o código atual de um aluno e associa-lhe um código novo (os dados mantêm-se). */
function acaoCodigoRevogar(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var alunoId = validarUuid(d.alunoId);
  var codigo = validarCodigoAluno(d.codigoNovo);
  var props = PropertiesService.getScriptProperties();
  comLock(function () {
    var antigo = props.getProperty('a_' + alunoId);
    if (!antigo) falhar('aluno_desconhecido');
    var dadosAntigos = JSON.parse(props.getProperty('c_' + antigo) || '{}');
    if (dadosAntigos.t !== turma) falhar('aluno_desconhecido');
    var h = hashCodigo(turma, codigo);
    if (props.getProperty('c_' + h)) falhar('colisao');
    props.deleteProperty('c_' + antigo);
    props.setProperty('c_' + h, JSON.stringify({ a: alunoId, t: turma }));
    props.setProperty('a_' + alunoId, h);
    marcarAlteracao(turma, agoraIso());
  });
  return { alunoId: alunoId };
}

function acaoAlcunhaDefinir(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var alunoId = validarUuid(d.alunoId);
  var alcunha = texto(d.alcunha, LIMITE.alcunha);
  if (!alcunha) falhar('alcunha_vazia');
  comLock(function () {
    var agora = agoraIso();
    upsert('Alunos', [{ id: alunoId }], function (atual) {
      if (!atual || atual.turma !== turma) return null;
      atual.alcunha = alcunha; atual.atualizadoEm = agora;
      return atual;
    }, agora, true, 'alunoId');
    marcarAlteracao(turma, agora);
  });
  return { alunoId: alunoId };
}

/** Painel do professor: todas as linhas da turma alteradas desde «desde» (hora do servidor). */
function acaoPainel(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var desde = String(d.desde || '');
  var agora = agoraIso();
  var ult = ultimaAlteracao(turma);
  if (desde && ult && desde >= ult) return { agora: agora, semAlteracoes: true };
  function novos(sep) {
    return lerSeparador(sep, turma).filter(function (x) { return !desde || String(x.servidorEm) > desde; });
  }
  return {
    agora: agora,
    turmas: lerSeparador('Turmas').filter(function (t) { return t.turma === turma; }),
    alunos: novos('Alunos'), livros: novos('Livros'), estantes: novos('Estantes'),
    sessoes: novos('Sessoes'), opinioes: novos('Opinioes'), recomendacoes: novos('Recomendacoes')
  };
}

/** Aprovar ou ocultar opiniões, frases partilhadas e sinopses escritas por alunos. */
function acaoModerar(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var itens = Array.isArray(d.itens) ? d.itens.slice(0, 200) : [];
  var porTipo = { opiniao: [], frase: [], livro: [] };
  itens.forEach(function (i) {
    var estado = i.estado === 'oculta' ? 'oculta' : 'aprovada';
    if (porTipo[i.tipo]) porTipo[i.tipo].push({ id: String(i.id || '').slice(0, 120), estado: estado });
  });
  comLock(function () {
    var agora = agoraIso();
    upsert('Opinioes', porTipo.opiniao, function (atual, novo) {
      if (!atual || atual.turma !== turma) return null;
      atual.estado = novo.estado; return atual;
    }, agora, true);
    upsert('Sessoes', porTipo.frase, function (atual, novo) {
      if (!atual || atual.turma !== turma || !atual.frase) return null;
      atual.estadoModeracao = novo.estado; return atual;
    }, agora, true);
    upsert('Livros', porTipo.livro.map(function (x) { return { id: turma + '|' + x.id, estado: x.estado }; }), function (atual, novo) {
      if (!atual || atual.turma !== turma) return null;
      if (novo.estado === 'aprovada') atual.validadoProf = 'sim';
      else { atual.sinopse = ''; atual.validadoProf = 'sim'; }
      return atual;
    }, agora, true);
    marcarAlteracao(turma, agora);
  });
  return { moderados: itens.length };
}

function acaoRecomendar(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var r = d.recomendacao || {};
  var obj = {
    id: validarUuid(r.id), turma: turma, alunoId: validarUuid(r.alunoId),
    livroId: validarLivroId(r.livroId), nota: texto(r.nota, LIMITE.nota),
    criadoEm: agoraIso(), lidaEm: '', atualizadoEm: agoraIso()
  };
  comLock(function () {
    var agora = agoraIso();
    upsert('Recomendacoes', [obj], function (atual, novo) {
      if (atual) { novo.criadoEm = atual.criadoEm; novo.lidaEm = atual.lidaEm; }
      return novo;
    }, agora);
    marcarAlteracao(turma, agora);
  });
  return { id: obj.id };
}

function acaoLivroCorrigir(p, d) {
  autenticarProf(p);
  var turma = validarCodigoTurma(d.turma);
  var l = validarLivro(d.livro || {}, { turma: turma, alunoId: 'professor' });
  l.validadoProf = 'sim';
  comLock(function () {
    var agora = agoraIso();
    upsert('Livros', [l], function (atual, novo) {
      if (atual) novo.criadoPor = atual.criadoPor;
      return novo;
    }, agora);
    marcarAlteracao(turma, agora);
  });
  return { livroId: l.livroId };
}

// ============================================================ MURAL

function calcularMural(turma) {
  var t = obterTurma(turma);
  var alunos = {};
  lerSeparador('Alunos', turma).forEach(function (a) { alunos[a.alunoId] = a; });
  var ativos = function (id) { return alunos[id] && alunos[id].estado !== 'revogado'; };
  var estantes = lerSeparador('Estantes', turma).filter(function (e) { return e.apagado !== 'sim' && ativos(e.alunoId); });
  var stats = {};
  estantes.forEach(function (e) {
    var s = stats[e.livroId] || (stats[e.livroId] = { aLer: 0, lidos: 0, abandonados: 0, queremLer: 0, leitores: 0, somaClassif: 0, nClassif: 0 });
    if (e.estado === 'a_ler') s.aLer++;
    if (e.estado === 'lido') s.lidos++;
    if (e.estado === 'abandonado') s.abandonados++;
    if (e.estado === 'quero_ler') s.queremLer++; else s.leitores++;
    if ((e.estado === 'lido' || e.estado === 'abandonado') && e.classifFinal >= 1) { s.somaClassif += e.classifFinal; s.nClassif++; }
  });
  var livros = lerSeparador('Livros', turma).filter(function (l) { return stats[l.livroId]; }).map(function (l) {
    var s = stats[l.livroId];
    return {
      livroId: l.livroId, isbn: l.isbn, titulo: l.titulo, autor: l.autor, paginas: l.paginas,
      sinopse: (l.origem !== 'manual' || l.validadoProf === 'sim') ? l.sinopse : '',
      capaUrl: l.capaUrl, origem: l.origem,
      aLer: s.aLer, lidos: s.lidos, abandonados: s.abandonados, queremLer: s.queremLer, leitores: s.leitores,
      media: s.nClassif ? Math.round(s.somaClassif / s.nClassif * 10) / 10 : null, nClassif: s.nClassif
    };
  });
  var opinioes = lerSeparador('Opinioes', turma).filter(function (o) { return o.estado === 'aprovada' && o.texto && ativos(o.alunoId); })
    .map(function (o) { return { id: o.id, livroId: o.livroId, alcunha: alunos[o.alunoId].alcunha, estrelas: o.estrelas, texto: o.texto, data: String(o.atualizadoEm).slice(0, 10) }; });
  var frases = lerSeparador('Sessoes', turma).filter(function (s) { return s.partilhar === 'sim' && s.estadoModeracao === 'aprovada' && s.frase && ativos(s.alunoId); })
    .map(function (s) { return { id: s.id, livroId: s.livroId, alcunha: alunos[s.alunoId].alcunha, frase: s.frase, data: s.data }; });
  return { nomeTurma: t ? t.nome : turma, livros: livros, opinioes: opinioes.slice(-200), frases: frases.slice(-200) };
}

// ============================================================ VALIDAÇÃO

function motivo(m) { var e = new Error(m); e.motivo = m; return e; }
function falhar(codigo, registarNoLog) { var e = new Error(codigo); e.codigoApp = codigo; e.registar = !!registarNoLog; throw e; }

function texto(v, max) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}
function inteiro(v, min, max) {
  var n = Number(v);
  if (!isFinite(n) || Math.floor(n) !== n || n < min || n > max) throw motivo('numero_invalido');
  return n;
}
function inteiroOpc(v, min, max) { return (v === '' || v === null || v === undefined) ? '' : inteiro(v, min, max); }
function dataIso(v, obrigatoria) {
  var s = String(v || '');
  if (!s) { if (obrigatoria) throw motivo('data_invalida'); return ''; }
  if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(s) || isNaN(Date.parse(s))) throw motivo('data_invalida');
  return s.slice(0, 30);
}
function validarUuid(v) {
  var s = String(v || '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s)) { var e = motivo('id_invalido'); e.codigoApp = 'id_invalido'; throw e; }
  return s;
}
function validarLivroId(v) {
  var s = String(v || '');
  if (!/^(isbn:\d{9}[\dX]|isbn:\d{13}|ol:OL\d{1,12}[WM]|gb:[A-Za-z0-9_-]{4,20}|m:[0-9a-f-]{36}|ex:[a-z0-9-]{1,40})$/.test(s)) {
    var e = motivo('livro_invalido'); e.codigoApp = 'livro_invalido'; throw e;
  }
  return s;
}
function validarCodigoTurma(v) {
  var s = String(v || '').trim();
  if (!/^[A-Za-z0-9-]{2,20}$/.test(s)) falhar('turma_invalida');
  return s;
}
function validarCodigoAluno(v) {
  var s = String(v || '').toUpperCase().trim();
  if (!/^[A-HJ-KM-NP-Z2-9]{6}$/.test(s)) falhar('codigo_invalido');
  return s;
}
function validarCapa(v) {
  var s = texto(v, LIMITE.capaUrl);
  if (!s) return '';
  for (var i = 0; i < CAPAS_PERMITIDAS.length; i++) if (s.indexOf(CAPAS_PERMITIDAS[i]) === 0) return s.replace(/^http:/, 'https:');
  return '';
}
function validarLivro(r, a) {
  var livroId = validarLivroId(r.livroId);
  var titulo = texto(r.titulo, LIMITE.titulo);
  if (!titulo) throw motivo('titulo_vazio');
  var origem = ['openlibrary', 'googlebooks', 'manual', 'exemplo'].indexOf(r.origem) >= 0 ? r.origem : 'manual';
  return {
    id: a.turma + '|' + livroId, turma: a.turma, livroId: livroId,
    isbn: texto(r.isbn, 13).replace(/[^\dX]/g, ''), titulo: titulo, autor: texto(r.autor, LIMITE.autor),
    paginas: inteiroOpc(r.paginas, 1, 10000), sinopse: texto(r.sinopse, LIMITE.sinopse),
    capaUrl: validarCapa(r.capaUrl), origem: origem,
    validadoProf: origem === 'manual' && r.sinopse ? 'nao' : 'sim',
    criadoPor: a.alunoId, atualizadoEm: dataIso(r.atualizadoEm) || agoraIso()
  };
}
function validarEstante(r, a) {
  var livroId = validarLivroId(r.livroId);
  var estados = ['a_ler', 'lido', 'abandonado', 'quero_ler'];
  if (estados.indexOf(r.estado) < 0) throw motivo('estado_invalido');
  return {
    id: a.alunoId + ':' + livroId, turma: a.turma, alunoId: a.alunoId, livroId: livroId, estado: r.estado,
    paginasTotal: inteiroOpc(r.paginasTotal, 1, 10000), paginaAtual: inteiroOpc(r.paginaAtual, 0, 10000),
    inicio: dataIso(r.inicio), fim: dataIso(r.fim), classifFinal: inteiroOpc(r.classifFinal, 1, 5),
    atualizadoEm: dataIso(r.atualizadoEm, true), apagado: r.apagado ? 'sim' : 'nao'
  };
}
function validarSessao(r, a) {
  return {
    id: validarUuid(r.id), turma: a.turma, alunoId: a.alunoId, livroId: validarLivroId(r.livroId),
    data: dataIso(r.data, true).slice(0, 10), pagina: inteiro(r.pagina, 0, 10000), estrelas: inteiro(r.estrelas, 1, 5),
    frase: texto(r.frase, LIMITE.frase), partilhar: r.partilhar ? 'sim' : 'nao', estadoModeracao: '',
    criadoEm: dataIso(r.criadoEm, true), atualizadoEm: dataIso(r.atualizadoEm, true)
  };
}
function validarOpiniao(r, a) {
  return {
    id: validarUuid(r.id), turma: a.turma, alunoId: a.alunoId, livroId: validarLivroId(r.livroId),
    estrelas: inteiro(r.estrelas, 1, 5), texto: texto(r.texto, LIMITE.texto), estado: 'pendente',
    atualizadoEm: dataIso(r.atualizadoEm, true)
  };
}
function validarRecLida(r) {
  return { id: validarUuid(r.id), lidaEm: dataIso(r.lidaEm, true) };
}

// ============================================================ CREDENCIAIS

function autenticarAluno(p) {
  var turma = validarCodigoTurma(p.turma);
  verificarBloqueio('f_' + turma);
  var codigo = String(p.credencial || '').toUpperCase().trim();
  if (!/^[A-HJ-KM-NP-Z2-9]{6}$/.test(codigo)) { contarFalha('f_' + turma); falhar('credencial_invalida'); }
  var v = PropertiesService.getScriptProperties().getProperty('c_' + hashCodigo(turma, codigo));
  if (!v) { contarFalha('f_' + turma); falhar('credencial_invalida'); }
  var d = JSON.parse(v);
  if (d.t !== turma) { contarFalha('f_' + turma); falhar('credencial_invalida'); }
  return { alunoId: d.a, turma: turma };
}

function autenticarProf(p) {
  verificarBloqueio('f_prof');
  var guardado = PropertiesService.getScriptProperties().getProperty('prof');
  if (!guardado) falhar('servidor_nao_configurado');
  var token = String(p.credencial || '');
  if (!token || token.length > 100 || !iguais(hash('prof|' + token), guardado)) { contarFalha('f_prof'); falhar('credencial_invalida'); }
}

function verificarBloqueio(chave) {
  var n = Number(CacheService.getScriptCache().get(chave) || 0);
  if (n >= FALHAS_MAX) falhar('bloqueado_temporariamente', true);
}
function contarFalha(chave) {
  var c = CacheService.getScriptCache();
  var n = Number(c.get(chave) || 0) + 1;
  c.put(chave, String(n), BLOQUEIO_S);
}
function hashCodigo(turma, codigo) { return hash('aluno|' + turma + '|' + codigo); }
function hash(s) {
  var pepper = PropertiesService.getScriptProperties().getProperty('pepper') || '';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pepper + '|' + s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}
function iguais(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function aleatorioHex(n) {
  var s = '';
  while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
  return s.slice(0, n);
}

// ============================================================ FOLHA

function comLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ESPERA_LOCK_MS)) falhar('servidor_ocupado', true);
  try { return fn(); } finally { lock.releaseLock(); }
}

function folha(nome) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
  if (!sh) falhar('folha_nao_configurada', true);
  return sh;
}

/** Lê um separador como lista de objetos (opcionalmente só de uma turma). */
function lerSeparador(nome, turma) {
  var sh = folha(nome), cab = SEPARADORES[nome];
  var n = sh.getLastRow() - 1;
  if (n < 1) return [];
  var valores = sh.getRange(2, 1, n, cab.length).getValues();
  var iTurma = cab.indexOf('turma');
  var out = [];
  for (var i = 0; i < valores.length; i++) {
    if (turma && iTurma >= 0 && String(valores[i][iTurma]) !== turma) continue;
    out.push(linhaParaObj(cab, valores[i]));
  }
  return out;
}

function linhaParaObj(cab, linha) {
  var o = {};
  for (var i = 0; i < cab.length; i++) {
    var v = linha[i];
    if (v instanceof Date) v = v.toISOString();
    if (NUMERICAS[cab[i]]) o[cab[i]] = (v === '' || v === null) ? '' : Number(v);
    else {
      v = (v === null || v === undefined) ? '' : String(v);
      if (/^'[=+\-@]/.test(v)) v = v.slice(1);
      o[cab[i]] = v;
    }
  }
  return o;
}

function objParaLinha(cab, o) {
  return cab.map(function (c) {
    var v = o[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'number') return v;
    v = String(v);
    return /^[=+\-@]/.test(v) ? "'" + v : v; // impede fórmulas vindas de texto dos alunos
  });
}

/**
 * Upsert idempotente por ID (coluna indicada, por omissão a 1.ª).
 * fundir(atual|null, novo) devolve o objeto a gravar, ou null para não alterar.
 * soAtualizar: não cria linhas novas.
 */
function upsert(nome, objs, fundir, agora, soAtualizar, campoId) {
  if (!objs || !objs.length) return;
  var sh = folha(nome), cab = SEPARADORES[nome];
  var colId = cab.indexOf(campoId || cab[0]);
  var n = sh.getLastRow() - 1;
  var ids = n > 0 ? sh.getRange(2, colId + 1, n, 1).getValues() : [];
  var mapa = {};
  for (var i = 0; i < ids.length; i++) mapa[String(ids[i][0])] = i + 2;
  var novos = [], idxNovos = {};
  objs.forEach(function (o) {
    var id = String(o.id);
    var linha = mapa[id];
    var final;
    if (linha) {
      var atual = linhaParaObj(cab, sh.getRange(linha, 1, 1, cab.length).getValues()[0]);
      final = fundir ? fundir(atual, o) : o;
      if (!final) return;
      final.servidorEm = agora;
      var r = sh.getRange(linha, 1, 1, cab.length);
      r.setNumberFormat('@');
      r.setValues([objParaLinha(cab, final)]);
    } else if (!soAtualizar) {
      if (idxNovos[id] !== undefined) {           // o mesmo ID repetido no lote
        final = fundir ? fundir(novos[idxNovos[id]], o) : o;
        if (final) { final.servidorEm = agora; novos[idxNovos[id]] = final; }
        return;
      }
      final = fundir ? fundir(null, o) : o;
      if (!final) return;
      final.servidorEm = agora;
      idxNovos[id] = novos.length;
      novos.push(final);
    }
  });
  if (novos.length) {
    var r2 = sh.getRange(sh.getLastRow() + 1, 1, novos.length, cab.length);
    r2.setNumberFormat('@');
    r2.setValues(novos.map(function (o) { return objParaLinha(cab, o); }));
  }
}

function fundirPorData(alunoId) {
  return function (atual, novo) {
    if (atual && atual.alunoId !== alunoId) return null;
    if (atual && maisAntigo(novo, atual)) return null;
    return novo;
  };
}
function maisAntigo(novo, atual) {
  var n = Date.parse(novo.atualizadoEm), a = Date.parse(atual.atualizadoEm);
  return !isNaN(n) && !isNaN(a) && n < a;
}

function obterTurma(turma) {
  return lerSeparador('Turmas').filter(function (t) { return t.turma === turma; })[0] || null;
}

function marcarAlteracao(turma, quando) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('ult_' + turma, quando);
  props.setProperty('ver_' + turma, Utilities.getUuid()); // versão para a cache do mural
}
function ultimaAlteracao(turma) { return PropertiesService.getScriptProperties().getProperty('ult_' + turma) || ''; }

function registar(acao, codigo, versao) {
  try {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Registo');
    if (!sh) return;
    if (sh.getLastRow() > 5000) sh.deleteRows(2, 1000); // mantém o registo pequeno
    sh.appendRow([agoraIso(), String(acao).slice(0, 30), String(codigo).slice(0, 150), String(versao || '').slice(0, 20)]);
  } catch (e) { }
}

// ============================================================ UTILITÁRIOS

function agoraIso() { return new Date().toISOString(); }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function erro(codigo) { return json({ ok: false, erro: codigo }); }

/** Migração de dados entre versões do esquema (igual no cliente). Versão 1: nada a migrar. */
function migrar(dados, deVersao) {
  if (deVersao === SCHEMA_VERSION) return dados;
  return dados;
}
