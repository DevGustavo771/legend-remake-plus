// Legend Remake Plus — processo principal (Electron)
// Abre o site oficial do Legend Remake (com as abas de contas dele) e injeta o painel de automações.
const { app, BrowserWindow, WebContentsView, ipcMain, session, protocol, net, shell, Menu, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

const SITE = 'https://servidor.legendremake.com/h5/';
// O jogo tem mais de um servidor (S1, S2…), cada um no seu endereço, todos em *.legendremake.com. Devolve a origem do servidor ou '' se não for um.
function servidorDe(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith('.legendremake.com') && /^\/h5(\/|$)/.test(u.pathname) ? u.origin : ''; } catch (_) { return ''; }
}

// ---------- desempenho: contas em segundo plano continuam rodando ----------
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ---------- configuração e temas (pasta de dados do usuário) ----------
const pastaDados = () => app.getPath('userData');
const pastaTemas = () => path.join(pastaDados(), 'temas');
const arqTemas = () => path.join(pastaTemas(), 'temas.json');
const arqJanela = () => path.join(pastaDados(), 'janela.json');
const lerJson = (f, padrao) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return padrao; } };
let temas = {};   // { "/h5/assets/.../arquivo.webp": "nome-local.png" }
const arqCfg = () => path.join(pastaDados(), 'config.json');
let cfgApp = {};  // { castelo: 'padrao'|'inverno'|'proprio', batalha: 0..17 }

// Esquema próprio para servir as imagens trocadas (com CORS liberado, igual o site)
protocol.registerSchemesAsPrivileged([{ scheme: 'lrtema', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

if (!app.requestSingleInstanceLock()) app.quit();

// Uma janela só, com uma página por servidor (S1, S2…), uma por cima da outra. Todas continuam rodando; a da frente é a que aparece.
// As contas de todos os servidores ficam juntas na barra de abas, que o painel desenha (ver "abas dos dois servidores" no painel.js).
let janela = null, daFrente = null;
const paginas = new Set();   // { view, wc, servidor, abas }
const paginaDe = e => [...paginas].find(p => p.wc === e.sender);
const numeroServidor = s => { const n = /^https:\/\/s(\d+)\./.exec(s || ''); return n ? +n[1] : 1; };
const rodar = (p, c) => p.wc.executeJavaScript(c).catch(() => {});
// O Chrome baixa para 1 quadro por segundo a página 100% coberta. Cada uma fica 1 pixel acima da de baixo: sobra uma linha dela à mostra e o jogo não freia.
function ajustar() { if (!janela || janela.isDestroyed()) return; const [width, height] = janela.getContentSize(); janela.contentView.children.forEach((v, k) => v.setBounds({ x: 0, y: -k, width, height })); }
function titulo() { if (daFrente && janela && !janela.isDestroyed()) janela.setTitle(`Legend Remake Plus · S${numeroServidor(daFrente.servidor)}${daFrente.titulo ? ' · ' + daFrente.titulo : ''}`); }
function trazer(p) {
  const antes = daFrente; daFrente = p;
  janela.contentView.addChildView(p.view); ajustar(); p.wc.focus(); titulo();
  if (antes && antes !== p) { rodar(antes, 'window.__lrFrente&&__lrFrente(false)'); rodar(p, 'window.__lrFrente&&__lrFrente(true)'); }
}
function avisarAbas() { for (const p of paginas) rodar(p, `window.__lrAbas&&__lrAbas(${JSON.stringify([...paginas].filter(o => o !== p).map(o => ({ origem: o.servidor, abas: o.abas })))})`); }
// clique em outro servidor: o site trocaria a página inteira e derrubaria as contas abertas
async function trocarServidor(de, url) {
  const alvo = servidorDe(url), aberta = () => [...paginas].find(p => p !== de && p.servidor === alvo);
  let contas = 1;
  if (!aberta()) try { contas = await de.wc.executeJavaScript("window.__lrContas?__lrContas():document.querySelectorAll('iframe').length"); } catch (_) {}
  if (!janela || janela.isDestroyed()) return;
  const p = aberta();
  if (p) { trazer(p); rodar(p, "window.__lrAbaAcao&&__lrAbaAcao('mais',0)"); return; }   // já aberta: vai direto para o login de mais uma conta
  if (contas) trazer(criarPagina(url)); else { de.servidor = alvo; de.abas = []; de.wc.loadURL(url); }   // sem conta aberta, usa a mesma página
}
function criarPagina(url) {
  const view = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true, nodeIntegration: false, sandbox: false,
    backgroundThrottling: false, spellcheck: false,
  } });
  const wc = view.webContents, p = { view, wc, servidor: servidorDe(url), abas: [], titulo: '' };
  view.setBackgroundColor('#0b0b0d'); paginas.add(p);
  // links externos (Discord, recarga, site) abrem no navegador do sistema
  wc.setWindowOpenHandler(({ url }) => {
    const s = servidorDe(url);
    if (s && s === p.servidor) return { action: 'allow' };
    if (s) trocarServidor(p, url); else if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-navigate', (e, u) => { p.servidor = servidorDe(u) || p.servidor; p.abas = []; titulo(); avisarAbas(); });
  wc.on('will-navigate', e => {
    const s = servidorDe(e.url); if (!e.isMainFrame || !s || s === p.servidor) return;
    e.preventDefault(); trocarServidor(p, e.url);
  });
  wc.on('page-title-updated', (e, t) => { p.titulo = t.replace(/^Legend Remake\s*·?\s*/, ''); titulo(); });
  wc.on('enter-html-full-screen', () => janela.setFullScreen(true));
  wc.on('leave-html-full-screen', () => janela.setFullScreen(false));
  wc.on('before-input-event', (e, inp) => {
    if (inp.type !== 'keyDown') return;
    if (inp.key === 'F11') { janela.setFullScreen(!janela.isFullScreen()); e.preventDefault(); }
    if (inp.key === 'F12') { wc.toggleDevTools(); e.preventDefault(); }
    if (inp.key === 'F5' || (inp.control && inp.key.toLowerCase() === 'r')) { wc.reload(); e.preventDefault(); }
  });
  wc.loadURL(url).catch(() => {});
  return p;
}
function criarJanela() {
  const pos = lerJson(arqJanela(), { width: 1400, height: 860 });
  janela = new BrowserWindow({
    ...pos, minWidth: 1024, minHeight: 640,
    title: 'Legend Remake Plus', backgroundColor: '#0b0b0d',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
  });
  Menu.setApplicationMenu(null);
  if (pos.max) janela.maximize();
  janela.on('close', () => {
    try { fs.writeFileSync(arqJanela(), JSON.stringify({ ...janela.getNormalBounds(), max: janela.isMaximized() })); } catch (_) {}
  });
  janela.on('closed', () => { for (const p of paginas) try { p.wc.close(); } catch (_) {} paginas.clear(); janela = null; daFrente = null; });
  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) janela.on(ev, () => { ajustar(); setTimeout(ajustar, 120); });
  janela.on('focus', () => { if (daFrente) daFrente.wc.focus(); });
  trazer(criarPagina(SITE));
}
ipcMain.on('lr:abas', (e, j) => {
  const p = paginaDe(e); if (!p) return;
  try { p.abas = JSON.parse(String(j)).slice(0, 32).map(a => ({ i: a.i | 0, nome: String(a.nome || '').slice(0, 60), cor: String(a.cor || '').slice(0, 40) })); } catch (_) { return; }
  avisarAbas();
});
ipcMain.on('lr:irPara', (e, origem, acao, i) => {
  const p = [...paginas].find(x => x.servidor === origem); if (!p || !['abrir', 'fechar'].includes(acao)) return;
  if (acao === 'abrir') trazer(p);
  rodar(p, `window.__lrAbaAcao&&__lrAbaAcao('${acao}',${i | 0})`);
});

function configurarTemas(ses) {
  fs.mkdirSync(pastaTemas(), { recursive: true });
  temas = lerJson(arqTemas(), {});
  cfgApp = lerJson(arqCfg(), {});
  if (typeof cfgApp.castelo === 'number') { cfgApp.batalha = cfgApp.castelo; cfgApp.castelo = 'padrao'; }   // migração da 1.1
  // migração da 1.2: a imagem própria do castelo deixa de ser redirecionamento
  for (const k of ['/h5/assets/conv/ui/zh_cn/swf/castlemap1.swf_0.webp', '/h5/assets/conv/ui/zh_cn/swf/castlemap1.swf_0.png']) {
    if (temas[k]) { if (!temas['castelo:proprio']) temas['castelo:proprio'] = temas[k]; delete temas[k]; fs.writeFileSync(arqTemas(), JSON.stringify(temas, null, 2)); }
  }
  protocol.handle('lrtema', req => {
    const nome = decodeURIComponent(new URL(req.url).pathname.replace(/^\//, ''));
    const arq = path.join(pastaTemas(), path.basename(nome));
    return net.fetch(pathToFileURL(arq).toString()).then(r => new Response(r.body, {
      headers: { 'content-type': /\.png$/i.test(arq) ? 'image/png' : /\.webp$/i.test(arq) ? 'image/webp' : 'image/jpeg', 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
    }));
  });
  // troca a imagem do jogo pela do tema (o caminho é comparado sem o ?v=...)
  ses.webRequest.onBeforeRequest({ urls: ['https://*.legendremake.com/*'] }, (det, cb) => {
    const u = new URL(det.url);
    const previa = u.searchParams.has('lrprev');   // miniaturas do painel nunca são trocadas
    // castelo e batalhas agora são trocados ao vivo pelo painel (direto na textura do jogo)
    const local = !previa && temas[u.pathname];
    if (local && /\.(webp|png|jpe?g)$/i.test(u.pathname)) return cb({ redirectURL: 'lrtema://img/' + encodeURIComponent(local) });
    cb({});
  });
}
function salvarTemas() { fs.writeFileSync(arqTemas(), JSON.stringify(temas, null, 2)); }

// ---------- ponte com o painel ----------
ipcMain.on('lr:temas', e => { e.returnValue = temas; });
ipcMain.on('lr:visualCfg', e => { e.returnValue = { castelo: cfgApp.castelo || 'padrao', batalha: cfgApp.batalha | 0 }; });
ipcMain.handle('lr:definirVisual', async (e, chave, valor) => {
  cfgApp[chave] = valor; fs.writeFileSync(arqCfg(), JSON.stringify(cfgApp, null, 2));
  return true;   // sem limpar cache: o painel aplica na hora
});
ipcMain.handle('lr:salvarTema', async (e, chave, nomeArquivo, bytes) => {
  const ext = (path.extname(nomeArquivo) || '.png').toLowerCase();
  const nome = crypto.createHash('md5').update(chave).digest('hex').slice(0, 12) + ext;
  fs.writeFileSync(path.join(pastaTemas(), nome), Buffer.from(bytes));
  temas[chave] = nome; salvarTemas();
  if (chave.startsWith('/')) await session.defaultSession.clearCache();
  return true;
});
ipcMain.handle('lr:removerTema', async (e, chave) => {
  const nome = temas[chave]; delete temas[chave]; salvarTemas();
  if (nome && !Object.values(temas).includes(nome)) { try { fs.unlinkSync(path.join(pastaTemas(), nome)); } catch (_) {} }
  await session.defaultSession.clearCache();
  return true;
});
ipcMain.handle('lr:abrirPastaTemas', () => shell.openPath(pastaTemas()));
// Status das automações em arquivo: pasta "status" ao lado do launcher (o .exe portátil), com reservas
// (AppData e Documentos) caso o Windows bloqueie. "status-ao-vivo.txt" = o momento; "log-AAAA-MM-DD.txt" = o histórico do dia.
let pastaStatus = null;
function acharPastaStatus() {
  const cands = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) cands.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'status'));
  cands.push(path.join(path.dirname(process.execPath), 'status'));
  try { cands.push(path.join(app.getPath('userData'), 'status')); } catch (_) {}
  try { cands.push(path.join(app.getPath('documents'), 'LegendRemakePlus')); } catch (_) {}
  for (const dir of cands) {
    try { fs.mkdirSync(dir, { recursive: true }); const t = path.join(dir, '.teste'); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t); return dir; } catch (_) {}
  }
  return null;
}
ipcMain.on('lr:status', (e, agora, linhas) => {
  try {
    const n = numeroServidor(servidorDe(e.sender.getURL())), suf = n > 1 ? '-S' + n : '';   // cada servidor com o seu arquivo
    if (!pastaStatus) pastaStatus = acharPastaStatus();
    if (!pastaStatus) return;
    fs.writeFileSync(path.join(pastaStatus, 'status-ao-vivo' + suf + '.txt'), String(agora || '') + '\nPasta: ' + pastaStatus + '\n');
    if (linhas) fs.appendFileSync(path.join(pastaStatus, 'log-' + new Date().toISOString().slice(0, 10) + suf + '.txt'), String(linhas));
  } catch (_) { pastaStatus = null; }
});
ipcMain.handle('lr:abrirPastaStatus', () => { if (!pastaStatus) pastaStatus = acharPastaStatus(); return pastaStatus ? shell.openPath(pastaStatus) : 'sem pasta'; });
// ---------- atualização automática do painel ----------
// O painel (painel.js) é o que muda quase toda versão. Ao abrir, o launcher lê atualizacao.json no GitHub; se houver
// painel mais novo, compatível com este launcher (campo "requer"), baixa, confere o SHA-256 e guarda na pasta de dados.
// Vale a partir do próximo carregamento da página. Launcher (o .exe) mais novo: só avisa, com link para baixar.
const REPO_RAW = process.env.LR_REPO_RAW || 'https://raw.githubusercontent.com/DevGustavo771/legend-remake-plus/main/';
const VERSAO_APP = require('../package.json').version;
const pastaAtual = () => path.join(pastaDados(), 'atualizacao');
const cmpVer = (a, b) => { const x = String(a || '0').split('.').map(n => +n || 0), y = String(b || '0').split('.').map(n => +n || 0); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
let infoAtualizacao = { painel: VERSAO_APP, launcher: VERSAO_APP, launcherNovo: null, launcherBaixado: null, launcherBaixando: null, baixouAgora: null, erro: null };
function painelLocal() {
  const meta = lerJson(path.join(pastaAtual(), 'painel.json'), null);
  const arq = path.join(pastaAtual(), 'painel.js');
  if (cfgApp.autoAtualizar !== false && meta && cmpVer(meta.versao, VERSAO_APP) > 0 && cmpVer(meta.requer, VERSAO_APP) <= 0 && fs.existsSync(arq)) {
    try {
      const txt = fs.readFileSync(arq, 'utf8');
      if (crypto.createHash('sha256').update(txt).digest('hex') === meta.sha256) { infoAtualizacao.painel = meta.versao; return txt; }
    } catch (_) {}
  }
  infoAtualizacao.painel = VERSAO_APP;
  return fs.readFileSync(path.join(__dirname, 'painel.js'), 'utf8');
}
// ---------- autoatualização do próprio .exe (só no portátil do Windows) ----------
// Baixa o .exe da release para a pasta de dados e confere tamanho e SHA-256 com o atualizacao.json. A troca só acontece quando a
// pessoa clica em "Reiniciar o launcher" (lr:reiniciar). Se algo falhar, o launcher atual continua valendo e sobra o botão de baixar.
const BASE_EXE = process.env.LR_REPO_RAW || 'https://github.com/DevGustavo771/legend-remake-plus/releases/download/';
const arqExeNovo = () => path.join(pastaAtual(), 'launcher-novo.exe');
const exePortatil = () => (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) || '';
function hashArquivo(arq) { return new Promise((ok, erro) => { const h = crypto.createHash('sha256'); fs.createReadStream(arq).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', erro); }); }
let baixandoExe = false;
async function baixarExe(l) {
  const x = l && l.exe;
  if (!exePortatil() || baixandoExe || !x || !String(x.url || '').startsWith(BASE_EXE) || !/^[0-9a-f]{64}$/.test(x.sha256 || '') || !(x.tamanho > 0 && x.tamanho < 400e6)) return;
  if (cfgApp.trocaTentada === l.versao) return;   // já tentou trocar por essa versão e não deu: fica o botão de baixar
  if (infoAtualizacao.launcherBaixado && infoAtualizacao.launcherBaixado.sha256 === x.sha256) return;
  baixandoExe = true; const parte = arqExeNovo() + '.parte'; let fd = null;
  try {
    fs.mkdirSync(pastaAtual(), { recursive: true });
    if (!(fs.existsSync(arqExeNovo()) && await hashArquivo(arqExeNovo()) === x.sha256)) {
      infoAtualizacao.launcherBaixando = 0;
      const r = await net.fetch(x.url, { cache: 'no-store' }); if (!r.ok || !r.body) throw new Error('http ' + r.status);
      const h = crypto.createHash('sha256'); let n = 0; fd = fs.openSync(parte, 'w');
      for await (const pedaco of r.body) {
        const b = Buffer.from(pedaco); n += b.length; if (n > x.tamanho) throw new Error('arquivo maior que o esperado');
        fs.writeSync(fd, b); h.update(b); infoAtualizacao.launcherBaixando = Math.floor(n / x.tamanho * 100);
      }
      fs.closeSync(fd); fd = null;
      if (n !== x.tamanho || h.digest('hex') !== x.sha256) throw new Error('arquivo não confere');
      fs.rmSync(arqExeNovo(), { force: true }); fs.renameSync(parte, arqExeNovo());
    }
    infoAtualizacao.launcherBaixado = { versao: l.versao, sha256: x.sha256, novidades: l.novidades || '' };
  } catch (e) { if (fd !== null) try { fs.closeSync(fd); } catch (_) {} try { fs.rmSync(parte, { force: true }); } catch (_) {} infoAtualizacao.erroLauncher = String(e && e.message || e); }
  infoAtualizacao.launcherBaixando = null; baixandoExe = false;
}
// ao abrir já atualizado: apaga o que sobrou da troca
function limparTroca() {
  const exe = exePortatil(); if (!exe) return;
  if (cfgApp.trocaTentada && cmpVer(cfgApp.trocaTentada, VERSAO_APP) <= 0) {
    delete cfgApp.trocaTentada; try { fs.writeFileSync(arqCfg(), JSON.stringify(cfgApp)); } catch (_) {}
    for (const f of [arqExeNovo(), exe + '.antigo', exe + '.novo']) try { fs.rmSync(f, { force: true }); } catch (_) {}
  }
}
async function verificarAtualizacao() {
  if (cfgApp.autoAtualizar === false) return;
  try {
    const r = await net.fetch(REPO_RAW + 'atualizacao.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    const m = await r.json();
    if (m.launcher && cmpVer(m.launcher.versao, VERSAO_APP) > 0) { infoAtualizacao.launcherNovo = m.launcher; baixarExe(m.launcher); }
    if (!m.painel || cmpVer(m.painel.versao, VERSAO_APP) <= 0 || cmpVer(m.painel.requer, VERSAO_APP) > 0) return;
    const meta = lerJson(path.join(pastaAtual(), 'painel.json'), null);
    if (meta && meta.versao === m.painel.versao && meta.sha256 === m.painel.sha256) return;   // já baixado
    const rp = await net.fetch(REPO_RAW + (m.painel.arquivo || 'src/painel.js') + '?t=' + Date.now(), { cache: 'no-store' });
    if (!rp.ok) throw new Error('http ' + rp.status);
    const txt = await rp.text();
    if (crypto.createHash('sha256').update(txt).digest('hex') !== m.painel.sha256) throw new Error('arquivo não confere');
    fs.mkdirSync(pastaAtual(), { recursive: true });
    fs.writeFileSync(path.join(pastaAtual(), 'painel.js'), txt);
    fs.writeFileSync(path.join(pastaAtual(), 'painel.json'), JSON.stringify({ versao: m.painel.versao, requer: m.painel.requer || VERSAO_APP, sha256: m.painel.sha256, novidades: m.painel.novidades || '' }));
    infoAtualizacao.baixouAgora = { versao: m.painel.versao, novidades: m.painel.novidades || '' };
  } catch (e) { infoAtualizacao.erro = String(e && e.message || e); }
}
ipcMain.on('lr:painel', e => { e.returnValue = painelLocal(); });
ipcMain.on('lr:atualizacao', e => { e.returnValue = { ...infoAtualizacao, app: VERSAO_APP, ligada: cfgApp.autoAtualizar !== false }; });
ipcMain.handle('lr:autoAtualizar', (e, on) => { cfgApp.autoAtualizar = !!on; try { fs.writeFileSync(arqCfg(), JSON.stringify(cfgApp)); } catch (_) {} if (on) verificarAtualizacao(); return true; });
ipcMain.handle('lr:baixarLauncher', () => { const u = infoAtualizacao.launcherNovo && infoAtualizacao.launcherNovo.pagina; if (u && /^https:\/\/github\.com\/DevGustavo771\//.test(u)) shell.openExternal(u); return !!u; });
ipcMain.handle('lr:recarregar', e => { e.sender.reload(); infoAtualizacao.baixouAgora = null; return true; });
// Fecha e abre o launcher de novo. O .exe portátil extrai tudo numa pasta temporária e a apaga ao fechar; por isso um
// comando à parte espera o processo do .exe antigo terminar (process.ppid) e só então abre o launcher outra vez.
let reiniciando = false;
function sair() { setTimeout(() => app.quit(), 200); setTimeout(() => app.exit(0), 4000); }   // o exit é para o caso de alguma página segurar o fechamento
ipcMain.handle('lr:reiniciar', async ev => {
  if (reiniciando) return true; reiniciando = true;
  const exe = exePortatil();
  if (exe) {
    // tem .exe novo baixado e conferido: troca na mesma hora em que reinicia
    // o novo é copiado para o lado do antigo e conferido ANTES de fechar; depois a troca é só renomear
    const lb = infoAtualizacao.launcherBaixado; let novo = '';
    if (lb) {
      cfgApp.trocaTentada = lb.versao; try { fs.writeFileSync(arqCfg(), JSON.stringify(cfgApp)); } catch (_) {}
      try { await fs.promises.copyFile(arqExeNovo(), exe + '.novo'); if (await hashArquivo(exe + '.novo') === lb.sha256) novo = exe + '.novo'; } catch (_) {}
      if (!novo) try { fs.rmSync(exe + '.novo', { force: true }); } catch (_) {}
    }
    const env = { ...process.env, LR_EXE: exe }; delete env.LR_NOVO; if (novo) env.LR_NOVO = novo;
    const pid = process.ppid | 0, sis = '"%SystemRoot%\\System32\\';
    const bat = path.join(pastaDados(), 'reiniciar.cmd');
    try {
      fs.writeFileSync(bat, ['@echo off', 'set LR_N=0', ':espera',
        `${sis}tasklist.exe" /nh /fi "PID eq ${pid}" 2>nul | ${sis}find.exe" " ${pid} " >nul`,
        'if errorlevel 1 goto abre', 'set /a LR_N+=1 >nul', 'if %LR_N% geq 60 goto abre',
        `${sis}ping.exe" -n 2 127.0.0.1 >nul`, 'goto espera', ':abre',
        'if not defined LR_NOVO goto inicia', 'set LR_N=0',
        // o antigo vira .antigo; se o novo não entrar no lugar, o antigo volta
        ':troca', 'move /y "%LR_EXE%" "%LR_EXE%.antigo" >nul 2>nul', 'if not exist "%LR_EXE%" goto poe', 'set /a LR_N+=1 >nul', 'if %LR_N% geq 8 goto inicia',
        `${sis}ping.exe" -n 2 127.0.0.1 >nul`, 'goto troca',
        ':poe', 'move /y "%LR_NOVO%" "%LR_EXE%" >nul 2>nul', 'if exist "%LR_EXE%" goto inicia',
        'move /y "%LR_EXE%.antigo" "%LR_EXE%" >nul 2>nul',
        ':inicia', 'set LR_NOVO=', 'start "" "%LR_EXE%"', ''].join('\r\n'));
      // o primeiro cmd só solta o segundo (start /b) e termina; o segundo continua vivo depois que o launcher fecha
      const p = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"start "" /b cmd /d /c .\\reiniciar.cmd"'],
        { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true, cwd: pastaDados(), env });
      p.on('error', () => { reiniciando = false; ev.sender.reload(); });
      p.on('exit', sair);
    } catch (_) { reiniciando = false; ev.sender.reload(); return false; }
    return true;
  }
  app.relaunch(); sair();
  return true;
});

app.whenReady().then(async () => {
  const ses = session.defaultSession;
  // O site usa um service worker de cache; com trocas de imagem ativas ele é limpo para a troca valer.
  configurarTemas(ses);
  if (Object.keys(temas).some(k => k.startsWith('/'))) { try { await ses.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }); } catch (_) {} }
  limparTroca();
  criarJanela();
  verificarAtualizacao();
  setInterval(verificarAtualizacao, 3 * 60 * 60 * 1000);   // de 3 em 3 horas, com o launcher aberto
});
app.on('second-instance', () => { if (!janela) return; if (janela.isMinimized()) janela.restore(); janela.show(); janela.focus(); });
app.on('window-all-closed', () => app.quit());
