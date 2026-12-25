// Legend Remake Plus — processo principal (Electron)
// Abre o site oficial do Legend Remake (com as abas de contas dele) e injeta o painel de automações.
const { app, BrowserWindow, ipcMain, session, protocol, net, shell, Menu, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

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
ipcMain.handle('lr:recarregar', () => { if (janela) janela.webContents.reload(); infoAtualizacao.baixouAgora = null; return true; });
// Fecha e abre o launcher de novo. O .exe portátil extrai tudo numa pasta temporária e a apaga ao fechar; por isso um
// comando à parte espera o processo do .exe antigo terminar (process.ppid) e só então abre o launcher outra vez.
let reiniciando = false;
function sair() { setTimeout(() => app.quit(), 200); setTimeout(() => app.exit(0), 4000); }   // o exit é para o caso de alguma página segurar o fechamento
ipcMain.handle('lr:reiniciar', async () => {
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
      p.on('error', () => { reiniciando = false; if (janela) janela.webContents.reload(); });
      p.on('exit', sair);
    } catch (_) { reiniciando = false; if (janela) janela.webContents.reload(); return false; }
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
app.on('second-instance', () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
app.on('window-all-closed', () => app.quit());
