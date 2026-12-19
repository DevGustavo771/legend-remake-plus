// Legend Remake Plus — processo principal (Electron)
// Abre o site oficial do Legend Remake (com as abas de contas dele) e injeta o painel de automações.
const { app, BrowserWindow, ipcMain, session, protocol, net, shell, Menu, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const SITE = 'https://servidor.legendremake.com/h5/';
const HOST = 'servidor.legendremake.com';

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

let janela;
function criarJanela() {
  const pos = lerJson(arqJanela(), { width: 1400, height: 860 });
  janela = new BrowserWindow({
    ...pos, minWidth: 1024, minHeight: 640,
    title: 'Legend Remake Plus', backgroundColor: '#0b0b0d', show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: false,
      backgroundThrottling: false, spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  janela.once('ready-to-show', () => { if (pos.max) janela.maximize(); janela.show(); });
  janela.on('close', () => {
    try { fs.writeFileSync(arqJanela(), JSON.stringify({ ...janela.getNormalBounds(), max: janela.isMaximized() })); } catch (_) {}
  });
  // links externos (Discord, recarga, site) abrem no navegador do sistema
  janela.webContents.setWindowOpenHandler(({ url }) => { if (!url.includes(HOST)) { shell.openExternal(url); return { action: 'deny' }; } return { action: 'allow' }; });
  janela.webContents.on('page-title-updated', (e, t) => { e.preventDefault(); janela.setTitle('Legend Remake Plus · ' + t.replace(/^Legend Remake\s*·?\s*/, '')); });
  janela.webContents.on('before-input-event', (e, inp) => {
    if (inp.type !== 'keyDown') return;
    if (inp.key === 'F11') { janela.setFullScreen(!janela.isFullScreen()); e.preventDefault(); }
    if (inp.key === 'F12') { janela.webContents.toggleDevTools(); e.preventDefault(); }
    if (inp.key === 'F5' || (inp.control && inp.key.toLowerCase() === 'r')) { janela.webContents.reload(); e.preventDefault(); }
  });
  janela.loadURL(SITE);
}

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
  ses.webRequest.onBeforeRequest({ urls: [`https://${HOST}/h5/*`] }, (det, cb) => {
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
    if (!pastaStatus) pastaStatus = acharPastaStatus();
    if (!pastaStatus) return;
    fs.writeFileSync(path.join(pastaStatus, 'status-ao-vivo.txt'), String(agora || '') + '\nPasta: ' + pastaStatus + '\n');
    if (linhas) fs.appendFileSync(path.join(pastaStatus, 'log-' + new Date().toISOString().slice(0, 10) + '.txt'), String(linhas));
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
let infoAtualizacao = { painel: VERSAO_APP, launcher: VERSAO_APP, launcherNovo: null, baixouAgora: null, erro: null };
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
async function verificarAtualizacao() {
  if (cfgApp.autoAtualizar === false) return;
  try {
    const r = await net.fetch(REPO_RAW + 'atualizacao.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    const m = await r.json();
    if (m.launcher && cmpVer(m.launcher.versao, VERSAO_APP) > 0) infoAtualizacao.launcherNovo = m.launcher;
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
ipcMain.handle('lr:recarregar', () => { if (janela) janela.webContents.reload(); return true; });

app.whenReady().then(async () => {
  const ses = session.defaultSession;
  // O site usa um service worker de cache; com trocas de imagem ativas ele é limpo para a troca valer.
  configurarTemas(ses);
  if (Object.keys(temas).some(k => k.startsWith('/'))) { try { await ses.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }); } catch (_) {} }
  criarJanela();
  verificarAtualizacao();
  setInterval(verificarAtualizacao, 3 * 60 * 60 * 1000);   // de 3 em 3 horas, com o launcher aberto
});
app.on('second-instance', () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
app.on('window-all-closed', () => app.quit());
