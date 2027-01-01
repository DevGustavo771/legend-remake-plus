// Legend Remake Plus — painel de automação
// Roda na página do launcher oficial (servidor.legendremake.com/h5/), onde cada conta é um iframe.
(() => {
  if (window.__painelLR) { window.__painelLR.mostrar(); return; }
  window.__painelLR = { carregando: true };

  // ---------- módulos do jogo (funciona com e sem empacotamento) ----------
  // Resolve módulos do jogo mesmo depois do empacotamento (js/c/*.js com nomes curtos).
  // Uso: await __lrMod(w, 'app/jogo_atual.js') → objeto com os nomes ORIGINAIS (jogoAtual, OPCOES_FPS…).
  (function (raiz) {
    const cache = raiz.__lrModCache = raiz.__lrModCache || {};   // por versão: { chunks: Map, mods: {} }

    // os arquivos têm a versão no endereço, então vale o que já está guardado. Na rede do celular um pedido pode falhar ou ficar pendurado: tenta de novo
    async function texto(url) {
      for (let n = 0; ; n++) {
        const corta = new AbortController(), t = setTimeout(() => corta.abort(), 20000);
        try { const r = await fetch(url, { cache: n ? 'no-cache' : 'force-cache', signal: corta.signal }); if (!r.ok) throw Object.assign(new Error(r.status + ' ' + url), { fixo: r.status >= 400 && r.status < 500 }); return await r.text(); }
        catch (e) { if (n >= 3 || e.fixo) throw e; } finally { clearTimeout(t); }
        await new Promise(ok => setTimeout(ok, 600 * (n + 1)));
      }
    }

    function versaoObj(w) {
      const base = '/h5/' + w.__baseJs + 'js/';
      let v = cache[base];
      if (v) return v;
      v = cache[base] = { base, chunks: new Map(), mods: {}, janelas: new WeakMap(), lidos: 0, completo: false, erro: null };
      v.pronto = (async () => {
        const main = await texto(base + 'main.js');
        v.empacotado = /from\s*["']\.\/c\/[A-Za-z0-9_-]+\.js["']/.test(main);
        if (!v.empacotado) { v.completo = true; return v; }
        const fila = [...main.matchAll(/["']\.\/c\/([A-Za-z0-9_-]+\.js)["']/g)].map(m => m[1]);
        // vários ao mesmo tempo, e um arquivo lento não segura os outros
        await new Promise(fim => {
          let ativos = 0;
          const puxa = () => {
            while (ativos < 32 && fila.length) {
              const n = fila.shift(); if (v.chunks.has(n)) continue; v.chunks.set(n, ''); ativos++;
              texto(base + 'c/' + n).then(t => {
                v.chunks.set(n, t); v.lidos++;
                for (const m of t.matchAll(/["']\.\/([A-Za-z0-9_-]+\.js)["']/g)) if (!v.chunks.has(m[1])) fila.push(m[1]);
              }).catch(() => { v.chunks.delete(n); v.faltou = n; }).finally(() => { ativos--; puxa(); });
            }
            if (!ativos && !fila.length) fim();
          };
          puxa();
        });
        v.completo = true; return v;
      })();
      v.pronto.catch(e => { raiz.__lrModErro = String(e && e.message || e); if (cache[base] === v) delete cache[base]; });   // falhou: a próxima tentativa começa de novo, em vez de travar em "Carregando"
      return v;
    }
    const versao = w => versaoObj(w).pronto;
    raiz.__lrModAndamento = w => { try { const v = versaoObj(w); return { lidos: v.lidos, total: v.chunks.size, completo: v.completo, erro: raiz.__lrModErro || null }; } catch (_) { return null; } };
    // o módulo que diz quem está logado não precisa esperar o pacote inteiro: serve assim que chega o arquivo com todas as marcas dele
    async function acharCedo(v, orig) {
      const marcas = orig.filter(e => /function|class/.test(e.tipo)).map(e => '"' + e.nome + '")'), vistos = new Set(); if (!marcas.length) return null;
      for (;;) {
        const fim = v.completo;
        for (const [n, t] of v.chunks) { if (!t || vistos.has(n)) continue; vistos.add(n); if (marcas.every(m => t.includes(m))) return n; }
        if (fim || !Object.values(cache).includes(v)) return null;
        await new Promise(ok => setTimeout(ok, 80));
      }
    }

    // nomes exportados pelo arquivo original (o servidor ainda serve as cópias soltas)
    // valor de uma declaração até a vírgula/ponto e vírgula do mesmo nível
    function valorEm(t, i) {
      let d = 0, s = i, q = null;
      for (; i < t.length && i - s < 400; i++) {
        const c = t[i];
        if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
        if (c === '"' || c === "'" || c === '`') { q = c; continue; }
        if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) { if (d === 0) break; d--; }
        else if (d === 0 && (c === ',' || c === ';' || c === '\n')) break;
      }
      return t.slice(s, i);
    }
    const PAL = new Set(['true', 'false', 'null', 'undefined', 'new', 'return', 'function', 'typeof', 'void', 'this', 'let', 'const', 'var', 'if', 'else', 'for', 'of', 'in', 'try', 'catch']);
    const normaliza = v => v.replace(/\btrue\b/g, '!0').replace(/\bfalse\b/g, '!1').replace(/'/g, '"').replace(/\s+/g, '')
      .replace(/(^|[^.\w$])([A-Za-z_$][\w$]*)/g, (m, a, id) => PAL.has(id) ? m : a + 'X');
    function exportsOriginais(t) {
      const out = [];
      for (const m of t.matchAll(/export\s+(?:async\s+)?(function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)\s*(=?)/g)) {
        const ini = m[3] ? normaliza(valorEm(t, m.index + m[0].length)) : '';
        out.push({ nome: m[2], tipo: m[1], ini });
      }
      for (const m of t.matchAll(/export\s*\{([^}]*)\}/g))
        for (const p of m[1].split(',')) { const s = p.trim().split(/\s+as\s+/); if (s[0]) out.push({ nome: (s[1] || s[0]).trim(), tipo: '?', ini: '' }); }
      return out;
    }

    function mapaExport(t) {   // export{a,c as b} → local→[aliases]
      const mp = new Map();
      for (const m of t.matchAll(/export\s*\{([^}]*)\}/g))
        for (const p of m[1].split(',')) { const s = p.trim().split(/\s+as\s+/); if (!s[0]) continue; const loc = s[0].trim(), al = (s[1] || s[0]).trim(); if (!mp.has(loc)) mp.set(loc, []); mp.get(loc).push(al); }
      return mp;
    }
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // acha, num chunk, o nome local de um export original
    // esbuild keepNames: "f(local,"nome")" ou "local=f(<valor>,"nome")"; segue "var X=local" se preciso
    function porMarca(t, nome, exp) {
      const alvo = ',"' + nome + '")';
      for (let k = t.indexOf(alvo); k >= 0; k = t.indexOf(alvo, k + 1)) {
        let d = 0, i = k - 1, q = null;
        for (; i >= 0 && k - i < 4000; i--) {
          const c = t[i];
          if (q) { if (c === q && t[i - 1] !== '\\') q = null; continue; }
          if (c === '"' || c === "'" || c === '`') { q = c; continue; }
          if (')]}'.includes(c)) d++; else if ('([{'.includes(c)) { if (d === 0) break; d--; }
        }
        if (i < 0 || t[i] !== '(') continue;
        const fn = /[A-Za-z_$][\w$]*$/.exec(t.slice(Math.max(0, i - 40), i)); if (!fn) continue;
        const antes = t.slice(Math.max(0, i - fn[0].length - 60), i - fn[0].length);
        let loc = null;
        const atrib = /([A-Za-z_$][\w$]*)\s*=\s*$/.exec(antes);
        if (atrib) loc = atrib[1];
        else { const a = /^\s*([A-Za-z_$][\w$]*)\s*,/.exec(t.slice(i + 1, k + 1)); if (a) loc = a[1]; }
        if (!loc) continue;
        if (exp.has(loc)) return loc;
        const al = new RegExp('(?:\\bvar|\\blet|\\bconst|,)\\s*([A-Za-z_$][\\w$]*)\\s*=\\s*' + esc(loc) + '\\s*[,;]').exec(t);
        if (al && exp.has(al[1])) return al[1];
        return loc;
      }
      return null;
    }
    function localDe(t, e, exp, usados) {
      const pm = porMarca(t, e.nome, exp);
      if (pm && exp.has(pm)) return pm;
      if (e.ini) {   // const: mesmo valor (nomes trocados por X), entre os exportados ainda livres, na ordem do arquivo
        for (const m of t.matchAll(/(?:\bvar|\blet|\bconst|,)\s*([A-Za-z_$][\w$]*)\s*=(?!=|>)/g)) {
          const loc = m[1]; if (!exp.has(loc) || usados.has(loc)) continue;
          if (normaliza(valorEm(t, m.index + m[0].length)) === e.ini) return loc;
        }
      }
      if (exp.has(e.nome) && !usados.has(e.nome)) return e.nome;
      return null;
    }

    // importa um módulo do jogo por um script da própria página da conta: no app do Android o navegador recusa o import() vindo do painel
    function importa(w, url) {
      const abs = new URL(url, w.location.origin).href;
      try {
        if (!w.__lrImporta) { const e = w.document.createElement('script'); e.textContent = 'window.__lrImporta=function(u){return import(u)}'; (w.document.head || w.document.documentElement).appendChild(e); e.remove(); }
      } catch (_) {}
      const p = w.__lrImporta ? w.__lrImporta(abs) : w.eval(`import('${abs}')`);
      let t; return Promise.race([p, new Promise((_, nao) => { t = setTimeout(() => nao(new Error('o jogo não respondeu')), 30000); })]).finally(() => clearTimeout(t));
    }

    async function lrMod(w, caminho, seco) {
      const cedo = caminho === 'app/jogo_atual.js', v = cedo ? versaoObj(w) : await versao(w);
      if (!cedo && !v.empacotado) return importa(w, v.base + caminho);
      const ch = caminho;
      if (!v.mods[ch]) v.mods[ch] = (async () => {
        const orig = exportsOriginais(await texto(v.base + caminho));
        if (!orig.length) throw new Error('sem exports: ' + caminho);
        // chunk com mais marcas de nome das funções/classes
        let melhor = cedo ? await acharCedo(v, orig) : null, pts = 0;
        if (!melhor) { await v.pronto; if (!v.empacotado) return { solto: true }; }
        if (!melhor) for (const [n, t] of v.chunks) {
          if (!t) continue; let p = 0;
          for (const e of orig) if (t.includes('"' + e.nome + '")')) p += 2;
          if (p > pts) { pts = p; melhor = n; }
        }
        if (!melhor) throw new Error('módulo não encontrado no pacote: ' + caminho);
        const t = v.chunks.get(melhor); const exp = mapaExport(t);
        const mapa = {}; const falta = []; const usados = new Set();
        // funções/classes primeiro (marcadas pelo nome), depois as constantes
        for (const e of [...orig].sort((a, b) => (a.ini ? 1 : 0) - (b.ini ? 1 : 0))) {
          const loc = localDe(t, e, exp, usados); const al = loc && exp.get(loc);
          if (al) { usados.add(loc); mapa[e.nome] = al[0]; } else falta.push(e.nome);
        }
        return { chunk: melhor, mapa, falta };
      })();
      v.mods[ch].catch(() => { delete v.mods[ch]; });
      const info = await v.mods[ch];
      if (seco) return info;
      if (info.solto) return importa(w, v.base + caminho);
      // o mapeamento vale para a versão inteira; o módulo é de CADA aba (cada uma tem o seu jogo)
      let porJanela = v.janelas.get(w); if (!porJanela) { porJanela = {}; v.janelas.set(w, porJanela); }
      if (!porJanela[caminho]) {
        porJanela[caminho] = (async () => {
          const mod = await importa(w, v.base + 'c/' + info.chunk);
          const obj = {};
          for (const [n, al] of Object.entries(info.mapa)) Object.defineProperty(obj, n, { enumerable: true, get: () => mod[al] });
          Object.defineProperty(obj, '__lr', { value: { chunk: info.chunk, falta: info.falta } });
          return obj;
        })();
        porJanela[caminho].catch(() => { delete porJanela[caminho]; });
      }
      return porJanela[caminho];
    }
    raiz.__lrMod = lrMod;
  })(typeof window !== 'undefined' ? window : globalThis);
  const lrMod = (w, caminho) => window.__lrMod(w, caminho);

  const dorme = ms => new Promise(r => setTimeout(r, ms));
  const APP = window.lrApp || null;           // ponte do app Electron (temas, versão); ausente no navegador
  const PVP = 1;

  // ---------- acesso às contas ----------
  async function pegarJogo(frame) {
    const w = frame.contentWindow;
    if (!w || !w.__baseJs) return null;
    // a aba pode ter sido recarregada: o módulo guardado seria do jogo antigo ("morto")
    if (!frame.__jogoMod || frame.__jogoWin !== w || frame.__jogoDoc !== w.document) {
      frame.__jogoMod = await lrMod(w, 'app/jogo_atual.js'); frame.__jogoWin = w; frame.__jogoDoc = w.document;
    }
    const j = frame.__jogoMod.jogoAtual();
    return j && j.socket && j.jogador && j.jogador.id ? j : null;
  }

  // versão instantânea (para os timers): se a aba recarregou, reconecta em segundo plano
  function jogoSync(f) {
    const w = f.contentWindow;
    if (!w || !w.__baseJs) return null;
    if (!f.__jogoMod || f.__jogoWin !== w || f.__jogoDoc !== w.document) { if (!f.__reconectando) { f.__reconectando = 1; pegarJogo(f).then(() => { f.__lrErro = null; }, e => { f.__lrErro = String(e && e.message || e).slice(0, 160); }).finally(() => { f.__reconectando = 0; }); } return null; }
    try { return f.__jogoMod.jogoAtual(); } catch (_) { return null; }
  }

  async function contas() {
    const lista = [];
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = await pegarJogo(f);
        if (j) lista.push({ id: j.jogador.id, nome: j.jogador.apelido || ('#' + j.jogador.id), jogo: j, frame: f });
      } catch (e) { /* aba ainda carregando */ }
    }
    vistas.clear(); for (const c of lista) vistas.set(c.id, c.nome);
    return lista;
  }
  // contas logadas conhecidas (atualizado em segundo plano; abas recarregadas entram sozinhas)
  const vistas = new Map();
  setInterval(async () => {
    const antes = [...vistas.keys()].join(',');
    try { await contas(); } catch (_) {}
    if ([...vistas.keys()].join(',') !== antes && typeof desenharSecao === 'function') { try { desenharSecao(); } catch (_) {} }
  }, 3000);

  const cena = j => (j.cena && j.cena.raiz && j.cena.raiz.name) || '';
  async function esperaCena(j, nomes, ms) {
    const alvo = [].concat(nomes); const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (alvo.includes(cena(j))) return true; await dorme(300); }
    return false;
  }

  // ---------- estado e placar ----------
  const estado = { modo: null, rodando: new Map(), placar: new Map(), msg: '' };
  // cada conta roda a SUA automação: id → { modo, token }. Iniciar uma automação só mexe nas contas marcadas nela.
  const porConta = new Map();
  const modosRodando = () => [...new Set([...porConta.values()].map(x => x.modo))];
  const rodandoModo = m => [...porConta.values()].some(x => x.modo === m);
  function atualizarModo() { const m = modosRodando(); estado.modo = m.length === 1 ? m[0] : m.length ? 'varias' : null; }
  function placar(c) {
    if (!estado.placar.has(c.id)) estado.placar.set(c.id, { nome: c.nome, v: 0, d: 0, status: '', modo: (porConta.get(c.id) || {}).modo || estado.ultimoModo });
    return estado.placar.get(c.id);
  }
  const status = (c, s) => { const p = placar(c); if (p.status !== s) { p.status = s; registro.push(new Date().toLocaleTimeString('pt-BR') + '  ' + (c.nome || c.id) + ': ' + s); if (registro.length > 500) registro.splice(0, 100); } desenhar(); };
  // grava os status num arquivo (Documentos\LegendRemakePlus) enquanto uma automação roda — dá para acompanhar de fora
  const registro = [];
  setInterval(() => {
    if (!window.lrApp || !window.lrApp.registrarStatus || (!estado.modo && !registro.length)) return;
    try {
      const h = new Date().toLocaleString('pt-BR');
      let agora = `Legend Remake Plus · ${h}\nAutomações: ${modosRodando().join(', ') || 'nenhuma'}\n\n`;
      for (const [id, p] of estado.placar) agora += `${p.nome || id} [${p.modo || '-'}]: ${p.status || '-'}\n`;
      if (rodandoModo('natal') && window.__lrNatal) {
        const N = window.__lrNatal;
        agora += `\nRodada ${N.rodada} · presentes vistos pela equipe: ${N.presentes.size} (${[...N.presentes.values()].map(x => x.cor + (x.pego ? '✔' : '') + '@' + x.x + ',' + x.y + (x.viu ? ' por ' + x.viu : '')).join(' | ')})\nÁreas percorridas: ${N.vistos.size} · varreduras completas: ${N.varreduras | 0} · juntar equipe: ${N.juntar ? 'sim' : 'não'}\n`;
      }
      window.lrApp.registrarStatus(agora, registro.length ? registro.splice(0).join('\n') + '\n' : '');
    } catch (_) {}
  }, 2000);

  // ---------- Arena / Coliseu (salas PvP) ----------
  // Sequência validada: 5026 lista → 5023 cria sala → 5039 inicia (fila) → 157 luta → 4103 resultado.
  // Coliseu é solo: duas contas do launcher procurando ao mesmo tempo podem cair uma contra a outra (e o servidor não
  // conta o ganho). Então só UMA procura por vez; a próxima começa quando a anterior já achou o adversário.
  const filaPvp = { buscando: null, nome: '', desde: 0 };
  const ehColiseu = () => { const h = new Date().getHours(); return (h >= 9 && h < 11) || (h >= 21 && h < 23); };
  async function vezDeProcurar(c, ativo) {
    if (cc(c, 'pvpUmaPorVez') === false || !ehColiseu()) return true;
    while (ativo()) {
      // trava esquecida (conta que parou, caiu ou demorou demais): libera
      if (filaPvp.buscando && filaPvp.buscando !== c.id && Date.now() - filaPvp.desde > 150000) filaPvp.buscando = null;
      if (!filaPvp.buscando || filaPvp.buscando === c.id) { filaPvp.buscando = c.id; filaPvp.nome = c.nome; filaPvp.desde = Date.now(); return true; }
      status(c, `Coliseu: esperando ${filaPvp.nome} achar adversário`);
      await dorme(500);
    }
    return false;
  }
  const soltarVez = c => { if (filaPvp.buscando === c.id) filaPvp.buscando = null; };
  async function loopPvp(c, ativo) {
    let j = c.jogo; let semLuta = 0;
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null);
        if (!novo) { status(c, 'Aguardando o jogo carregar'); await dorme(3000); continue; }
        if (novo !== j) { j = c.jogo = novo; }
        const cn = cena(j);
        if (cn === 'batalha') { status(c, 'Em combate'); await esperaCena(j, ['sala', 'castelo', 'ceu'], 240000); continue; }
        if (cn !== 'sala') {
          status(c, 'Criando sala');
          j.salas.pedirLista(PVP); await dorme(800);
          j.salas.criarSala(PVP);
          if (!await esperaCena(j, 'sala', 15000)) { status(c, 'Não entrou na sala — tentando de novo'); await dorme(5000); continue; }
          await dorme(1500);
        }
        if (!await vezDeProcurar(c, ativo)) break;
        status(c, 'Procurando adversário');
        try {
          j.salas.iniciar(0);
          await j.socket.esperar(157, 120000);          // luta encontrada
        } finally { await dorme(800); soltarVez(c); }   // já em combate: a próxima conta pode procurar
        status(c, 'Em combate');
        const pk = await j.socket.esperar(4103, 240000); // relatório
        // battleResult: 2 = derrota (confirmado). Qualquer outro valor conta como vitória até confirmarmos o código.
        const r = pk.msg.int(1);
        if (r === 2) placar(c).d++; else { placar(c).v++; console.info('[painelLR] resultado', r); }
        semLuta = 0;
        status(c, 'Rodada concluída');
        await esperaCena(j, 'sala', 20000);
        await dorme(2000);
      } catch (e) {
        semLuta++;
        status(c, 'Sem luta (' + semLuta + ')');
        if (semLuta >= 3) { status(c, 'Parado: sem entradas ou fora do horário'); return; }
        try { j.salas.cancelarBusca && j.salas.cancelarBusca(); } catch (_) {}
        await dorme(5000);
      }
    }
    soltarVez(c);
    status(c, 'Parado');
  }

  // ---------- Chefão Global ----------
  // Validado ao vivo (Dragão Infernal, 17h): quando o estado vira 0 (aberto) entra pela mesma função da janela
  // do jogo (entrarPelaJanela → 8258). O jogo leva ao mapa do chefão ("campanha") e começa a luta sozinho;
  // ao morrer (resultado 2) volta ao mapa e reentra na luta por conta própria. O painel só liga o Auto,
  // conta as lutas e volta ao castelo quando o chefão fecha.
  // segundos até a abertura mais próxima (negativo = já passou), pelos horários da tabela do jogo: "11:00" ou "17:00-18:00 / 21:00"
  function faltaChefao(j) {
    const t = (j.chefeMundial && j.chefeMundial._tpls) || [], agora = horaJogo(j), seg = agora.getHours() * 3600 + agora.getMinutes() * 60 + agora.getSeconds();
    const hs = t.flatMap(x => String(x.OpenTime || '').split('/').map(p => (/(\d+):(\d+)/.exec(p) || []).slice(1).map(Number)).filter(p => p.length === 2)); if (!hs.length) hs.push([11, 0], [17, 0], [21, 0]);
    return hs.map(([h, m]) => h * 3600 + m * 60 - seg).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
  }
  const chefaoPerto = (j, antes = 60) => { const f = faltaChefao(j); return f <= antes && f > -90; };
  async function loopChefao(c, ativo) {
    let j = c.jogo; const cm = () => j.chefeMundial; let lutas = 0, entrouEm = 0, pediu = 0;
    const off = j.socket.ao(4103, () => { if (cena(j) === 'batalha' || cena(j) === 'campanha') { lutas++; placar(c).v = lutas; } });
    try {
      while (ativo()) {
        try {
          const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
          if (Date.now() - pediu > 900) { pediu = Date.now(); try { cm().pedirEstados && cm().pedirEstados(); } catch (_) {} }
          const tpls = await cm().templates();
          const aberto = tpls.find(t => cm().estado(t) === 0);
          const cn = cena(j);
          if (cn === 'batalha') { status(c, `Lutando com o chefão (${lutas} luta${lutas === 1 ? '' : 's'} até agora)`); await dorme(3000); continue; }
          if (cn === 'campanha') {
            if (!aberto && entrouEm) { status(c, 'Chefão encerrado — voltando ao castelo'); await irCastelo(j); break; }
            status(c, 'No mapa do chefão — aguardando a próxima luta'); await dorme(3000); continue;
          }
          if (!aberto) {
            const prox = tpls.filter(t => cm().estado(t) === 1).map(t => (t.CampaignName || 'Chefão') + ' (' + (t.OpenTime || '') + ')').join(' · ');
            status(c, entrouEm ? `Chefão encerrado · ${lutas} lutas` : 'Esperando abrir' + (prox ? ': ' + prox : ''));
            if (entrouEm) break;
            // na hora de abrir pergunta de segundo em segundo e entra assim que o servidor avisar; o ranking é por dano
            const f = faltaChefao(j); if (f > 0 && f <= 90) status(c, `Chefão abre em ${f}s, pronto para entrar`);
            await espereSe(() => !ativo() || tpls.some(t => cm().estado(t) === 0), chefaoPerto(j, 5) ? 1000 : Math.min(5000, f > 5 ? (f - 4) * 1000 : 5000), 100); continue;
          }
          if (Date.now() - entrouEm < 8000) { await dorme(300); continue; }
          status(c, 'Entrando no ' + (aberto.CampaignName || 'chefão'));
          entrouEm = Date.now();
          await cm().entrarPelaJanela(aberto);
          await esperaCena(j, ['campanha', 'batalha'], 12000);
        } catch (e) { status(c, 'Chefão: ' + e.message); await dorme(5000); }
      }
    } finally { try { off(); } catch (_) {} }
    if (!ativo()) status(c, 'Parado');
  }


  // ---------- Equipe de Natal (Caça aos Presentes) ----------
  // As 4 contas estão no launcher: o bot junta o que as 4 abas veem.
  //  · cor: cada conta não vê a sua; as outras veem → a cor vem delas
  //  · presentes: todo presente que QUALQUER conta enxergar entra numa memória comum da rodada
  //  · busca: sem presente conhecido da sua cor, cada conta vasculha a sua faixa do mapa (só chão andável)
  const NATAL = window.__lrNatal = window.__lrNatal || { rodada: -1, presentes: new Map(), vistos: new Set(), semCor: 0, juntar: false };
  const BLOCO = 8;   // células por bloco de busca (8 × 20 px)
  const hojeNatal = () => { const d = new Date(Date.now() - 5 * 3600e3); return d.toISOString().slice(0, 10); };   // o dia do jogo vira às 5h
  const idasHoje = id => +(localStorage.getItem('lrNatalIdas_' + id + '_' + hojeNatal()) || 0);
  const somarIda = id => localStorage.setItem('lrNatalIdas_' + id + '_' + hojeNatal(), String(idasHoje(id) + 1));
  // registra no log tudo que o servidor do evento responde (para entender o ranking)
  function natalResumo(d) {
    const o = {}; for (const k of Object.keys(d || {})) if (!['loja', 'cores', 'horario', 'agora'].includes(k)) o[k] = d[k];
    if (o.ida && o.ida.presentes) o.ida = Object.assign({}, o.ida, { presentes: o.ida.presentes.map(x => (x.cor + (x.pego ? '✔' : '') + '@' + x.x + ',' + x.y)) });
    if (o.ranking && o.ranking.lista) o.ranking = Object.assign({}, o.ranking, { lista: o.ranking.lista.slice(0, 5).map(x => ({ pos: x.pos, ms: x.ms, membros: (x.membros || []).map(y => y.nome).join('+') })) });
    let t = ''; try { t = JSON.stringify(o); } catch (_) { t = '(não deu para ler)'; }
    return t.length > 2500 ? t.slice(0, 2500) + '…' : t;
  }
  function natalEscutar(c, m) {
    if (!m || !m.ouvir || m.__lrEscuta) return; m.__lrEscuta = true;
    let ultEstado = 0;
    m.ouvir((ev, d) => {
      try {
        if (ev === 'estado' || ev === 'tempo') { if (Date.now() - ultEstado < 15000) return; ultEstado = Date.now(); }
        registro.push(new Date().toLocaleTimeString('pt-BR') + '  ' + c.nome + ' ⇐ servidor [' + ev + ']' + (d && d.aviso ? ' aviso: "' + d.aviso + '"' : '') + ' ' + natalResumo(d));
        if (ev === 'fim') {
          somarIda(c.id);
          // pede o ranking logo depois de cada ida, para ver se ela entrou
          setTimeout(() => { try { m.enviar({ acao: 'ranking' }); } catch (_) {} }, 3000);
        }
      } catch (_) {}
    });
  }
  function natalRodada(r) {
    if (NATAL.rodada === r) return;
    if (NATAL.rodada >= 0 && NATAL.semCor > 8) NATAL.juntar = true;   // cor demorou: o jogo pede proximidade → juntar no início
    NATAL.rodada = r; NATAL.presentes = new Map(); NATAL.vistos = new Set(); NATAL.semCor = 0;
  }
  function natalJuntarPresentes(todas, rodada) {
    for (const k of todas) {
      try {
        const ida = k.jogo.equipeNatal && k.jogo.equipeNatal.ida; if (!ida || ida.rodada !== rodada) continue;
        for (const p of ida.presentes || []) {
          const v = NATAL.presentes.get(p.id);
          if (!v) NATAL.presentes.set(p.id, { id: p.id, x: p.x, y: p.y, cor: p.cor, pego: !!p.pego, viu: k.nome });
          else if (p.pego) v.pego = true;
        }
      } catch (_) {}
    }
  }
  function natalMarcarVisto(cel) { const bx = Math.floor(cel[0] / BLOCO), by = Math.floor(cel[1] / BLOCO); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) NATAL.vistos.add((bx + dx) + '_' + (by + dy)); }
  // próximo bloco de chão ainda não visto, de preferência dentro da faixa desta conta
  function natalProximoBloco(grade, cel, faixa, nFaixas) {
    const bw = Math.ceil(grade.w / BLOCO), bh = Math.ceil(grade.h / BLOCO);
    const x0 = Math.floor(bw * faixa / nFaixas), x1 = Math.floor(bw * (faixa + 1) / nFaixas);
    let melhor = null, dMelhor = 1e9, fora = null, dFora = 1e9;
    for (let bx = 0; bx < bw; bx++) for (let by = 0; by < bh; by++) {
      if (NATAL.vistos.has(bx + '_' + by)) continue;
      const c = grade.vizinhaAndavel(bx * BLOCO + (BLOCO >> 1), by * BLOCO + (BLOCO >> 1), BLOCO >> 1); if (!c) continue;
      const d = Math.hypot(c[0] - cel[0], c[1] - cel[1]);
      if (bx >= x0 && bx < x1) { if (d < dMelhor) { dMelhor = d; melhor = c; } }
      else if (d < dFora) { dFora = d; fora = c; }
    }
    if (!melhor && !fora && NATAL.vistos.size) { NATAL.vistos.clear(); NATAL.varreduras = (NATAL.varreduras | 0) + 1; return natalProximoBloco(grade, cel, faixa, nFaixas); }   // mapa todo visto sem achar: recomeça
    return melhor || fora;
  }
  function natalCentroFaixa(grade, faixa, nFaixas) {
    const cx = Math.floor(grade.w * (faixa + 0.5) / nFaixas), cy = grade.h >> 1;
    for (let r = 0; r < Math.max(grade.w, grade.h); r += 4) { const c = grade.vizinhaAndavel(cx, cy + ((r / 4) % 2 ? r : -r), 6); if (c) return c; }
    return null;
  }
  async function loopNatal(c, ativo) {
    let j = c.jogo; let ultVer = 0, ultIni = 0, ultCeu = 0, ultClique = 0, ultAndar = 0, alvoAnt = 0, destino = null, outras = [], ultContas = 0, premio = false;
    const corNome = (m, id) => { try { return m.cor(id).nome || id; } catch (_) { return id; } };
    const irCel = (cn, cel) => { try { return cn.irPara(cel[0] * 20 + 10, cel[1] * 20 + 10, !1, !1, !0); } catch (_) { return false; } };
    while (ativo()) {
      try {
        const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
        const m = j.equipeNatal;
        if (!m) { status(c, 'Natal: o evento ainda não carregou nesta conta (abra a janela do evento uma vez)'); await dorme(4000); continue; }
        natalEscutar(c, m);
        const agora = Date.now(); const eu = j.jogador.id | 0;
        if (agora - ultVer > 20000) { ultVer = agora; try { m.enviar({ acao: 'ver' }); } catch (_) {} }
        if (agora - ultContas > 5000) { ultContas = agora; try { outras = (await contas()).filter(k => k.id !== eu); } catch (_) {} }
        const est = m.estado || {}; const ida = m.ida;
        if (!m.ativa) {
          const meta = Math.max(1, +cc(c, 'natalIdas') || 2), feitas = idasHoje(eu);
          placar(c).v = feitas;
          if (feitas >= meta) { status(c, `Natal: ${feitas} ida${feitas > 1 ? 's' : ''} feita${feitas > 1 ? 's' : ''} hoje ✔ (meta: ${meta})`); await dorme(5000); continue; }
          const eq = est.equipe, hr = est.horario || {};
          if (!eq) { status(c, 'Natal: monte a equipe no jogo (aba Equipe do evento)'); await dorme(4000); continue; }
          if (eq.lider !== eu) { status(c, 'Natal: na equipe — esperando o líder iniciar'); await dorme(3000); continue; }
          const precisa = est.jogadores || 4;
          if ((eq.membros || []).length < precisa) { status(c, `Natal: equipe com ${(eq.membros || []).length}/${precisa} — convide as outras contas`); await dorme(4000); continue; }
          const off = (eq.membros || []).find(x => !x.online); if (off) { status(c, `Natal: ${off.nome} está offline`); await dorme(4000); continue; }
          if (!hr.aberto) { status(c, hr.proximo ? 'Natal: esperando o horário abrir' : 'Natal: os horários de hoje acabaram'); await dorme(5000); continue; }
          // só a líder inicia, e só enquanto TODAS as contas da equipe que estão no launcher estiverem abaixo da meta
          const atrasadas = [c, ...outras].filter(k => (eq.membros || []).some(x => x.id === k.id) && idasHoje(k.id) < meta);
          if (!atrasadas.length) { status(c, `Natal: meta de ${meta} idas cumprida ✔`); await dorme(5000); continue; }
          if (agora - ultIni > 30000) { ultIni = agora; status(c, `Natal: iniciando a ida ${feitas + 1} de ${meta} (líder)`); m.enviar({ acao: 'iniciar' }); }
          await dorme(3000); continue;
        }
        const cn = j.cena;
        if (cena(j) !== 'ceu') {
          if (cena(j) !== 'batalha' && agora - ultCeu > 20000) { ultCeu = agora; status(c, 'Natal: indo ao Reino do Céu'); try { m._irAoCeu ? m._irAoCeu() : j.abrirJanela('irCeu'); } catch (_) {} }
          await dorme(2000); continue;
        }
        const p0 = cn.proprio, grade = cn.grade, nat = cn.natal;
        if (!p0 || !grade || !nat || !ida) { await dorme(800); continue; }
        // ordem fixa das contas da equipe (pela id) → faixa do mapa de cada uma
        const equipe = (ida.membros || []).map(x => x.id).sort((a, b) => a - b);
        const faixa = Math.max(0, equipe.indexOf(eu)), nF = Math.max(1, equipe.length);
        if (ida.fase !== 'rodada') {
          destino = null; alvoAnt = 0;
          // entre rodadas: cada conta já se posiciona na sua faixa (ou junto do líder, se o jogo exigir proximidade para ver as cores)
          let pos = null;
          if (NATAL.juntar) { const lid = outras.find(k => k.id === equipe[0]); const pp = lid && lid.jogo.cena && lid.jogo.cena.proprio; if (pp && pp.celula) pos = pp.celula; }
          else pos = natalCentroFaixa(grade, faixa, nF);
          if (pos && Math.hypot(pos[0] - p0.celula[0], pos[1] - p0.celula[1]) > 6 && agora - ultAndar > 5000) { ultAndar = agora; irCel(cn, pos); }
          status(c, `Natal: ${ida.fase === 'intervalo' ? 'intervalo — rodada ' + ((ida.rodada | 0) + 1) + ' em ' + m.restante() + 's' : 'aguardando a rodada'}${NATAL.juntar ? ' · juntando a equipe' : ' · indo para a faixa ' + (faixa + 1)}`);
          await dorme(1000); continue;
        }
        natalRodada(ida.rodada);
        const meu = (ida.membros || []).find(x => x.id === eu);
        if (meu && meu.pegou) { status(c, `Natal: rodada ${ida.rodada} — presente coletado ✔ (ajudando a achar os outros)`); }
        // memória comum: presentes vistos por qualquer conta + áreas já percorridas
        natalJuntarPresentes([c, ...outras], ida.rodada);
        natalMarcarVisto(p0.celula);
        // a minha cor, vista pelas outras contas
        let cor = null;
        for (const k of outras) {
          try { const mk = k.jogo.equipeNatal; const x = mk && mk.ida && (mk.ida.membros || []).find(y => y.id === eu); if (x && x.cor != null && mk.ida.rodada === ida.rodada) { cor = x.cor; break; } } catch (_) {}
        }
        // sem outra conta do launcher para ver: por eliminação (o jogo diz "1 de cada cor" — a minha é a que sobra das 3 que eu vejo)
        if (cor == null) {
          const deles = (ida.membros || []).filter(x => x.id !== eu).map(x => x.cor);
          if (deles.length === (ida.membros || []).length - 1 && deles.length && deles.every(x => x != null)) {
            const todas = new Set([...Object.keys(est.cores || {}), ...(ida.presentes || []).map(x => String(x.cor))]);
            for (const d of deles) todas.delete(String(d));
            if (todas.size === 1) { const k = [...todas][0]; const pr = (ida.presentes || []).find(x => String(x.cor) === k); cor = pr ? pr.cor : (/^\d+$/.test(k) ? +k : k); }
          }
        }
        if (cor == null && !(meu && meu.pegou)) {
          NATAL.semCor++;
          // perto da equipe para os outros enxergarem a minha cor
          const lid = outras.find(k => k.id !== eu && k.jogo.cena && k.jogo.cena.proprio);
          const pp = lid && lid.jogo.cena.proprio.celula;
          if (pp && Math.hypot(pp[0] - p0.celula[0], pp[1] - p0.celula[1]) > 5 && agora - ultAndar > 4000) { ultAndar = agora; irCel(cn, pp); }
          status(c, `Natal: rodada ${ida.rodada} — esperando ver a cor dos companheiros`); await dorme(700); continue;
        }
        if (nat.coleta) { status(c, `Natal: rodada ${ida.rodada} — coletando o presente ${corNome(m, cor)}`); await dorme(500); continue; }
        // presente da minha cor: no que esta conta vê, senão no que as outras viram
        const meus = cor == null || (meu && meu.pegou) ? [] : [...NATAL.presentes.values()].filter(x => !x.pego && x.cor === cor);
        const [cx, cy] = p0.celula;
        meus.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
        const alvo = meus[0];
        if (alvo) {
          const visivel = (ida.presentes || []).some(x => x.id === alvo.id && !x.pego);
          if (visivel) {
            if (nat.alvo !== alvo.id || alvoAnt !== alvo.id || agora - ultClique > 6000) { alvoAnt = alvo.id; ultClique = agora; nat._clicou({ dados: (ida.presentes || []).find(x => x.id === alvo.id) }); }
            status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, indo ao presente`);
          } else {
            if (!destino || destino[0] !== alvo.x || destino[1] !== alvo.y || agora - ultAndar > 6000) { destino = [alvo.x, alvo.y]; ultAndar = agora; irCel(cn, destino); }
            status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, indo ao presente que ${alvo.viu} achou`);
          }
          await dorme(500); continue;
        }
        // ninguém achou ainda: vasculha a sua faixa (chão andável, áreas não percorridas)
        const chegou = destino && Math.hypot(destino[0] - cx, destino[1] - cy) < 3;
        if (!destino || chegou || (p0.parado && agora - ultAndar > 2500) || agora - ultAndar > 9000) {
          destino = natalProximoBloco(grade, p0.celula, faixa, nF); ultAndar = agora;
          if (destino) irCel(cn, destino);
        }
        if (!(meu && meu.pegou)) status(c, `Natal: rodada ${ida.rodada} — cor ${corNome(m, cor)}, procurando na faixa ${faixa + 1} (${NATAL.presentes.size} presentes já vistos pela equipe)`);
        await dorme(600);
      } catch (e) { status(c, 'Natal: ' + e.message); await dorme(3000); }
    }
    if (!ativo()) status(c, 'Parado');
  }

  // ---------- Arredores (exploração / Astrolábio) ----------
  // Usa a busca automática do próprio jogo (botão de auto pesquisa) e vigia travamentos.
  async function loopArredores(c, ativo) {
    const j = c.jogo; const m = () => j.arqueologia || {};
    let ultExpl = -1, ultMudou = Date.now(), ultPos = '', posParada = Date.now(), destravadas = 0, avisouModo = false;
    while (ativo()) {
      try {
        const cn = cena(j);
        if (cn === 'batalha') { status(c, 'Em combate nos Arredores'); await esperaCena(j, 'cidade', 240000); continue; }
        if (cn !== 'cidade') {
          if (cn === 'sala') { j.salas.sair(); await dorme(2000); }
          status(c, 'Indo para os Arredores');
          await j.entrarCidadeExterna();
          const t0 = Date.now();
          while (Date.now() - t0 < 20000 && !(j.cena.carregado && j.cena.arqueologia)) await dorme(500);
          continue;
        }
        const arq = j.cena.arqueologia;
        if (!arq) { status(c, 'Exploração indisponível (nível < 15?)'); return; }
        const total = (m().comprados | 0) + (arq._max | 0);
        const feitos = m().explorados | 0;
        if (total - feitos <= 0) {
          arq.pararAuto(); status(c, `Exploração concluída (${feitos}/${total})`); placar(c).v = feitos;
          if (cc(c, 'arredoresMobs') && mobsFaltam(c) > 0) await cacarMobs(c, ativo);
          else if (cc(c, 'arredoresMobs')) await pegarBausArredores(c, j);
          await j.entrarCastelo(); return;
        }
        // arqueologia (0) ou astrolábio (1): troca pelo botão do próprio jogo antes de procurar
        const querModo = { arqueologia: 0, astrolabio: 1 }[cc(c, 'arredoresModo')];
        if (querModo != null && (m().outerBtnState | 0) !== querModo && !arq._coletando) {
          if (querModo === 1 && !arq._astronomiaAberta) { if (!avisouModo) { avisouModo = true; toast(c.nome + ': astrolábio ainda não liberado nesta conta — usando arqueologia'); } }
          else { arq.pararAuto(); arq._modo(querModo); await dorme(800); }
        }
        placar(c).v = feitos;
        if (!arq._auto && !arq._emColeta) arq._procurar();
        // vigia de travamento
        const p = j.cena.proprio; const pos = p ? Math.round(p.lx / 40) + ',' + Math.round(p.ly / 40) : '';
        if (feitos !== ultExpl) { ultExpl = feitos; ultMudou = Date.now(); }
        if (pos !== ultPos) { ultPos = pos; posParada = Date.now(); }
        if (Date.now() - ultMudou > 45000 && Date.now() - posParada > 10000 && !arq._emColeta && p) {
          destravadas++; status(c, 'Destravando personagem…');
          arq.pararAuto();
          const ang = Math.random() * Math.PI * 2;
          j.cena.iniciarMovimento({ x: p.lx + Math.cos(ang) * 600, y: p.ly + Math.sin(ang) * 600, ponto: true });
          await dorme(4000); ultMudou = Date.now();
          continue;
        }
        status(c, `Explorando ${feitos}/${total} · ${(m().outerBtnState | 0) === 1 ? 'astrolábio' : 'arqueologia'}` + (destravadas ? ` · ${destravadas} destravada(s)` : ''));
        await dorme(3000);
      } catch (e) { status(c, 'Erro: ' + e.message); await dorme(5000); }
    }
    try { j.cena.arqueologia && j.cena.arqueologia.pararAuto(); } catch (_) {}
    status(c, 'Parado');
  }


  // ---------- Monstros dos Arredores (10 por dia: 5 normais, 3 elite, 1 chefão; sem chefão, completa com quaisquer) ----------
  // Tipo pelo MapPhysicsTempInfo.Property1: 1 normal · 2 elite · 3 chefão (4–6 = eventos/Eremitério: ignorados).
  // Ataque = o mesmo do "Atacar?" do jogo (enviarAtaque na posição do monstro), depois de andar até ele.
  const chaveMobs = c => 'lrMobs_' + idDe(c) + '_' + diaJogo();
  function mobsHoje(c) { try { return Object.assign({ n: 0, e: 0, b: 0 }, JSON.parse(localStorage.getItem(chaveMobs(c)) || '{}')); } catch (_) { return { n: 0, e: 0, b: 0 }; } }
  function somarMob(c, k) { const o = mobsHoje(c); o[k] = (o[k] | 0) + 1; try { localStorage.setItem(chaveMobs(c), JSON.stringify(o)); } catch (_) {} }
  function contagemMobs(c, cz) {
    const o = mobsHoje(c), ch = cz && cz.chefes || {};
    const n = Math.max(o.n, ch.count1 | 0), e = Math.max(o.e, ch.count2 | 0), b = Math.max(o.b, ch.count3 | 0);
    return { n, e, b, total: Math.max(n + e + b, o.n + o.e + o.b) };
  }
  function mobsFaltam(c) { const meta = Math.max(0, +cc(c, 'arredoresMobsMeta') || 10); const k = contagemMobs(c, c.jogo && c.jogo.cena && c.jogo.cena.chefes ? c.jogo.cena : null); return meta - k.total; }
  const classeMob = v => { const t = v && v.dado && v.dado.tempInfo; const p = t ? +t.Property1 : 0; return p === 1 ? 'n' : p === 2 ? 'e' : p === 3 ? 'b' : null; };
  async function cacarMobs(c, ativo) {
    const j = c.jogo; const meta = Math.max(0, +cc(c, 'arredoresMobsMeta') || 10);
    const ruins = new Set(); let derrotas = 0, passeios = 0;
    if (cena(j) === 'cidade') await pegarBausArredores(c, j);   // baús que ficaram de antes
    while (ativo()) {
      if (cena(j) === 'batalha') { await esperaCena(j, 'cidade', 300000); await dorme(1500); continue; }
      if (cena(j) !== 'cidade') { await j.entrarCidadeExterna(); const t0 = Date.now(); while (Date.now() - t0 < 20000 && !(j.cena.carregado && j.cena.proprio)) await dorme(500); continue; }
      const cz = j.cena; const eu = cz.proprio; if (!eu || !cz.carregado) { await dorme(800); continue; }
      const k = contagemMobs(c, cz);
      if (k.total >= meta) {
        // os baús dos monstros com prêmio às vezes chegam um pouco depois da última luta
        let abertos = 0; for (let i = 0; i < 4; i++) { abertos += await pegarBausArredores(c, j); await dorme(1500); }
        status(c, `Monstros do dia: ${k.total}/${meta} ✔ (${k.n} normais · ${k.e} elite · ${k.b} chefão)` + (abertos ? ` · ${abertos} baú(s) aberto(s)` : '')); return true;
      }
      // o que ainda falta: chefão (1) → elite (3) → normais (5) → qualquer um até a meta
      const nv = j.jogador.nivel | 0;
      const vivos = [...cz.monstros.entries()].filter(([key, v]) => !v.destroyed && classeMob(v) && !ruins.has(key) && ((v.dado.info.state | 0) === 1) && (+(v.dado.tempInfo && v.dado.tempInfo.Grades) || 0) <= nv + 5);
      const dist = v => Math.hypot(v.dado.x - eu.lx, v.dado.y - eu.ly);
      const de = cl => vivos.filter(([, v]) => classeMob(v) === cl).sort((a, b) => dist(a[1]) - dist(b[1]))[0];
      const falta = { b: k.b < 1, e: k.e < 3, n: k.n < 5 };
      let alvo = (falta.b && de('b')) || (falta.e && de('e')) || (falta.n && de('n'));
      if (!alvo && !falta.e && !falta.n) alvo = [de('n'), de('e')].filter(Boolean).sort((a, b) => dist(a[1]) - dist(b[1]))[0];   // extras
      if (!alvo && (falta.e || falta.n) && passeios >= 8) alvo = [de('n'), de('e')].filter(Boolean).sort((a, b) => dist(a[1]) - dist(b[1]))[0];
      if (!alvo) {
        // chefão conhecido no mapa? vai até lá; senão passeia para carregar outra área
        const boss = falta.b && (cz.chefes.bosslist || [])[0];
        if (++passeios > 16) { status(c, `Monstros: só ${k.total}/${meta} — não achou mais monstros no mapa`); return false; }
        const ang = Math.random() * Math.PI * 2;
        const pt = boss ? { x: boss.x * 20, y: boss.y * 20 + 40, ponto: true } : { x: eu.lx + Math.cos(ang) * 900, y: eu.ly + Math.sin(ang) * 900, ponto: true };
        status(c, `Monstros ${k.total}/${meta}: procurando ${falta.b && boss ? 'o chefão' : 'monstros'}…`);
        cz.iniciarMovimento(pt); await esperarParar(cz, 20000); continue;
      }
      const [key, v] = alvo; const cl = classeMob(v); const nome = v.dado.tempInfo ? v.dado.tempInfo.MapPhysicsTempName : 'monstro';
      status(c, `Monstros ${k.total}/${meta}: indo até ${nome}`);
      cz.iniciarMovimento({ x: v.dado.x, y: v.dado.y + 40, ponto: true });
      await esperarParar(cz, 30000);
      if (cena(j) !== 'cidade') continue;
      if (Math.hypot(v.dado.x - cz.proprio.lx, v.dado.y + 40 - cz.proprio.ly) > 140) { ruins.add(key); continue; }   // não chegou (caminho bloqueado)
      const antes = contagemMobs(c, cz);
      status(c, `Monstros ${k.total}/${meta}: atacando ${nome}`);
      cz.enviarAtaque(v.dado.info.posX, v.dado.info.posY);
      if (!await esperaCena(j, 'batalha', 8000)) { ruins.add(key); continue; }
      await esperaCena(j, 'cidade', 300000); await dorme(2000);
      const cz2 = j.cena; try { cz2._pedirChefes(); } catch (_) {} await dorme(1500);
      const depois = contagemMobs(c, cz2), v2 = cz2.monstros && cz2.monstros.get(key);
      const venceu = (depois.n + depois.e + depois.b) > (antes.n + antes.e + antes.b) || !v2 || v2.destroyed || (v2.dado.info.state | 0) !== 1;
      if (venceu) { somarMob(c, cl); passeios = 0; await dorme(800); await pegarBausArredores(c, j); }
      else { ruins.add(key); if (++derrotas >= 3) { status(c, `Monstros: perdeu ${derrotas} lutas — parando (${contagemMobs(c, cz2).total}/${meta})`); return false; } }
    }
    return false;
  }
  // baús que os monstros com prêmio deixam no mapa: o mesmo clique do jogo (abre de qualquer distância)
  async function pegarBausArredores(c, j) {
    const cz = j.cena; if (!cz || !cz._baus || cena(j) !== 'cidade') return 0;
    const eu = j.jogador.id | 0; let n = 0;
    for (const v of [...cz._baus.values()]) {
      if (!v || v.destroyed || v._aberto || !v.box) continue;
      if (v.box.userId && (v.box.userId | 0) !== eu) continue;          // baú de outro jogador
      try { v._clique(); n++; status(c, `Arredores: abrindo baú ${n}`); } catch (_) {}
      await dorme(700);
    }
    return n;
  }
  async function esperarParar(cz, ms) {
    const t0 = Date.now(); let ult = '', desde = Date.now();
    while (Date.now() - t0 < ms) {
      if (!cz.proprio || cz.raiz.destroyed || cz.jogo.cena !== cz) return;
      const p = Math.round(cz.proprio.lx) + ',' + Math.round(cz.proprio.ly);
      if (p !== ult) { ult = p; desde = Date.now(); } else if (Date.now() - desde > 1500) return;
      await dorme(300);
    }
  }

  // ---------- Campanha (varredura automática) ----------
  // 8528 (1,1,cid,n) inicia · (1,2,…,payType) acelera · (1,3) pede resultado · (1,4) fecha. 20 de energia por rodada.
  const cfg = Object.assign({ campanha: 1101, fps: 60, lutaRapida: false, protetor: false, autoLuta: true, chefeModo: 'auto', chefeTeclas: '', chefeTeclasPet: '', chefeAntesDespertar: '4', chefeRenascer: false, estiloCritico: 'vermelho', danoNormalClassico: false, contribuicaoOuro: 0, particulas: true, dividirPvp: true, reconectar: true, lutaIntel: false, lutaCompara: false, lutaCura: 50, aberturaPvp: true, aberturaTeclas: 'z, 4', planosTipo: 'medio', planosElite: true, planosTeclas: '', planosVoltaRapida: true, natalIdas: 2, pvpUmaPorVez: true, multiMapa: 'auto', multiRepetirMapa: 'auto', multiVezes: 0, arredoresModo: 'jogo', arredoresMobs: true, arredoresMobsMeta: 10, fazendaAjudar: true, campoEspera: 3, campoRepetir: true, mimosDif: 1, ceuCompras: 0, ceuDiamante: false, expedAcelerar: false, ceu_arenaEin: true, ceu_expedicao: true, ceu_caminhoCeu: true, coletarOnline: true, minasAviso: true, cicloVezes: 0, cicloPagarMax: 0, cicloSeFalhar: 'parar', cicloPocao: false, cicloDispensar: false, cicloNasDiarias: false, agInterromper: true, agCampoSemGanho: false, ag_ilha: false, ilhaPiso: 1, ilhaVezes: 0, ilhaEvMedio: true, ilhaEvAvancado: true, ilhaEvLider: true, ag_chefao: false, ag_campo: false, ag_arena: false, ag_coliseu: false },
    JSON.parse(localStorage.getItem('painelLR_cfg') || '{}'));
  const salvarCfg = () => localStorage.setItem('painelLR_cfg', JSON.stringify(cfg));
  // Configurações por conta: cada conta pode sobrescrever estas chaves; o que não tiver valor próprio usa o padrão (cfg).
  const DIARIAS_IDS = ['bar', 'arredores', 'campanha', 'recompensa', 'ciclo', 'labirinto', 'abismo', 'guilda', 'campGuilda', 'lojaGuilda', 'arenaEin', 'expedicao', 'caminhoCeu', 'mimos', 'multi', 'gloria', 'planos', 'fazenda', 'chefao'];
  const POR_CONTA = new Set(['lutaIntel', 'lutaCompara', 'lutaCura', 'campanha', 'protetor', 'autoLuta', 'chefeModo', 'chefeTeclas', 'chefeTeclasPet', 'chefeAntesDespertar', 'chefeRenascer', 'contribuicaoOuro', 'aberturaPvp', 'aberturaTeclas', 'planosTipo', 'planosElite', 'planosTeclas', 'planosVoltaRapida', 'natalIdas', 'multiMapa', 'multiRepetirMapa', 'multiVezes', 'arredoresModo', 'arredoresMobs', 'arredoresMobsMeta', 'fazendaAjudar', 'campoEspera', 'campoRepetir', ...DIARIAS_IDS.map(x => 'diaria_' + x), 'lojaGReserva', 'cicloVezes', 'cicloPagarMax', 'cicloSeFalhar', 'cicloPocao', 'cicloDispensar', 'cicloNasDiarias', ...[1, 2, 3, 4, 6, 9, 12, 15, 16, 17, 18, 19, 20, 160].map(x => 'ciclo_' + x), 'mimosDif', 'ceuCompras', 'ceuDiamante', 'expedAcelerar', 'ceu_arenaEin', 'ceu_expedicao', 'ceu_caminhoCeu', 'agInterromper', 'agCampoSemGanho', 'ag_ilha', 'ilhaPiso', 'ilhaVezes', 'ilhaEvMedio', 'ilhaEvAvancado', 'ilhaEvLider', 'ag_chefao', 'ag_campo', 'ag_arena', 'ag_coliseu', ...[20014, 20053, 20054, 20055, 20056, 20057, 20058, 20059, 20047, 20048, 20049, 20050, 20051, 20052, 20010, 20038, 20039].map(x => 'lojaG_' + x)]);
  cfg.porConta = cfg.porConta || {};
  const idDe = c => c == null ? null : typeof c === 'object' ? (c.id != null ? c.id : c.jogador && c.jogador.id) : c;
  function cc(c, k) {   // valor da configuração k para a conta c (objeto conta, jogo ou id)
    const id = idDe(c); const p = id != null && cfg.porConta[id];
    return p && POR_CONTA.has(k) && Object.prototype.hasOwnProperty.call(p, k) ? p[k] : cfg[k];
  }
  let editConta = null;   // conta sendo editada no painel (null = padrão para todas)
  async function modMopup(j, frame) {
    const w = frame.contentWindow;
    if (!frame.__mopMod) frame.__mopMod = await lrMod(w, 'ui/janelas/mopup.js');
    return frame.__mopMod;
  }
  const temContratoElfo = j => { const e = j.eventos1; return !!(e && e.config && e.config.KING_CONTRACT && e.temReiAtivo && e.temReiAtivo(4)); };
  async function loopCampanha(c, ativo) {
    const j = c.jogo; const mop = await modMopup(j, c.frame); const cid = +cc(c, 'campanha');
    const tpl = j.salas.campanhas.template(cid);
    const nomeCamp = tpl ? tpl.CampaignName : ('#' + cid);
    const envia = (...a) => mop.enviarVarredura(j, ...a);
    const resposta = () => j.socket.esperar(4425, 10000).catch(() => null);
    if (!ativo()) return;
    const energia = j.jogador.fadiga | 0;
    const n = Math.floor(energia / 20);
    if (n <= 0 && !j.mopup.isMopup) { status(c, 'Sem energia para varrer'); return; }
    if (!j.mopup.isMopup) {
      if (cena(j) === 'sala') { j.salas.sair(); await dorme(1500); }
      status(c, `Iniciando ${n}× ${nomeCamp}`);
      const r = resposta(); envia(1, 1, cid, n, 0, 1, false, false);
      const pk = await r; const st = pk ? pk.msg.int(2) : 0;
      if (st !== 1) { status(c, `Não iniciou (código ${st}) — campanha liberada para essa conta?`); return; }
    }
    await dorme(1500);
    const gratis = temContratoElfo(j);
    status(c, gratis ? 'Acelerando (contrato dos elfos)' : 'Acelerando com diamantes vinculados');
    const r2 = resposta(); envia(1, 2, cid, 0, 0, 1, false, false, gratis ? 1 : 0); await r2;
    let t0 = Date.now();
    while (ativo() && !j.mopup.mopupEnd && Date.now() - t0 < 4 * 3600e3) {   // sem aceleração: espera o tempo normal
      status(c, 'Varredura em andamento…'); await dorme(30000);
      envia(1, 3, cid);
    }
    placar(c).v = (j.mopup.resultInfoList || []).length;
    envia(1, 4, cid); await dorme(1200);
    try { j._fecharJanela('mopup'); } catch (_) {}
    status(c, `Concluída: ${placar(c).v} rodadas em ${nomeCamp} · energia ${j.jogador.fadiga | 0}`);
  }

  // ---------- FPS / velocidade ----------
  // No máximo 60. Acima disso só com o código de quem mantém o projeto (aqui fica apenas o hash dele).
  const FPS_HASH = 'dd306d7c40d50da9dfe0bee4e8bb58c79e990b56db35de48a505db60be3ae634';
  let fpsLivre = false, fpsPedir = false, fpsCliques = [];
  const opcoesFps = () => fpsLivre ? [25, 45, 60, 90, 120, 180, 240] : [25, 45, 60];
  const fpsAtual = () => Math.min(+cfg.fps || 60, fpsLivre ? 240 : 60);
  async function liberarFps(codigo) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(codigo || '').trim().toUpperCase()));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('') === FPS_HASH;
  }
  (async () => { try { const c = localStorage.getItem('lr_fps_codigo'); if (c) fpsLivre = await liberarFps(c); } catch (_) {} })();
  async function modFps(frame) {
    const w = frame.contentWindow;
    if (!frame.__fpsMod) frame.__fpsMod = await lrMod(w, 'app/fps.js');
    return frame.__fpsMod;
  }
  async function aplicarVelocidade() {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const m = await modFps(f); if (!m.OPCOES_FPS) continue;
        if (fpsLivre) for (const n of opcoesFps()) if (!m.OPCOES_FPS.includes(n)) m.OPCOES_FPS.push(n);
        if (m.lerFps() !== fpsAtual()) m.aplicarFps(fpsAtual(), false);   // não salva: o jogo só aceita 25/45/60 ao recarregar
        if (cfg.lutaRapida) { const j = jogoSync(f); if (j && cena(j) === 'batalha') m.travarVelocidadeLuta(false); }
      } catch (_) {}
    }
    try { localStorage.setItem('lr_fps', '60'); } catch (_) {}
  }
  setInterval(aplicarVelocidade, 1500);

  // Lutas: abertura de Arena/Coliseu (ex.: runa Z → habilidade 4) e depois liga o "Auto".
  // Sem o Auto o personagem só usa ataque básico. Vale para todas as contas e todas as lutas.
  const TECLA_SLOT = { q: 6, e: 7, r: 8, f: 9, z: 10, x: 11 };
  function itemDaTecla(hud, k) {
    if (!hud) return null;
    if (/^[1-5]$/.test(k)) { const vis = hud.petCont && hud.petCont.visible ? hud.petItens : (hud.heroiItens || []).slice(0, 5); return vis[+k - 1] || null; }
    return TECLA_SLOT[k] ? hud.itemPorNum(TECLA_SLOT[k]) : null;
  }
  // runa não usa 'habilitado'; a vez do jogador é vista pelas habilidades normais da barra
  // sequências, volta rápida e ressurreição só agem com a automação daquele conteúdo ligada NAQUELA conta; jogando à mão o painel não interfere
  const MODOS_DE = { pvp: ['pvp'], chefe: ['chefao', 'diarias'], planos: ['planos', 'diarias'], luta: ['pvp', 'campo'] };
  const automatizando = (id, tipo) => { const r = porConta.get(id); return !!r && MODOS_DE[tipo].includes(r.modo); };
  const modoPet = hud => !!(hud && hud.petCont && hud.petCont.visible);
  const minhaVez = hud => !!(hud && ((modoPet(hud) ? hud.petItens : hud.heroiItens) || []).some(x => x && x.habilitado));
  const pronto = (it, hud) => it && it.visible !== false && it._data && !it.emCd && !it.trancado && (it.runa ? minhaVez(hud) : it.habilitado);
  // a luta veio do mapa do chefão mundial (mapas 5000–5100)?
  function lutaDeChefe(j) { try { const a = j.cenaCeu; const m = a && a.raiz && a.raiz.name === 'campanha' ? +a.mapaId || 0 : 0; return m >= 5000 && m <= 5100; } catch (_) { return false; } }
  const teclasDe = txt => String(txt || '').toLowerCase().split(/[\s,>]+/).filter(Boolean);
  function rotacaoChefe(j, c) {
    if (c.auto) c.definirAuto(false);
    const pet = modoPet(c.hud);
    const seq = teclasDe(cc(j.jogador.id, pet ? 'chefeTeclasPet' : 'chefeTeclas')); if (!seq.length) return;
    const r = c.__lrRot || (c.__lrRot = { i: 0, ult: 0, pet });
    if (r.pet !== pet) { r.pet = pet; r.i = 0; }              // virou pet (ou voltou): começa a outra sequência do início
    if (!c.liberada || Date.now() - r.ult < 1200 || !minhaVez(c.hud)) return;
    // Despertar cheio (3000) e ainda no personagem: primeiro as teclas de "antes do despertar" (ex.: 4), depois desperta → vira pet
    const heroi = c.modelo && c.modelo.selfHero;
    if (!pet && heroi && (+heroi.awaken || 0) >= 3000 && !heroi.transformado && typeof c.clicarDespertar === 'function') {
      const antes = teclasDe(cc(j.jogador.id, 'chefeAntesDespertar'));
      r.antes = r.antes || 0;
      while (r.antes < antes.length) {
        const it = itemDaTecla(c.hud, antes[r.antes++]);
        if (pronto(it, c.hud)) { it._clique(null); r.ult = Date.now(); console.info('[painelLR] chefão: antes do despertar', antes[r.antes - 1]); return; }
      }
      if (c.clicarDespertar()) { r.ult = Date.now(); r.antes = 0; console.info('[painelLR] chefão: despertou', j.jogador.apelido); }
      return;
    }
    if (pet) r.antes = 0;
    for (let n = 0; n < seq.length; n++) {                     // próxima tecla pronta da sequência (pula as em recarga)
      const idx = (r.i + n) % seq.length; const it = itemDaTecla(c.hud, seq[idx]);
      if (pronto(it, c.hud)) { it._clique(null); r.ult = Date.now(); r.i = (idx + 1) % seq.length; return; }
    }
  }
  // Lutas dos Planos com skills escolhidas: usa as teclas da sequência (na ordem, pulando as em recarga).
  // Enquanto todas estão em recarga o Auto do jogo cuida do turno; assim que uma volta, o Auto desliga e ela é usada.
  const lutaDePlanos = j => { try { const a = j.cenaCeu; return !!(a && a.raiz && a.raiz.name === 'planos'); } catch (_) { return false; } };
  const carregada = it => it && it.visible !== false && it._data && !it.emCd && !it.trancado;
  function rotacaoPlanos(j, c, seq) {
    const r = c.__lrPlanos || (c.__lrPlanos = { i: 0, ult: 0 });
    const itens = seq.map(k => itemDaTecla(c.hud, k));
    const algumaPronta = itens.some(carregada);
    if (!algumaPronta) { if (!c.auto && typeof c.definirAuto === 'function' && (!c.permiteAuto || c.permiteAuto())) c.definirAuto(true); return; }
    if (c.auto) c.definirAuto(false);
    if (!c.liberada || Date.now() - r.ult < 900 || !minhaVez(c.hud)) return;
    for (let n = 0; n < seq.length; n++) {
      const idx = (r.i + n) % seq.length; const it = itens[idx];
      if (pronto(it, c.hud)) { it._clique(null); r.ult = Date.now(); r.i = (idx + 1) % seq.length; return; }
    }
  }
  // =====================================================================
  // Luta inteligente (Arena, Coliseu e Campo): a cada vez de agir, dá uma nota para cada habilidade, runa e selo pronto, conforme o momento, e usa a maior.
  // Só usa o que aparece na tela da luta: vida de todos, a própria fúria e despertar, recargas e os efeitos bons e ruins de cada um.
  // A nota está em "pontos de ataque": 100 = um ataque básico. As chaves são o SonType da habilidade na tabela do jogo.
  // =====================================================================
  const L_EXTRA = { 103: 40, 112: 110, 116: 60, 118: 110, 212: 80, 213: 150, 214: 90, 215: 60, 303: 140, 309: 60, 311: 60, 318: 50, 704: 90, 705: 40, 707: 200, 7053: 60, 7054: 150, 723: 120, 7252: 50, 7253: 60 };   // dano por turno, atordoar, enfraquecer
  const L_ALVOS = { 2: () => 2, 3: n => n, 8: n => Math.ceil(n / 2), 10: n => Math.ceil(n / 2), 14: n => Math.ceil(n / 2), 16: n => Math.min(n, 3), 19: n => Math.min(n, 1.5), 20: n => Math.min(n, 2.5) };
  const entre = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lCD = it => it.emCd ? Math.max(0, (it._cdDur || 0) - (performance.now() - (it._cdIni || 0))) : 0;
  // x = foto do momento: { hp, queda (parte da vida perdida por segundo), sp, pet, despertar, cura (limite escolhido), inim: [{hp, bons, ids}], ali: [{hp, maus, eu}], ids, poupar, superPronto }
  function notaLuta(d, x) {
    const son = +d.SonType, n = Math.max(1, x.inim.length), falta = 1 - x.hp, custo = +d.Cost || 0, lam = x.sp >= 85 ? 0.3 : x.poupar ? 3 : 1;
    const perigo = Math.max(entre((0.7 - x.hp) / 0.5), entre((0.45 - (x.hp - x.queda * 8)) / 0.45));
    const pior = x.ali.reduce((a, b) => b.hp < a.hp ? b : a, { hp: 1 }), equipe = x.ali.reduce((t, a) => t + entre((0.7 - a.hp) / 0.5), 0) / Math.max(1, x.ali.length);
    const vidaInim = x.inim.reduce((t, a) => t + a.hp, 0) / n, acabando = n === 1 && vidaInim < 0.2 && perigo < 0.6, prep = v => acabando ? v * 0.2 : v;   // inimigo quase morto: não perde a vez se preparando
    const ids = String(d.BufferIds || '').split(',').map(Number).filter(Boolean), jaTenho = ids.some(i => x.ids.has(i)), todosTem = ids.length > 0 && x.inim.every(a => ids.some(i => a.ids.has(i)));
    const furia = x.pet ? (custo < 0 ? 0.25 * custo : 0) : lam * custo, novo = v => jaTenho ? 0 : v;   // novo: não repete um efeito que ainda está ativo em mim
    const bons = x.inim.reduce((t, a) => t + Math.min(3, a.bons), 0), maus = x.ali.reduce((t, a) => t + Math.min(3, a.maus), 0), meusMaus = (x.ali.find(a => a.eu) || { maus: 0 }).maus;
    switch (son) {
      case 9009: return [(x.hp <= x.cura || x.hp - x.queda * 6 <= 0.2) && (falta >= (x.curaRuna || 50) / 100 * 0.7 || x.hp < 0.3) ? 650 + 500 * perigo : 0, 'cura'];
      case 1001: case 2001: case 3001: return [x.queda > 0 && x.hp < 0.85 ? novo(130 + 480 * perigo) : 0, 'selo'];
      case 9003: return [perigo > 0.1 ? novo(150 + 600 * perigo) : 0, 'proteção'];
      case 9001: return [prep(x.pet ? 140 : x.sp <= 35 ? 420 : x.sp <= 60 ? 200 : 0), 'fúria'];
      case 9002: return [prep(novo(x.superPronto || x.pet ? 480 : 150)), 'mais dano'];
      case 9004: return [prep(bons >= 2 ? 130 * bons : 0), 'tirar efeitos bons'];
      case 206: return [prep(bons >= 2 ? 110 * bons + furia : 0), 'tirar efeitos bons'];
      case 9005: case 306: case 713: return [maus >= 2 || (meusMaus && perigo > 0.5) ? 110 * maus + furia : 0, 'limpar efeitos ruins'];
      case 9006: case 9007: return [prep(todosTem ? 0 : 380), 'controle'];
      case 9010: return [prep(todosTem ? 0 : 260), 'controle'];
      case 9008: return [prep(todosTem || vidaInim < 0.3 ? 0 : 340), 'sangramento'];
      case 9991: return [x.hp < 0.8 ? 80 + 300 * perigo : 0, 'cura'];
      case 219: return [prep(x.sp <= 35 ? 380 : x.sp <= 55 ? 180 : 0), 'fúria'];
      case 106: return [prep(novo(x.queda > 0 ? 170 + furia : 0)), 'refletir'];
      case 113: return [novo(perigo > 0.05 ? 110 + 480 * perigo + furia : 0), 'escudo'];
      case 319: return [novo(perigo > 0.05 ? 130 + 560 * perigo + furia : 0), 'escudo'];
      case 119: return [novo(perigo > 0.3 ? 100 + 620 * perigo + furia : 0), 'cura'];
      case 114: case 117: return [prep(novo((x.queda > 0 ? 90 : 0) + 420 * Math.max(equipe, perigo * 0.8) + 40 * (x.ali.length - 1) + furia)), 'defesa da equipe'];
      case 7162: return [novo(perigo > 0.05 || equipe > 0.1 ? 150 + 350 * Math.max(perigo, equipe) : 0), 'escudo'];
      case 312: case 714: return [pior.hp < 0.72 ? 760 * (1 - pior.hp) + furia : 0, 'cura'];
      case 317: return [pior.hp < 0.4 ? 1000 * (1 - pior.hp) + furia : 0, 'cura'];
      case 314: case 715: { const t = x.ali.reduce((q, a) => q + Math.min(0.5, 1 - a.hp), 0); return [t > 0.25 ? 750 * t + furia : 0, 'cura']; }
      case 313: return [prep(novo(200 + furia)), 'roubo de vida'];
      case 709: case 727: case 718: return [prep(novo(x.despertar >= 1200 ? 330 : 0)), 'fortalecer'];
      case 7092: case 7272: return [novo(x.despertar >= 900 ? 260 + (falta > 0.25 ? 450 * Math.max(perigo, 0.3) : 0) : 0), 'cura'];
      case 7182: return [novo(x.despertar >= 900 && pior.hp < 0.55 ? 250 + 450 * (1 - pior.hp) : 0), 'proteção'];
    }
    const P = +d.Parameter1 || 0;
    if (!(P > 0)) return [+d.AcceptObject === 4 ? prep(novo(120 + furia)) : 0, 'efeito'];
    let v = P * (L_ALVOS[+d.AcceptObject] ? L_ALVOS[+d.AcceptObject](n) : 1) + (L_EXTRA[son] || 0) * (todosTem ? 0.2 : acabando ? 0.3 : 1) + furia;
    if (son === 203 && falta > 0.2) v += 160 * entre(falta * 1.6);
    if (son === 218 && falta > 0.2) v += 90;
    if (+d.AcceptObject === 5 && x.inim.some(a => a.hp < 0.25)) v += 90;   // acerta quem está com menos vida: finaliza
    return [v, 'ataque'];
  }
  const ehLutaPvp = c => { try { return [...c.modelo.papeis.values()].some(i => i.face === 2 && i.tipoPapel === 'heroi' && !i.pet && i.type !== 3 && i.userId > 0); } catch (_) { return false; } };
  const lutaUltima = new Map();   // conta -> o que foi usado na última luta, para mostrar no painel
  function fotoLuta(j, c, m) {
    const mod = c.modelo, eu = mod.selfHero, vida = i => entre((+i.bloodA || 0) / (+i.totalBloodA || 1));
    const efeitos = i => {
      const p = c.papeis.get(i.livingId), o = { bons: 0, maus: 0, ids: new Set() };
      if (p && p.buffs) for (const b of p.buffs.values()) {
        if (!(b.curTurn > 0)) continue; o.ids.add(+b.templateId);
        const t = j.dados.buff(b.templateId); if (!t || !t.Icon || +(t.Dispel || 0)) continue;   // só conta o que dá para dispersar
        if (+t.AttackData === 1) o.bons++; else if (+t.AttackData === 2) o.maus++;
      }
      return o;
    };
    const vivos = f => [...mod.papeis.values()].filter(i => i.face === f && (!i.pet || i.petArena) && i.bloodA > 0 && i.vivo !== false).map(i => Object.assign({ hp: vida(i), eu: i === eu }, efeitos(i)));
    const hp = vida(eu), t = Date.now(); m.vidas.push([t, hp]); while (t - m.vidas[0][0] > 10000) m.vidas.shift();
    let perdeu = 0; for (let k = 1; k < m.vidas.length; k++) perdeu += Math.max(0, m.vidas[k - 1][1] - m.vidas[k][1]);
    return { hp, queda: perdeu / 10, sp: +eu.sp || 0, pet: modoPet(c.hud), despertar: +eu.awaken || 0, inim: vivos(2), ali: vivos(1), ids: efeitos(eu).ids };
  }
  function lutaInteligente(j, c) {
    const m = c.__lrInt, hud = c.hud, eu = c.modelo.selfHero, agora = Date.now(); if (!hud || !eu || !c.liberada) return;
    const x = fotoLuta(j, c, m); if (!(eu.bloodA > 0) || !x.inim.length) return;
    // sem poder agir por muito tempo: deixa o Auto do jogo destravar
    if (!hud.habilitado) { if (!m.parado) m.parado = agora; if (agora - m.parado > 20000 && !c.auto) { c.definirAuto(true); m.parado = agora; } return; }
    m.parado = 0; if (c.auto) c.definirAuto(false);
    if (agora - m.ult < 700) return;
    const itens = [...(x.pet ? hud.petItens : (hud.heroiItens || []).slice(0, 5)), hud.selo, ...(hud.runas || []), hud.casalItem].filter(it => it && it._data && !it.trancado && it.visible !== false);
    const supers = x.pet ? [] : itens.filter(it => +it._data.Cost <= -70 && +it._data.Parameter1 > 0);
    x.superPronto = supers.some(it => !it.emCd && x.sp >= -it._data.Cost); x.poupar = !x.superPronto && supers.some(it => lCD(it) < 6000 && x.sp >= -it._data.Cost - 45);
    x.cura = entre((+cc(j.jogador.id, 'lutaCura') || 50) / 100, 0.1, 0.9);
    let melhor = null, nota = 0, porque = '';
    for (const it of itens) {
      if (!it.habilitado || it.emCd || (m.ruim.get(it) || 0) > agora) continue;
      if (+it._data.SonType === 9009) { const b = j.dados.buff(String(it._data.BufferIds).split(',')[0]); x.curaRuna = b && +b.ValuePercent > 0 ? +b.ValuePercent : 50; }
      const [v, p] = notaLuta(it._data, x); if (v > nota) { nota = v; melhor = it; porque = p; }
    }
    // despertar cheio: solta antes a habilidade forte que já estiver pronta, depois vira o pet. Cura urgente vem primeiro
    const forteAntes = supers.includes(melhor) && !m.antesDespertar;
    if (!x.pet && x.despertar >= 3000 && eu.livingId2 && !eu.transformado && !(melhor && (forteAntes || (nota >= 600 && porque !== 'ataque'))) && c.clicarDespertar()) { m.ult = agora; m.antesDespertar = false; m.item = null; m.usos.push(['Despertar', x.hp, 'virou o pet']); return; }
    if (!melhor || nota < 110) return;   // nada melhor que o ataque básico: guarda a fúria
    // habilidade que saiu entra em recarga; se voltou a ficar pronta sem ter entrado, o jogo recusou
    const saiu = +melhor._data.CoolDown > 0 ? (melhor._cdIni || 0) >= m.pediu : agora - m.ult > 1300; if (m.item && saiu) m.recusas = 0;
    if (m.item === melhor && agora - m.ult < 3000 && !saiu) { m.ruim.set(melhor, agora + 6000); m.item = null; if (++m.recusas >= 6) throw new Error('o jogo recusou as habilidades'); return; }   // não saiu: tenta outra
    if (x.despertar >= 3000 && supers.includes(melhor)) m.antesDespertar = true;
    m.item = melhor; m.ult = agora; m.pediu = performance.now(); melhor._clique(null); m.usos.push([melhor._data.TemplateName || String(melhor._data.TemplateId), x.hp, porque]);
  }
  // decide uma vez por luta se esta vai com a luta inteligente. Em "comparar", uma sim e outra não, para medir de verdade
  function intelAtiva(j, c, id) {
    if (cc(id, 'lutaIntel') !== true || !automatizando(id, 'luta') || !c.modelo || !c.modelo.selfHero || !c.papeis || (c.prep && c.prep.battleType === 16)) return false;
    if (!c.__lrInt) {
      let vai = ehLutaPvp(c);
      if (!vai) { c.__lrInt = { vai: false, fora: true }; return false; }   // monstro ou torre: fica com o Auto e não entra na comparação
      if (cc(id, 'lutaCompara') === true) { const k = 'painelLR_lutaN_' + id; let n = 0; try { n = (+localStorage.getItem(k) || 0) + 1; localStorage.setItem(k, n); } catch (_) {} vai = n % 2 === 1; }
      c.__lrInt = { vai, vidas: [], ruim: new Map(), usos: [], ult: 0, recusas: 0, item: null, pediu: 0, parado: 0 }; if (vai) lutaUltima.set(id, c.__lrInt);
      console.info('[painelLR] luta', vai ? 'inteligente' : 'com o Auto', j.jogador.apelido, 'tipo', c.prep && c.prep.battleType);
    }
    return c.__lrInt.vai && !c.__lrInt.erro;
  }
  const marcaLuta = cn => { const i = cn && cn.__lrInt; return i && !i.fora && !i.erro ? (i.vai ? 'i' : 'a') : undefined; };
  function estLuta(id, modo) { const l = [...historico, ...histCampo].filter(x => x.contaId === id && x.m === modo), v = l.filter(x => x.r === 'v').length, n = v + l.filter(x => x.r === 'd').length; return { v, n, taxa: n ? Math.round(v * 100 / n) : 0 }; }
  function blocoLuta() {
    const linhas = contasAbertas().map(c => {
      const i = estLuta(c.id, 'i'), a = estLuta(c.id, 'a'), u = lutaUltima.get(c.id); if (!i.n && !a.n && !u) return '';
      const t = e => e.n ? `<b>${e.taxa}%</b> (${e.v} de ${e.n})` : 'nenhuma luta ainda';
      return `<div style="border-top:1px solid var(--ln);padding:9px 0 2px"><b>${esc(c.nome)}</b><br><small>Vitórias com a luta inteligente: ${t(i)}<br>Vitórias com o Auto do jogo: ${t(a)}</small>${i.n && a.n && Math.min(i.n, a.n) < 30 ? '<br><small style="color:var(--mut)">com menos de 30 lutas de cada, ainda pode ser sorte</small>' : ''}${u && u.usos.length ? `<details style="margin-top:5px"><summary style="cursor:pointer"><small>Última luta inteligente: ${u.usos.length} ações</small></summary><small style="color:var(--mut)">${u.usos.slice(-40).map(([n, h, p]) => `${esc(n)} · ${p} · vida ${Math.round(h * 100)}%`).join('<br>')}</small></details>` : ''}${u && u.erro ? `<br><small style="color:#e0a060">parou no meio e passou para o Auto: ${esc(u.erro)}</small>` : ''}</div>`;
    }).join('');
    return `<div class="card"><h3>Luta inteligente (beta)</h3><p>Olha a vida, a fúria, as recargas e os efeitos da luta e escolhe a habilidade, a runa ou o Selo Sagrado para cada momento. Vale para Arena, Coliseu e Campo de Batalha, com a automação ligada.</p>
      ${sw('lutaIntel', 'Usar a luta inteligente', 'no lugar da abertura e do Auto do jogo, só contra jogadores')}${sw('lutaCompara', 'Comparar com o Auto', 'uma luta com cada, para ver qual ganha mais na sua conta')}
      <div class="campo"><div>Runa de cura com vida abaixo de${marca('lutaCura')}<br><small style="color:var(--mut)">se a vida cair rápido, usa um pouco antes</small></div><select data-c="lutaCura">${[30, 40, 50, 60, 70].map(v => `<option value="${v}" ${+vc('lutaCura') === v ? 'selected' : ''}>${v}%</option>`).join('')}</select></div>${linhas}</div>`;
  }
  // =====================================================================
  // Fama (posto atual, quanto falta para o próximo, fama do dia) — tabela UpGradeTempInfo Types 14, como a ficha do jogo
  // =====================================================================
  let famaTabela = null;
  async function carregarFama(j) {
    if (famaTabela) return famaTabela;
    try { const t = await j.dados.tabela('UpGradeTempInfo'); famaTabela = (Array.isArray(t) ? t : Object.values(t || {})).filter(x => +x.Types === 14).sort((a, b) => +b.Data - +a.Data); } catch (_) {}
    return famaTabela;
  }
  function famaDe(j) {
    const jg = j && j.jogador; if (!jg) return null;
    const f = jg.fama | 0; const tab = famaTabela || [];
    const i = tab.findIndex(x => f >= +x.Data);
    const atual = i >= 0 ? tab[i] : null, prox = i > 0 ? tab[i - 1] : i < 0 && tab.length ? tab[tab.length - 1] : null;
    return { fama: f, atual: atual ? `${atual.TemplateName || 'Posto'}${atual.Grades != null ? ' ' + (+atual.Grades + 1) : ''}` : '—', falta: prox && +prox.Data > f ? +prox.Data - f : 0, prox: prox && +prox.Data > f ? `${prox.TemplateName || ''}${prox.Grades != null ? ' ' + (+prox.Grades + 1) : ''}` : '', pct: prox && +prox.Data > f ? Math.max(0, Math.min(100, Math.round((f - (atual ? +atual.Data : 0)) * 100 / (+prox.Data - (atual ? +atual.Data : 0))))) : 100, dia: jg.famaDia | 0, diaMax: jg.famaDiaMax | 0 };
  }
  function blocoFama() {
    const linhas = [];
    for (const f of document.querySelectorAll('iframe')) {
      const j = jogoSync(f); if (!j || !j.jogador) continue;
      if (!famaTabela) carregarFama(j).then(() => { if (['pvp', 'campo'].includes(secao)) desenharSecao(); });
      const x = famaDe(j); if (!x) continue;
      linhas.push(`<div style="margin-top:8px"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(j.jogador.apelido || '#' + j.jogador.id)}</b><small style="color:var(--mut)">${esc(x.atual)}</small></div>
        <div style="height:6px;background:#0f1117;border-radius:4px;margin:5px 0;overflow:hidden"><div style="width:${x.pct}%;height:100%;background:linear-gradient(90deg,#d9892b,#f6c75e)"></div></div>
        <small style="color:var(--mut)">${x.fama.toLocaleString('pt-BR')} de fama${x.falta ? ` · faltam <b style="color:var(--tx)">${x.falta.toLocaleString('pt-BR')}</b> para ${esc(x.prox)}` : ' · posto máximo'}${x.diaMax ? ` · hoje ${x.dia.toLocaleString('pt-BR')}/${x.diaMax.toLocaleString('pt-BR')}` : ''}</small></div>`);
    }
    return linhas.length ? `<div class="card"><h3>Fama</h3><small style="color:var(--mut)">a mesma fama sobe na Arena, no Coliseu e no Campo de Batalha</small>${linhas.join('')}</div>` : '';
  }

  // =====================================================================
  // Relatório de ganhos: ouro, experiência e itens das lutas (resultado 4103) e das varreduras (4425), por conta e por dia
  // =====================================================================
  const GANHOS_CHAVE = id => 'painelLR_ganhos_' + id;
  const ganhosSessao = new Map();   // desde que o launcher abriu
  function ganhosLer(id) { try { return JSON.parse(localStorage[GANHOS_CHAVE(id)] || '{}'); } catch (_) { return {}; } }
  function somarGanho(j, ouro, xp, itens, origem) {
    const id = j.jogador.id | 0; if (!id || (!ouro && !xp && !(itens && itens.length))) return;
    const dia = diaJogo(); const tudo = ganhosLer(id);
    { const ks = Object.keys(tudo); if (!tudo[dia]) while (ks.length >= 7) delete tudo[ks.shift()]; }   // guarda os últimos 7 dias
    const somar = g => { g.ouro = (g.ouro || 0) + (ouro | 0); g.xp = (g.xp || 0) + (xp | 0); g.itens = g.itens || {}; for (const it of itens || []) if (it.templateId) g.itens[it.templateId] = (g.itens[it.templateId] || 0) + (it.count | 0); g.fontes = g.fontes || {}; g.fontes[origem] = (g.fontes[origem] || 0) + 1; };
    const d = tudo[dia] || (tudo[dia] = {}); somar(d);
    try { localStorage[GANHOS_CHAVE(id)] = JSON.stringify(tudo); } catch (_) {}
    const ss = ganhosSessao.get(id) || {}; somar(ss); ss.nome = j.jogador.apelido; ganhosSessao.set(id, ss);
    if (secao === 'ganhos') desenharSecao();
  }
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !j.socket || j.__lrGanhosSock === j.socket) continue;
        j.__lrGanhosSock = j.socket; const vistosMopup = new Set();
        j.socket.ao(4103, pk => { try { const m = pk.msg; somarGanho(j, m.int(10), m.int(3), m.subs(7).map(x => ({ templateId: x.int(1), count: x.int(2) })), 'lutas'); } catch (_) {} });
        j.socket.ao(4425, pk => {
          try {
            for (const r of pk.msg.subs(1)) {
              const chave = [r.int(1), r.int(5), r.int(8), r.int(9), r.int(10), r.int(6)].join(':'); if (vistosMopup.has(chave)) continue; vistosMopup.add(chave);
              somarGanho(j, r.int(3), r.int(4), r.subs(7).map(x => ({ templateId: x.int(1), count: x.int(2) })), 'varredura');
            }
          } catch (_) {}
        });
      } catch (_) {}
    }
  }, 1000);
  function nomeItem(j, id) { try { const t = j && j.mochila && j.mochila.template && j.mochila.template(+id); return (t && t.TemplateName) || 'Item ' + id; } catch (_) { return 'Item ' + id; } }
  function blocoGanhos() {
    const jogos = new Map(); for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.jogador) jogos.set(j.jogador.id | 0, j); }
    const qualquer = [...jogos.values()][0];
    const lista = (g, j) => { const its = Object.entries(g.itens || {}).sort((a, b) => b[1] - a[1]); return its.length ? its.slice(0, 40).map(([id, n]) => `<div class="mina" style="padding:4px 0"><i style="font-style:normal;color:var(--mut)">×${(+n).toLocaleString('pt-BR')}</i><div>${esc(nomeItem(j || qualquer, id))}</div></div>`).join('') + (its.length > 40 ? `<small style="color:var(--mut)">+${its.length - 40} itens</small>` : '') : '<small style="color:var(--mut)">nenhum item</small>'; };
    const resumo = g => `<div style="display:flex;gap:14px;flex-wrap:wrap;margin:6px 0"><span>🪙 <b>${(g.ouro || 0).toLocaleString('pt-BR')}</b> ouro</span><span>✨ <b>${(g.xp || 0).toLocaleString('pt-BR')}</b> exp.</span><span style="color:var(--mut)">${Object.entries(g.fontes || {}).map(([k, v]) => v + ' ' + k).join(' · ')}</span></div>`;
    const ids = new Set([...jogos.keys(), ...ganhosSessao.keys()].filter(id => ganhosSessao.has(id) || (ganhosLer(id)[diaJogo()] || {}).fontes));
    const cards = [...ids].map(id => {
      const j = jogos.get(id); const hoje = (ganhosLer(id)[diaJogo()]) || {}; const ses = ganhosSessao.get(id) || {};
      const nome = (j && j.jogador.apelido) || ses.nome || '#' + id;
      return `<div class="card"><h3>${esc(nome)}</h3><div class="rot">Hoje</div>${resumo(hoje)}<details><summary style="cursor:pointer;color:var(--mut)">itens de hoje (${Object.keys(hoje.itens || {}).length})</summary>${lista(hoje, j)}</details>
        <div class="rot" style="margin-top:10px">Desde que abriu o launcher</div>${resumo(ses)}<details><summary style="cursor:pointer;color:var(--mut)">itens (${Object.keys(ses.itens || {}).length})</summary>${lista(ses, j)}</details></div>`;
    }).join('');
    return `<div class="card"><h3>Relatório de ganhos</h3><p>Ouro, experiência e itens que o servidor informou nas <b>lutas</b> (inclusive Planos, Diárias e Campo) e nas <b>varreduras</b> (Labirinto, Abismo, Torre). Ganhos que não chegam como resultado de luta ou varredura (baús, compras, recompensas de missão) não entram.</p></div>` + (cards || '<div class="vazio">Nada registrado ainda — conta a partir da próxima luta ou varredura.</div>');
  }

  // =====================================================================
  // Apoiar o projeto (Pix). O código "copia e cola" e o QR Code são gerados na hora de publicar a versão.
  // =====================================================================
  const PIX = { copiaECola: '00020126580014br.gov.bcb.pix013659f62a3d-dd72-40af-b29d-2652cf58aae45204000053039865802BR5905Oddys6006BRASIL62070503***63045E9C', qrPng: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUoAAAFKAQAAAABTUiuoAAAC+ElEQVR42u1bQY4jMQhE6wf0k/x1P8kPsMQ2VYUnl5XmupBWMuokvkBDUQWM+W+vZd+j36Nljy57r0ef3/fA3bE5dvx64ue4+WO/vv6no0arz+NGk/d8TR57widh/nnomcoegJkLtofhrx9eq+kHj/tlTwsPvOYjIybsdd+4ed3SxgPIeqYDr0iKEd/U94DTTJvwQySC4uH1xuMdcAC1YJ1/verXAtXBN+Aj8pEIkRdIBN8/B2rjQJSAQD8L8P+kByiOrIy1s4BQEOUvuFB8jAAAOzosDdWRMJ5yPH1avRD/E+DgZAW1cSAIMJB/OF+B/J8hgZvyOLDOBwyGH7Z0AQriKl8LqAiICfRAxACYISTSLJ8FAv8ggXjoEflGmjSQEcWRMLAOloIA4O9UGOw4M4pzwih81xvQAnjo2xgAwZSqxwDMpCqECtiWfgAOsCDW9kCaiUQwz9ZQqCTAYIcsIP9PURyGQxrMC4/VOeFNgcWmEEOC6X868IFIfFU9o+1UQ2wbAg2q4wButhqkaT79sDpUQyYC8t1R+9Qf8NRE9XFgq1c8fvpFkkiZGqs6K048BDdmn9CgCyiOyusC4gDbYuMOidQfgFZ6yvOBJAPQyEZKrNaQ30io3CUTATDywGyLqWt06seApqXsFCEppssPFErsGdZWRs7IVwVEY0Q9ohZzQ02IGPZgRBobUR6OBrWAgyHKATLAOz0nODTIgpWtIRWFCwscp5bvD2SrcHFzgEjIGCA4NFDH0sIaHD+sj4uo2IAPSAyyQWpaHcmCyHZB+dnxzrkhwJ/BcLJ/zpFBcV0ANTRyiKx5GfKCdNGb9Ak3zXc2iiGIOFKf9XdIHm0Pkg8kAXDtEphZg7khJ0cIe+0OabdKPSJvsEdE9mtZCqWVuEpUXh3fBRKODgmGOS9YHWLg7hNSHV96cBfJTpuNyo/ZMZWyikJ5ZUQPsDdIXkRMsFykabJbPjAytmyTaossfdJhp5QKiEqQetm0Q+I9dkq//47yPdr26F9hwm+sd9jAcAAAAABJRU5ErkJggg==', nome: 'Oddys' };
  function blocoApoio() {
    if (!PIX.copiaECola) return `<div class="card"><h3>Apoiar o projeto</h3><p>Em breve.</p></div>`;
    return `<div class="card" style="text-align:center"><h3>Apoie o Legend Remake Plus</h3>
      <p>O launcher é e vai continuar grátis. Se ele te ajuda e você quiser apoiar o desenvolvimento, qualquer valor via Pix é bem-vindo. Totalmente opcional.</p>
      ${PIX.qrPng ? `<img src="${PIX.qrPng}" alt="QR Code Pix" style="width:220px;height:220px;background:#fff;padding:10px;border-radius:12px;margin:8px auto;display:block">` : ''}
      ${PIX.nome ? `<small style="color:var(--mut)">Recebedor: ${esc(PIX.nome)}</small>` : ''}
      <textarea readonly style="width:100%;margin-top:10px;height:70px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:8px;font:12px monospace;resize:none">${esc(PIX.copiaECola)}</textarea>
      <div class="linha" style="justify-content:center;margin-top:8px"><button class="btn" data-acao="copiarPix">Copiar código Pix</button></div>
      <small style="color:var(--mut)">No app do banco: Pix → Pagar com QR Code ou Pix Copia e Cola.</small></div>`;
  }
  // =====================================================================
  // Janela de novidades: aparece uma vez a cada versão do painel
  // =====================================================================
  // o que aparece na tela é só a versão principal (1.18); o terceiro número existe para o launcher saber que há painel novo
  const vCurta = v => String(v || '').split('.').slice(0, 2).join('.');
  const NOVIDADES = { versao: '1.18.42', itens: [
    ['S1 e S2 na mesma janela', 'As contas dos dois servidores ficam juntas na barra de abas, com S1 ou S2 ao lado do nome, todas rodando ao mesmo tempo. Clique no + e escolha o servidor no login. Cada servidor tem as próprias configurações.'],
    ['Como receber o S1 e S2', 'Precisa do launcher 1.18.8. No PC ele baixa sozinho: vá em Configurações › Atualização e clique em Reiniciar o launcher. No Android, baixe o APK novo no site e instale por cima do atual.'],
    ['Luta inteligente (beta)', 'Na Arena, no Coliseu e no Campo de Batalha, olha a vida, a fúria, as recargas e os efeitos para escolher a habilidade, a runa ou o Selo Sagrado. Vem desligada: ligue na aba Arena e Coliseu. Também dá para comparar a taxa de vitória com a do Auto do jogo.'],
  ] };
  function mostrarNovidades(forcar) {
    try { if (!forcar && localStorage.painelLR_novidades === NOVIDADES.versao) return; } catch (_) { return; }
    if (document.getElementById('lr-novidades')) return;
    const fundo = document.createElement('div'); fundo.id = 'lr-novidades';
    fundo.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font:14px/1.45 "Segoe UI",system-ui,sans-serif';
    fundo.innerHTML = `<div style="width:min(440px,calc(100vw - 32px));max-height:calc(100vh - 80px);overflow:auto;background:#12141b;color:#eee;border:1px solid #3a3d47;border-radius:14px;box-shadow:0 18px 50px #000a">
      <div style="display:flex;justify-content:space-between;align-items:center;padding:14px 18px;background:#191c25;border-bottom:1px solid #2c2f38;position:sticky;top:0"><b style="font-size:17px;border-left:3px solid #e11d2a;padding-left:10px">Novidades · ${esc(vCurta(NOVIDADES.versao))}</b><button data-x style="background:none;border:0;color:#ccc;font-size:22px;cursor:pointer">×</button></div>
      ${NOVIDADES.itens.map(([t, d]) => `<div style="padding:12px 18px;border-top:1px solid #20232b"><b style="color:#f6c75e">${esc(t)}</b><div style="color:#c8c8c8;margin-top:3px">${esc(d)}</div></div>`).join('')}
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 18px;background:#191c25;border-top:1px solid #2c2f38"><small style="color:#9aa">Legend Remake Plus</small><button data-x style="background:#bd1422;color:#fff;border:0;border-radius:8px;padding:8px 20px;font-weight:600;cursor:pointer">Entendi</button></div></div>`;
    const fechar = () => { fundo.remove(); try { localStorage.painelLR_novidades = NOVIDADES.versao; } catch (_) {} };
    fundo.addEventListener('click', e => { if (e.target === fundo || e.target.closest('[data-x]')) fechar(); });
    document.addEventListener('keydown', function esc_(e) { if (e.key === 'Escape') { fechar(); document.removeEventListener('keydown', esc_); } });
    document.body.appendChild(fundo);
  }
  setTimeout(() => { try { mostrarNovidades(false); } catch (_) {} }, 4000);

  // =====================================================================
  // Guarda-roupa de moda (dentro da janela Modas → Ver Moda do jogo): 5 conjuntos por conta.
  // "Salvar" guarda a arma, a roupa, o chapéu e a asa que aparecem no boneco (o vestido + o que foi clicado na prévia);
  // "Vestir" põe de volta só as peças que a conta tem no livro de modas — o mesmo envio do botão "Salvar Moda" do jogo.
  // =====================================================================
  const GR_PECAS = [['armAvata', 'dragonArmAvata', 'Arma', 'isHidenArmAvata', 111], ['clothAvata', 'dragonClothAvata', 'Vestuário', 'isHidenClothAvata', 112], ['hatAvata', 'dragonHatAvata', 'Chapéu', 'isHidenHatAvat', 110], ['wingAvata', 'dragonWingAvata', 'Asa', 'isHidenWingAvata', 109]];
  const grChave = j => 'painelLR_guardaRoupa_' + (j.jogador.id | 0);
  function grLer(j) { let l = []; try { l = JSON.parse(localStorage[grChave(j)] || '[]'); } catch (_) {} for (let i = 0; i < 5; i++) if (!l[i]) l[i] = { nome: 'Vazio', n: null, d: null }; return l.slice(0, 5); }
  function grGravar(j, l) { try { localStorage[grChave(j)] = JSON.stringify(l); } catch (_) {} }
  function grAviso(j, t) { try { const h = j.cena && j.cena.hud; if (h && h.aviso) h.aviso(t); } catch (_) {} }
  function grSalvar(j, i) {
    const info = j.livroModa && j.livroModa.fashionInfoMsg; if (!info) return grAviso(j, 'Guarda-roupa: modas ainda não carregadas');
    const l = grLer(j); const n = {}, d = {};
    for (const [a, b, , h] of GR_PECAS) { n[a] = info[a] | 0; n[h] = info[h] ? 1 : 0; d[b] = info[b] | 0; }
    // o que está na prévia da janela (peças clicadas e ainda não salvas no jogo) vale por cima do que está vestido
    const M = j.modeloModa; const POS = { 111: 'armAvata', 112: 'clothAvata', 110: 'hatAvata', 109: 'wingAvata' };
    if (M) {
      for (const [st, v] of (M.saveList || new Map())) if (POS[st] && (v | 0) > 0) n[POS[st]] = v | 0;
      for (const [st, v] of (M.dragonTalkerSaveList || new Map())) if (POS[st] && (v | 0) > 0) d['dragon' + POS[st][0].toUpperCase() + POS[st].slice(1)] = v | 0;
    }
    if (!Object.values(n).some(Boolean) && !Object.values(d).some(Boolean)) return grAviso(j, 'Guarda-roupa: nenhuma moda vestida para salvar');
    l[i].n = n; l[i].d = d; if (!l[i].nome || l[i].nome === 'Vazio') l[i].nome = 'Conjunto ' + (i + 1);
    grGravar(j, l); grAviso(j, `Guarda-roupa: "${l[i].nome}" salvo`);
  }
  function grVestir(j, i) {
    const L = j.livroModa; const c = grLer(j)[i]; if (!L || !c || !c.n) return;
    const orig = L.fashionInfoMsg; if (!orig || !orig.tem) return grAviso(j, 'Guarda-roupa: aguarde os dados das modas');
    const tipo = id => { try { return +((j.mochila && j.mochila.template && j.mochila.template(id)) || {}).SonType; } catch (_) { return 0; } };
    const tem = (id, st) => !id || (L.bookList.has(id) && (!tipo(id) || tipo(id) === st));
    // rascunho: só o pedido leva o conjunto novo; o estado do jogo muda quando o servidor confirma (pacote 301)
    const env = Object.create(L); env.fashionInfoMsg = { ...orig, tem: new Set(orig.tem) };
    const faltam = []; let mudou = 0;
    for (const [a, b, nome, h, st] of GR_PECAS) {
      const v = c.n[a] | 0;
      if (tem(v, st)) { if ((orig[a] | 0) !== v || (h in c.n && !!orig[h] !== !!c.n[h])) mudou++; env.mudarInfo(a, v); if (h in c.n) env.mudarInfo(h, c.n[h] ? 1 : 0); }
      else faltam.push(nome);
      const dv = (c.d || {})[b] | 0;
      if (dv) { if (tem(dv, st)) { if ((orig[b] | 0) !== dv) mudou++; env.mudarInfo(b, dv); } else faltam.push(nome); }
    }
    if (!mudou) return grAviso(j, faltam.length ? `Guarda-roupa: a conta não tem mais ${[...new Set(faltam)].join(', ')}` : `Guarda-roupa: "${c.nome}" já está vestido`);
    try { env.enviarInfo(j.socket); } catch (e) { return grAviso(j, 'Guarda-roupa: não foi possível enviar a troca'); }
    try { const M = j.modeloModa; if (M) { M.saveList && M.saveList.clear(); M.dragonTalkerSaveList && M.dragonTalkerSaveList.clear(); } } catch (_) {}   // a prévia antiga da janela não vale mais
    grAviso(j, `Guarda-roupa: vestindo "${c.nome}"` + (faltam.length ? ` (sem ${[...new Set(faltam)].join(', ')})` : ''));
  }
  function grPainel(j, jan, Lw) {
    const L = Lw.Laya; const f = j.fabrica;
    const p = new L.Sprite(); p.name = 'lrGuardaRoupa'; p.mouseEnabled = true;
    const W = 236, H = 400;
    p.size(W, H); p.hitArea = new L.Rectangle(0, 0, W, H);
    const g = p.graphics;
    g.drawRect(0, 0, W, H, '#1a1108', '#c99a3e', 2); g.drawRect(4, 4, W - 8, 28, '#5a1410', '#8a5a1e', 1);
    const txt = (t, x, y, tam = 14, cor = '#f3dca0', larg = 0) => { const o = new L.Text(); o.text = t; o.fontSize = tam; o.color = cor; o.font = 'Arial'; o.bold = true; o.stroke = 2; o.strokeColor = '#000000'; if (larg) { o.width = larg; o.overflow = 'hidden'; } o.pos(x, y); p.addChild(o); return o; };
    const tit = txt('Guarda-roupa', 0, 10, 15, '#ffe08a'); tit.width = W; tit.align = 'center';
    const fechar = txt('✕', W - 24, 9, 16, '#ff8a6a'); fechar.mouseEnabled = true; fechar.on(L.Event.CLICK, null, e => { e && e.stopPropagation(); p.visible = false; });
    const botao = (rot, x, y, w, fn) => {
      let b = null; try { b = f.creatComponentByStylename('core.ConfirmBtn'); } catch (_) {}
      if (!b) { b = new L.Sprite(); b.size(w, 26); b.graphics.drawRect(0, 0, w, 26, '#7a3a12', '#d8a24a', 1); const t = new L.Text(); t.text = rot; t.fontSize = 13; t.color = '#fff3c4'; t.width = w; t.align = 'center'; t.y = 6; b.addChild(t); b.mouseEnabled = true; }
      else { b.text = rot; b.width = w; }
      b.pos(x, y); b.on(L.Event.CLICK, null, e => { e && e.stopPropagation(); fn(); }); p.addChild(b); return b;
    };
    const linhas = [];
    const redesenhar = () => {
      const l = grLer(j);
      linhas.forEach((ln, i) => { ln.nome.text = String(i + 1).padStart(2, '0') + ' · ' + (l[i].nome || 'Vazio'); if (ln.vestir) { ln.vestir.alpha = l[i].n ? 1 : 0.45; if ('enable' in ln.vestir) ln.vestir.enable = !!l[i].n; } });
    };
    for (let i = 0; i < 5; i++) {
      const y = 40 + i * 71;
      g.drawRect(8, y, W - 16, 64, '#24170b', '#5e4220', 1);
      const nome = txt('', 16, y + 8, 14, '#ffffff', 160);
      const lapis = txt('✎', W - 34, y + 5, 17, '#ffd36a'); lapis.mouseEnabled = true;
      lapis.on(L.Event.CLICK, null, e => {
        e && e.stopPropagation();
        const inp = new L.TextInput(); inp.font = 'Arial'; inp.fontSize = 14; inp.color = '#ffffff'; inp.bgColor = '#000000'; inp.borderColor = '#c99a3e'; inp.maxChars = 18;
        inp.size(160, 20); inp.pos(14, y + 6); inp.text = grLer(j)[i].nome === 'Vazio' ? '' : grLer(j)[i].nome; p.addChild(inp); nome.visible = false;
        const fim = () => { if (inp.destroyed) return; const l = grLer(j); const t = String(inp.text || '').trim(); if (t) { l[i].nome = t; grGravar(j, l); } inp.destroy(); nome.visible = true; redesenhar(); };
        inp.on(L.Event.BLUR, null, fim); inp.on(L.Event.ENTER, null, fim);
        L.timer.once(50, null, () => { try { inp.focus = true; } catch (_) {} });
      });
      const salvar = botao('Salvar', 14, y + 32, 98, () => { grSalvar(j, i); redesenhar(); });
      const vestir = botao('Vestir', 122, y + 32, 98, () => grVestir(j, i));
      linhas.push({ nome, salvar, vestir });
    }
    redesenhar();
    // fica ao lado esquerdo da janela Modas (no mesmo pai, para não ser cortado pela moldura) e acompanha ela
    const pai = jan.parent || L.stage; pai.addChild(p); jan.__lrGRPainel = p;
    const seguir = () => {
      if (p.destroyed) return L.timer.clear(null, seguir);
      if (jan.destroyed || !jan.parent || jan.displayedInStage === false) { L.timer.clear(null, seguir); p.destroy(true); jan.__lrGRPainel = null; return; }
      if (p.parent !== jan.parent) jan.parent.addChild(p);
      p.pos(Math.max(0, jan.x - W - 6), jan.y + 48);
      const iJ = jan.parent.getChildIndex(jan), iP = jan.parent.getChildIndex(p); if (iP < iJ) jan.parent.setChildIndex(p, jan.parent.numChildren - 1);
    };
    L.timer.loop(100, null, seguir); seguir();
    return p;
  }
  // põe o botão "Guarda-roupa" ao lado do "Conjunto" na aba Ver Moda (e abre o painel ao lado da janela)
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.janelas || !j.livroModa || cfg.guardaRoupa === false) continue;
        const jan = j.janelas.get('fashionstore'); if (!jan || jan.destroyed) continue;
        const v = jan._switch; const Lw = f.contentWindow; if (!v || v.destroyed || v.__lrGR || !Lw || !Lw.Laya) continue;
        v.__lrGR = true;
        const ref = v._conjBtn || v._saveBtn;
        let b = null; try { b = j.fabrica.creatComponentByStylename('core.ConfirmBtn'); } catch (_) {}
        if (!b) continue;
        b.text = 'Guarda-roupa';
        b.width = ref ? ref.width : 115;
        if (v._conjBtn) b.pos(v._conjBtn.x + v._conjBtn.width + 6, v._conjBtn.y);
        else if (ref) b.pos(ref.x, ref.y - (b.height || 26) - 4);
        v.addChild(b);
        b.on(Lw.Laya.Event.CLICK, null, e => {
          e && e.stopPropagation();
          const p = jan.__lrGRPainel;
          if (p && !p.destroyed) { p.visible = !p.visible; return; }
          grPainel(j, jan, Lw);
        });
      } catch (e) { console.warn('[painelLR] guarda-roupa', e); }
    }
  }, 500);

  // Ressuscitar na hora no chefão = botão "Batalhar" + "não alertar mais" + OK (paga com diamantes/vinculados) e volta ao chefão
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !cc(j.jogador.id, 'chefeRenascer') || !automatizando(j.jogador.id, 'chefe')) continue; const cn = j && j.cena; const ev = cn && cn.evento; const r = ev && ev.renascer;
        if (!cn || !cn.raiz || cn.raiz.name !== 'campanha' || !r || r.destroyed || typeof r._enviar !== 'function') continue;
        const p = cn.proprio; if (!p || p.estado !== 1) continue;            // só quando morreu
        if (Date.now() - (ev.__lrPago || 0) < 6000) continue;
        const g = j.jogador; if ((+g.diamantes || 0) + (+g.diamantesVinculados || 0) < (r._luta || 3)) continue;
        ev.__lrPago = Date.now();
        r._enviar(true);
        setTimeout(() => { try { if (cn.raiz && !cn.raiz.destroyed) ev.irAoChefe(); } catch (_) {} }, 1500);
        console.info('[painelLR] chefão: ressuscitou na hora', g.apelido);
      } catch (_) {}
    }
  }, 1000);
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); const c = j && j.cena;
        if (!c || !c.raiz || c.raiz.name !== 'batalha') continue;
        // Planos: com o resultado já recebido do servidor, volta ao mapa logo (sem esperar a animação/tela final da luta,
        // que segurava uns 5 s em cada batalha). É o mesmo "voltar" que o jogo usa quando o resultado chega cedo.
        if (c.resultado && lutaDePlanos(j) && automatizando(j.jogador && j.jogador.id, 'planos') && cc(j.jogador && j.jogador.id, 'planosVoltaRapida') !== false && typeof c.voltar === 'function' && !c.__lrVoltou) {
          if (!c.__lrResT) c.__lrResT = Date.now();
          else if (Date.now() - c.__lrResT > 1400) { /* tempo para as cartas do prêmio serem pegas */ c.__lrVoltou = true; try { const v = c.voltar.bind(c); c.voltar = () => {}; v(); console.info('[painelLR] planos: luta encerrada, voltando ao mapa', j.jogador && j.jogador.apelido); } catch (e) { console.warn('[painelLR] planos: voltar', e); } }
          continue;
        }
        if (c.acabou) continue;
        const pvp = c.prep && c.prep.battleType === 10;   // salas de Arena/Coliseu
        const idc = j.jogador && j.jogador.id; const seq = String(cc(idc, 'aberturaTeclas') || '').toLowerCase().split(/[\s,>]+/).filter(Boolean);
        if (intelAtiva(j, c, idc)) { try { lutaInteligente(j, c); } catch (e) { c.__lrInt.erro = e.message || String(e); console.warn('[painelLR] luta inteligente', e); } if (!c.__lrInt.erro) continue; }
        if (pvp && automatizando(idc, 'pvp') && cc(idc, 'aberturaPvp') !== false && seq.length && !(c.__lrInt && c.__lrInt.erro)) {
          const ab = c.__lrAbertura || (c.__lrAbertura = { i: 0, t0: Date.now(), ult: 0 });
          if (ab.i < seq.length && Date.now() - ab.t0 < 30000) {
            if (c.auto) c.definirAuto(false);                       // abertura manual primeiro
            if (!c.liberada || Date.now() - ab.ult < 1200) continue;
            const it = itemDaTecla(c.hud, seq[ab.i]);
            if (!it) { ab.i++; continue; }                          // tecla sem nada: pula
            if (pronto(it, c.hud)) { it._clique(null); ab.ult = Date.now(); ab.i++; console.info('[painelLR] abertura:', seq[ab.i - 1], j.jogador && j.jogador.apelido); }
            continue;
          }
        }
        // Chefão Global com sequência de skills (sem Auto): uma sequência no modo personagem e outra no modo pet
        if (lutaDeChefe(j) && automatizando(idc, 'chefe') && cc(idc, 'chefeModo') === 'rotacao') { rotacaoChefe(j, c); continue; }
        if (lutaDePlanos(j) && automatizando(idc, 'planos')) { const sp = teclasDe(cc(idc, 'planosTeclas')); if (sp.length) { rotacaoPlanos(j, c, sp); continue; } }
        if (cc(idc, 'autoLuta') === false) continue;
        if (c.auto) { c.__lrAutoUma = true; continue; }
        if (c.__lrAutoUma && !porConta.has(idc)) continue;          // jogando à mão: liga o Auto só no começo da luta; se você desligar, fica desligado
        if (typeof c.definirAuto === 'function' && (!c.permiteAuto || c.permiteAuto())) { c.definirAuto(true); c.__lrAutoUma = true; console.info('[painelLR] Auto ligado na luta', j.jogador && j.jogador.apelido); }
      } catch (_) {}
    }
  }, 400);
  // =====================================================================
  // Visual ao vivo: troca a textura do castelo e das batalhas direto na memória do jogo
  // (sem recarregar a aba, sem relogar). Roda para todas as contas abertas.
  // =====================================================================
  const CAST_URL = n => `/h5/assets/conv/ui/zh_cn/swf/castlemap1.swf_${n}.webp?lrprev=1`;
  const BAT_URL = n => `/h5/assets/conv/sceneIma/${n}/map${n}.swf_0.webp?lrprev=1`;
  function hsv(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dd = mx - mn; let h = 0; if (dd) { if (mx === r) h = ((g - b) / dd + 6) % 6; else if (mx === g) h = (b - r) / dd + 2; else h = (r - g) / dd + 4; h *= 60; } return [h, mx ? dd / mx : 0, mx / 255]; }
  function rgb(h, s, v) { h = ((h % 360) + 360) % 360 / 60; const i = Math.floor(h), f = h - i, p = v * (1 - s), q = v * (1 - s * f), t = v * (1 - s * (1 - f)); const m = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6]; return [m[0] * 255, m[1] * 255, m[2] * 255]; }
  const cl = x => x < 0 ? 0 : x > 1 ? 1 : x;
  const verde = (h, s) => h > 52 && h < 175 && s > 0.16;
  const azul = (h, s) => h >= 175 && h < 240 && s > 0.12;
  function mistura(d, i, o, k) { d[i] = d[i] * (1 - k) + o[0] * k; d[i + 1] = d[i + 1] * (1 - k) + o[1] * k; d[i + 2] = d[i + 2] * (1 - k) + o[2] * k; }
  // cada tema recolore a vegetação (verde) e o céu/névoa (azul), sem mexer nos prédios
  const FILTROS = {
    sakura(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (verde(h, s)) mistura(d, i, rgb(334 + (h - 100) * 0.12, s * 0.74, cl(v * 0.8 + 0.22)), Math.min(1, (s - 0.16) / 0.15));
      else if (azul(h, s)) { const o = rgb(h + 70, s * 0.55, cl(v * 1.03)); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
    outono(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (verde(h, s)) mistura(d, i, rgb(26 + (h - 52) * 0.2, cl(s * 1.15), cl(v * 0.97 + 0.08)), Math.min(1, (s - 0.16) / 0.15));
      else if (azul(h, s)) { const o = rgb(h - 165, s * 0.42, v); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
    noite(d) { for (let i = 0; i < d.length; i += 4) { const r = d[i], g = d[i + 1], b = d[i + 2]; const [h, s, v] = hsv(r, g, b);
      const luz = (h < 62 && s > 0.35 && v > 0.62) || (h >= 180 && h < 215 && s > 0.45 && v > 0.75);
      if (luz) { d[i] = Math.min(255, r * 1.12); d[i + 1] = Math.min(255, g * 1.08); d[i + 2] = Math.min(255, b * 1.02); }
      else { const l = r * 0.3 + g * 0.59 + b * 0.11; d[i] = l * 0.22 + r * 0.12; d[i + 1] = l * 0.3 + g * 0.14; d[i + 2] = l * 0.52 + b * 0.25; } } },
    mistico(d) { for (let i = 0; i < d.length; i += 4) { const [h, s, v] = hsv(d[i], d[i + 1], d[i + 2]);
      if (s > 0.12) { const vd = h > 52 && h < 175; const o = rgb(vd ? 272 + (h - 100) * 0.2 : azul(h, s) ? 200 : h, s * (vd ? 0.9 : 1), v); d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2]; } } },
  };
  const TEMAS_CASTELO = [
    ['padrao', 'Padrão'], ['sakura', 'Cerejeira'], ['inverno', 'Inverno'], ['outono', 'Outono'], ['noite', 'Noite'], ['mistico', 'Místico'], ['proprio', 'Sua imagem'],
  ];
  const carregarImg = src => new Promise((ok, erro) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => erro(new Error('imagem não carregou')); i.src = src; });
  const cacheCastelo = new Map();
  function fonteCastelo(tema, escala = 1) {
    const k = tema + '@' + escala;
    if (!cacheCastelo.has(k)) cacheCastelo.set(k, (async () => {
      let src = CAST_URL(tema === 'inverno' ? 1 : 0);
      if (tema === 'proprio') { const t = APP && APP.temas()['castelo:proprio']; if (!t) throw new Error('sem imagem'); src = 'lrtema://img/' + encodeURIComponent(t); }
      const img = await carregarImg(src);
      const c = document.createElement('canvas'); c.width = Math.round(1596 * escala); c.height = Math.round(1009 * escala);
      const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height);
      if (FILTROS[tema]) { const id = g.getImageData(0, 0, c.width, c.height); FILTROS[tema](id.data); g.putImageData(id, 0, 0); }
      return c;
    })().catch(e => { cacheCastelo.delete(k); throw e; }));
    return cacheCastelo.get(k);
  }
  const cacheBatalha = new Map();
  // cenário -1: imagem da pessoa, cortada para caber em 1500×900 sem esticar (corta mais o céu do que o chão)
  async function batalhaPropria() {
    const t = APP && APP.temas()['batalha:proprio']; if (!t) throw new Error('sem imagem');
    const img = await carregarImg('lrtema://img/' + encodeURIComponent(t) + '?t=' + Date.now()), c = document.createElement('canvas'); c.width = 1500; c.height = 900;
    const k = Math.max(1500 / img.width, 900 / img.height), l = img.width * k, a = img.height * k;
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, (1500 - l) / 2, (900 - a) * 0.7, l, a); return c;
  }
  const fonteBatalha = n => { if (!cacheBatalha.has(n)) cacheBatalha.set(n, (n < 0 ? batalhaPropria() : carregarImg(BAT_URL(n))).catch(e => { cacheBatalha.delete(n); throw e; })); return cacheBatalha.get(n); };

  function lerVisual() {
    try { if (APP && APP.visualCfg) return APP.visualCfg(); } catch (_) {}
    try { return JSON.parse(localStorage.painelLR_vis || '{}'); } catch (_) { return {}; }
  }
  let VIS = Object.assign({ castelo: 'padrao', batalha: 0 }, lerVisual());
  let batVersao = 0;
  async function definirVisual(chave, valor) {
    VIS[chave] = valor;
    if (APP && APP.definirVisual) await APP.definirVisual(chave, valor); else localStorage.painelLR_vis = JSON.stringify(VIS);
    aplicarVisual();
  }
  // copia a imagem para dentro da textura (mesmo tamanho/posição da original)
  function gravarTextura(tex, fonte) {
    const bm = tex.bitmap; if (!bm || !bm.width) return false;
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const ox = Math.round((tex.uv ? tex.uv[0] : 0) * bm.width), oy = Math.round((tex.uv ? tex.uv[1] : 0) * bm.height);
    c.getContext('2d').drawImage(fonte, ox, oy, tex.width || bm.width, tex.height || bm.height);
    bm.loadImageSource(c, true); return true;
  }
  // ---------- partículas animadas por cima do castelo (abaixo dos menus, sem bloquear cliques) ----------
  const PARTICULAS = { sakura: 'petala', inverno: 'neve', outono: 'folha', noite: 'vagalume' };
  function texturasParticula(L, tipo) {
    const lista = [];
    const fazer = (w, h, desenho) => { const c = document.createElement('canvas'); c.width = w; c.height = h; desenho(c.getContext('2d'), w, h); const t2 = new L.Texture2D(w, h, 1, false, false); t2.loadImageSource(c, true); lista.push(new L.Texture(t2)); };
    if (tipo === 'petala' || tipo === 'folha') {
      const cores = tipo === 'petala' ? [['#ffd1e3', '#ff8fbf'], ['#ffe4ef', '#f7a8c8'], ['#ffc2da', '#ff7aa8'], ['#fff0f6', '#ffb3cf']]
        : [['#ffcf5a', '#e07a1f'], ['#ffb347', '#c2491b'], ['#f6d365', '#d98a2b'], ['#ff9a5a', '#a83a12']];
      for (const [a, b] of cores) fazer(30, 24, (g, w, h) => {
        const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.beginPath();
        if (tipo === 'petala') { g.moveTo(2, 12); g.bezierCurveTo(6, 0, 21, 0, 28, 9); g.lineTo(24, 12); g.lineTo(28, 15); g.bezierCurveTo(21, 24, 6, 24, 2, 12); }
        else { g.moveTo(2, 12); g.quadraticCurveTo(15, -2, 28, 12); g.quadraticCurveTo(15, 26, 2, 12); }
        g.fill(); g.globalAlpha = .4; g.strokeStyle = tipo === 'petala' ? '#fff' : '#7a3a10'; g.beginPath(); g.moveTo(4, 12); g.lineTo(24, 12); g.stroke();
      });
    } else if (tipo === 'neve') {
      for (const r of [3, 4, 5, 6]) fazer(r * 4, r * 4, (g, w) => { const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(240,248,255,.85)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    } else {
      for (const cor of ['255,230,120', '200,255,140', '255,210,90']) fazer(24, 24, (g, w) => { const gr = g.createRadialGradient(12, 12, 0, 12, 12, 12); gr.addColorStop(0, `rgba(${cor},1)`); gr.addColorStop(.25, `rgba(${cor},.8)`); gr.addColorStop(1, `rgba(${cor},0)`); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
    }
    return lista;
  }
  function ligarParticulas(w, cn, tipo) {
    const L = w.Laya, mapa = cn.mapa; if (!mapa || mapa.destroyed) return;
    if (mapa.__lrPart && mapa.__lrPart.tipo === tipo && !mapa.__lrPart.destroyed) return;
    desligarParticulas(cn);
    const texs = texturasParticula(L, tipo);
    const camada = new L.Sprite(); camada.mouseEnabled = false; camada.name = 'lrParticulas'; camada.tipo = tipo; mapa.addChild(camada); mapa.__lrPart = camada;
    const W = cn.largura || 1596, H = cn.altura || 1009;
    const qtd = { petala: 110, folha: 70, neve: 160, vagalume: 55 }[tipo];
    const ps = [];
    const novo = (p, topo) => {
      p.x = Math.random() * (W + 300) - 150; p.y = topo ? -30 - Math.random() * 200 : Math.random() * H; p.fase = Math.random() * 6.28;
      if (tipo === 'vagalume') { p.y = Math.random() * H; p.vx = (Math.random() - .5) * .5; p.vy = (Math.random() - .5) * .4; p.e = .5 + Math.random() * .8; p.giro = 0; }
      else if (tipo === 'neve') { p.vy = .6 + Math.random() * 1.1; p.vx = .1 + Math.random() * .4; p.e = .5 + Math.random() * .8; p.giro = 0; }
      else { p.vy = .45 + Math.random() * .8; p.vx = .25 + Math.random() * .55; p.e = .5 + Math.random() * .7; p.giro = (Math.random() - .5) * 2.2; p.rotation = Math.random() * 360; }
      p.scaleX = p.scaleY = p.e; p.alpha = .65 + Math.random() * .35;
    };
    for (let i = 0; i < qtd; i++) { const p = new L.Sprite(); const t = texs[i % texs.length]; p.texture = t; p.pivot(t.width / 2, t.height / 2); p.mouseEnabled = false; novo(p, false); camada.addChild(p); ps.push(p); }
    const passo = () => {
      if (camada.destroyed || !camada.parent) { L.timer.clear(camada, passo); return; }
      for (const p of ps) {
        p.fase += .03;
        if (tipo === 'vagalume') { p.x += p.vx + Math.sin(p.fase) * .35; p.y += p.vy + Math.cos(p.fase * .8) * .3; p.alpha = .35 + .65 * Math.abs(Math.sin(p.fase * .7)); if (p.x < -40 || p.x > W + 40 || p.y < -40 || p.y > H + 40) novo(p, false); continue; }
        p.y += p.vy; p.x += p.vx + Math.sin(p.fase) * (tipo === 'neve' ? .35 : .6);
        if (p.giro) { p.rotation += p.giro; p.scaleX = p.e * Math.cos(p.fase * 1.3); }
        if (p.y > H + 30 || p.x > W + 160) novo(p, true);
      }
    };
    L.timer.frameLoop(1, camada, passo);
  }
  function desligarParticulas(cn) {
    const c = cn && cn.mapa && cn.mapa.__lrPart; if (!c) return;
    try { c.destroy(true); } catch (_) {}
    cn.mapa.__lrPart = null;
  }
  let aplicando = false, versaoProprio = 0;
  // Fundo da luta: o jogo desenha o cenário em cena.fundo a partir de uma imagem comprimida, que não dá para regravar. Redesenha com a nossa por cima.
  const texLuta = new WeakMap();   // por aba: { chave, tex }
  async function fundoDaLuta(w, j) {
    const cn = j.cena, L = w.Laya; if (!cn || !cn.raiz || cn.raiz.name !== 'batalha' || !cn.fundo || cn.fundo.destroyed || !cn.arqFundo) return;
    const alvo = VIS.batalha | 0, chave = alvo < 0 ? 'propria#' + batVersao : alvo; if ((cn.__lrFundo || 0) === chave) return;
    const q = cn.arqFundo.principal, f = q && q.quadro(0); if (!f || !q.texturas[0] || !(cn.fundo.graphics.cmds || cn.fundo.graphics._one)) return;   // ainda montando
    if (!alvo) { cn.fundo.graphics.clear(); cn.fundo.graphics.drawImage(q.texturas[0], f.ox, f.oy, f.w, f.h); cn.__lrFundo = 0; return; }
    let t = texLuta.get(w), velha = null;
    if (!t || t.chave !== chave || t.doc !== w.document) {
      const fonte = await fonteBatalha(alvo).catch(() => null); if (!fonte) { cn.__lrFundo = chave; return; }   // sem a imagem: fica o fundo original
      const c = document.createElement('canvas'); c.width = 1500; c.height = 900; c.getContext('2d').drawImage(fonte, 0, 0, 1500, 900);
      const b = new L.Texture2D(1500, 900, 1, false, false); b.lock = true; b.loadImageSource(c, true);
      velha = t && t.doc === w.document && t.tex; t = { chave, doc: w.document, tex: new L.Texture(b) }; texLuta.set(w, t);
    }
    if (cn.destruida || cn.fundo.destroyed || j.cena !== cn) return;
    cn.fundo.graphics.clear(); cn.fundo.graphics.drawImage(t.tex, f.ox, f.oy, f.w, f.h); cn.__lrFundo = chave;
    if (velha) try { velha.destroy(true); } catch (_) {}
  }
  async function aplicarVisual() {
    if (aplicando) return; aplicando = true;
    try {
      for (const f of document.querySelectorAll('iframe')) {
        const j = jogoSync(f); const w = f.contentWindow; if (!j || !w || !w.Laya) continue;
        // castelo
        try {
          const sim = j.fabrica && j.fabrica.simbolo && j.fabrica.simbolo('asset.castle.InnerCityBgAsset1');
          const tex = sim && sim.texturas && sim.texturas[0]; const bm = tex && tex.bitmap;
          const alvo = VIS.castelo || 'padrao'; const chave = alvo === 'proprio' ? 'proprio#' + versaoProprio : alvo;
          if (bm && bm.width && (bm.__lr || 'padrao') !== chave) {
            const fonte = await fonteCastelo(alvo).catch(() => null);
            if (fonte && gravarTextura(tex, fonte)) bm.__lr = chave;
          }
          // partículas do tema (só na cena do castelo)
          const cn = j.cena; const tipo = cfg.particulas !== false && PARTICULAS[alvo];
          if (cn && cn.raiz && cn.raiz.name === 'castelo' && cn.mapa) { if (tipo) ligarParticulas(w, cn, tipo); else desligarParticulas(cn); }
        } catch (e) { console.warn('[painelLR] visual castelo', e); }
        // batalhas
        try { await fundoDaLuta(w, j);
        } catch (e) { console.warn('[painelLR] visual batalha', e); }
      }
    } finally { aplicando = false; }
  }
  setInterval(aplicarVisual, 700);
  // na luta confere mais vezes, para o fundo original quase não aparecer
  let olhandoLuta = false;
  setInterval(async () => {
    if (olhandoLuta || !(VIS.batalha | 0)) return; olhandoLuta = true;
    try { for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && f.contentWindow && f.contentWindow.Laya) await fundoDaLuta(f.contentWindow, j).catch(() => {}); } } finally { olhandoLuta = false; }
  }, 120);

  // =====================================================================
  // Histórico de Arena/Coliseu: adversários (nome, nível, classe, servidor, poder quando o jogo tem)
  // e resultado de cada luta. Guardado neste computador (últimas 1000 lutas).
  // =====================================================================
  const HIST_CHAVE = 'painelLR_hist';
  const CLASSES = { 1: 'Guerreiro', 2: 'Arqueiro', 3: 'Mago' };
  const classeDe = job => CLASSES[job > 3 ? Math.ceil(job / 2) : job] || '—';
  let historico = (() => { try { return JSON.parse(localStorage[HIST_CHAVE] || '[]'); } catch (_) { return []; } })();
  const salvarHist = () => { try { if (historico.length > 1000) historico = historico.slice(-1000); localStorage[HIST_CHAVE] = JSON.stringify(historico); } catch (_) {} };
  // horários: Arena 6h–8h, 11h–13h e 19h–21h · Coliseu 9h–11h e 21h–23h
  const tipoPvp = t => { const h = new Date(t).getHours(); return (h >= 9 && h < 11) || (h >= 21 && h < 23) ? 'Coliseu' : (h >= 6 && h < 8) || (h >= 11 && h < 13) || (h >= 19 && h < 21) || h >= 23 || h < 1 ? 'Arena' : 'PvP'; };
  // procura o poder de um jogador nos dados que o jogo já tem carregados (salas, listas)
  function poderConhecido(j, userId) {
    let achado = 0; const vistos = new Set();
    const olhar = (o, prof) => {
      if (achado || !o || typeof o !== 'object' || prof > 3 || vistos.has(o)) return; vistos.add(o);
      if (o.userId === userId && (o.fightingCapacity || o.fightPower || o.combatPower)) { achado = o.fightingCapacity || o.fightPower || o.combatPower; return; }
      const vals = o instanceof Map ? [...o.values()] : Array.isArray(o) ? o : Object.values(o);
      for (const v of vals.slice(0, 300)) if (v && typeof v === 'object') olhar(v, prof + 1);
    };
    try { olhar(j.salas, 0); } catch (_) {}
    return achado | 0;
  }
  function registrarLuta(j, cn) {
    const m = cn.modelo, prep = cn.prep || (m && m.prep); if (!m || !prep) return null;
    const lado = m.selfSide || prep.side || 1; const meuId = j.jogador.id;
    const herois = (prep.heros || []).filter(h => h && h.nickName);
    const rec = {
      t: Date.now(), conta: j.jogador.apelido, contaId: meuId, tipo: tipoPvp(Date.now()), r: null,
      eu: { nivel: j.jogador.nivel | 0, poder: j.jogador.poder | 0 },
      aliados: herois.filter(h => h.side === lado && h.userId !== meuId).map(h => h.nickName),
      oponentes: herois.filter(h => h.side !== lado).map(h => ({ nick: h.nickName, nivel: h.grade | 0, classe: classeDe(h.job | 0), servidor: h.serverName || '', poder: poderConhecido(j, h.userId), userId: h.userId })),
    };
    return rec;
  }
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); const cn = j && j.cena;
        if (!cn || !cn.raiz || cn.raiz.name !== 'batalha' || cn.__lrHist) continue;
        if (!cn.prep || cn.prep.battleType !== 10 || !cn.modelo) continue;   // 10 = salas de Arena/Coliseu
        const rec = registrarLuta(j, cn); if (!rec) continue;
        cn.__lrHist = rec;
        const off = j.socket.ao(4103, pk => {
          try { rec.r = pk.msg.int(1) === 2 ? 'd' : 'v'; } catch (_) { rec.r = '?'; } rec.m = marcaLuta(cn);
          historico.push(rec); salvarHist(); try { off && off(); } catch (_) {}
          if (secao === 'pvp' || secao === 'contas') desenharSecao();
        });
      } catch (e) { console.warn('[painelLR] histórico', e); }
    }
  }, 1000);
  function estatisticas(filtro) {
    const l = historico.filter(filtro); const v = l.filter(x => x.r === 'v').length, d = l.filter(x => x.r === 'd').length;
    return { v, d, n: v + d, taxa: v + d ? Math.round(v * 100 / (v + d)) : null };
  }
  const hojeIni = () => { const d = new Date(); if (d.getHours() < 5) d.setDate(d.getDate() - 1); d.setHours(5, 0, 0, 0); return +d; };   // o dia do jogo vira às 5h

  // =====================================================================
  // Reconexão automática: quando o jogo desiste de reconectar sozinho ("Conexão perdida"),
  // recarrega a aba (a conta salva entra de novo sem senha) e retoma a automação daquela conta.
  // Não reconecta se a conta foi aberta em outro lugar.
  // =====================================================================
  const reconexao = { tentativas: [], log: [] };
  setInterval(() => {
    if (cfg.reconectar === false) return;
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const w = f.contentWindow; const j = jogoSync(f);
        if (j && j.sessaoTomada) { if (!f.__avisouTomada) { f.__avisouTomada = 1; toast(`${j.jogador.apelido}: conta aberta em outro lugar — não vou reconectar.`); } continue; }
        if (j && j._quedaAvisada) {
          f.__quedaDesde = f.__quedaDesde || Date.now();
          if (Date.now() - f.__quedaDesde < 8000) continue;
          reconexao.tentativas = reconexao.tentativas.filter(t => Date.now() - t < 30 * 60e3);
          if (reconexao.tentativas.length >= 6) continue;   // proteção: no máximo 6 recargas a cada 30 min
          reconexao.tentativas.push(Date.now());
          const nome = j.jogador.apelido;
          reconexao.log.push({ t: Date.now(), nome }); toast(`${nome}: conexão caiu — reconectando…`);
          { const r0 = porConta.get(j.jogador.id); f.__retomar = { modo: r0 && r0.modo, token: r0 && r0.token, id: j.jogador.id, nome }; } f.__quedaDesde = 0;
          try { w.sessionStorage.removeItem('fm_reconexoes'); w.sessionStorage.setItem('fm_auto', '1'); } catch (_) {}
          w.location.reload();
          continue;
        }
        // voltou: retoma a automação que estava rodando (a Arena se retoma sozinha)
        if (j && f.__retomar && j.jogador && j.jogador.id && j.cena && j.cena.raiz) {
          const r = f.__retomar; f.__retomar = null; toast(`${r.nome}: reconectado.`);
          const r1 = porConta.get(r.id);
          if (r.modo && r.modo !== 'pvp' && r1 && r1.token === r.token) {
            const c = { id: j.jogador.id, nome: j.jogador.apelido || ('#' + j.jogador.id), jogo: j, frame: f };
            const ev = EVENTOS_AGENDA.find(e => e.id === r1.agenda);
            if (r1.preparando) porConta.delete(r.id);                       // a agenda tenta de novo sozinha
            else setTimeout(() => { const x = porConta.get(r.id); if (x && x.token === r.token) rodarConta(c, r.modo, ev); }, 5000);
          }
        }
      } catch (_) {}
    }
  }, 4000);

  // =====================================================================
  // Números de dano clássicos (imagens da época do Flash que ainda estão no servidor):
  // dígitos estilizados (numberRedLow), "Crítico" desenhado e a mancha de sangue atrás.
  // =====================================================================
  const FILTRO_VERMELHO = [1.25, .55, .1, 0, 0, .05, .18, .02, 0, 0, .02, .05, .08, 0, 0, 0, 0, 0, 1, 0];
  function criticoClassico(w, o, estilo) {
    const L = w.Laya; const tira = this._tira('asset.battle.numberRedLow');
    if (!tira || !tira.quadro(0) || !this._tira('asset.battle.CriticalDamageAsset')) return null;
    const pic = new L.Sprite(); pic.mouseEnabled = false;
    const fundo = new L.Sprite(), num = new L.Sprite(), rot = new L.Sprite();
    const r = this._digitos(num, tira, o.valor, 42, 42, 31, 42);
    const k = 1.45; num.scale(k, k);
    if (estilo === 'vermelho') num.filters = [new L.ColorFilter(FILTRO_VERMELHO)];
    const wn = r.w * k, hn = r.h * k;
    this._bitmap(fundo, 'asset.battle.CriticalDamageBgAsset', -24, hn * .12, wn + 64);
    const c = this._bitmap(rot, 'asset.battle.CriticalDamageAsset', wn - 34, -30);
    if (o.parry) this._bitmap(rot, 'asset.battle.ParryAsset', wn - 34 + c.w, -8);
    pic.addChild(fundo); pic.addChild(num); pic.addChild(rot);
    const largura = wn + 40, alto = hn + 30; this.criticos++;
    const aleat = () => (Math.random() < .5 ? -1 : 1) * Math.random();
    if (this.criticos > 1) { pic.x = -largura / 2 + 120 * aleat(); pic.y = -alto / 2 + 60 * aleat(); } else { pic.x = -largura / 2; pic.y = -alto / 2; }
    return this._animar(pic, true, true);
  }
  function normalClassico(w, o, estilo) {
    const L = w.Laya; const tira = this._tira('asset.battle.numberRedLow');
    if (!tira || !tira.quadro(0)) return null;
    const pic = new L.Sprite(); pic.mouseEnabled = false;
    const r = this._digitos(pic, tira, o.valor, 42, 42, 31, 42);
    if (estilo === 'vermelho') pic.filters = [new L.ColorFilter(FILTRO_VERMELHO)];
    if (o.parry) this._bitmap(pic, 'asset.battle.ParryAsset', r.w, 6);
    pic.x = -r.w / 2; pic.y = -r.h / 2;
    return this._animar(pic, false, false);
  }
  function instalarNumeros(f) {
    const w = f.contentWindow; if (!w || !w.__baseJs || w.__lrNumeros) return;
    w.__lrNumeros = 1;
    const achar = async () => {
      try { const m = await lrMod(w, 'batalha/numeros.js'); if (m.FabricaNumeros) return m.FabricaNumeros.prototype; } catch (_) {}
      const j = jogoSync(f); const n = j && j.cena && j.cena.numeros;   // pacote novo: classe interna, pega pela instância da batalha
      if (n && n.criar) return Object.getPrototypeOf(n);
      throw new Error('ainda sem batalha');
    };
    achar().then(P => {
      if (!P || P.__lrOrig) return;
      const orig = P.__lrOrig = P.criar;
      P.criar = function (o) {
        try {
          const est = cfg.estiloCritico || 'vermelho';
          if (!o.add && o.tipo === 2 && est !== 'novo') { const r = criticoClassico.call(this, w, o, est); if (r) return r; }
          if (!o.add && o.tipo === 1 && cfg.danoNormalClassico) { const r = normalClassico.call(this, w, o, est === 'novo' ? 'vermelho' : est); if (r) return r; }
        } catch (e) { console.warn('[painelLR] números de dano', e); }
        return orig.call(this, o);
      };
    }).catch(() => { w.__lrNumeros = 0; });
  }
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { instalarNumeros(f); } catch (_) {} } }, 3000);

  // garante o acesso ao jogo de cada aba mesmo sem automação rodando (para o Auto da luta)
  setInterval(() => { contas().catch(() => {}); }, 5000);



  // ---------- utilidades das diárias ----------
  // Dia do jogo vira às 5h. Registro por conta evita repetir gastos (diamantes/ouro) se rodar duas vezes.
  const diaJogo = () => { const d = new Date(Date.now() - 5 * 3600e3); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const chaveDia = (c, k) => `painelLR_${c.id}_${diaJogo()}_${k}`;
  const feitoHoje = (c, k) => localStorage.getItem(chaveDia(c, k)) === '1';
  const marcarHoje = (c, k) => localStorage.setItem(chaveDia(c, k), '1');
  async function importar(c, caminho) {
    const w = c.frame.contentWindow; c.frame.__mods = c.frame.__mods || {};
    if (!c.frame.__mods[caminho]) c.frame.__mods[caminho] = await lrMod(w, caminho);
    return c.frame.__mods[caminho];
  }
  async function irCastelo(j) {
    try { if (['sala', 'campanha'].includes(cena(j))) { j.salas.sair(); await dorme(1500); } if (cena(j) !== 'castelo' && cena(j) !== 'batalha') await j.entrarCastelo(); } catch (_) {}
  }

  // Bar da Fantasia / Taverna Mágica: conversar com os 5 NPCs (9632 op2 = abrir, op1 = conversar)
  async function etapaBar(c) {
    const j = c.jogo; const bar = j.barFantasia;
    const infos = (bar.listMsg && bar.listMsg.infos) || [];
    if (!infos.length) { bar.operateMagicHotelReq(0); await dorme(1500); }
    for (const npc of ((bar.listMsg && bar.listMsg.infos) || []).slice(0, 5)) {
      bar.operateMagicHotelReq(2, npc.templateId); await dorme(700);
      bar.operateMagicHotelReq(1, npc.templateId); await dorme(1500);
    }
  }
  // Missão de recompensa: usar 5× o Doc. de Recompensa Avançado (com contrato dos elfos já vem concluída)
  async function etapaRecompensa(c) {
    const j = c.jogo; const DOC = 2130005;
    for (let i = 0; i < 5; i++) {
      const it = j.mochila.geral().find(x => x.templateId === DOC);
      if (!it) throw new Error('sem Doc. de Recompensa Avançado');
      const cac = j.cacador;
      if (cac && cac.rewardCount >= cac.maxRewardCount) break;   // limite diário de recompensas
      const qtd0 = cac ? cac.aceitas.size : 0, rc0 = cac ? cac.rewardCount | 0 : 0;
      j.socket.enviar(5006, new (j.Escritor)().int(1, it.pos | 0).int(2, 1).int(3, 1).string(4, '').int(5, 0).fim());
      // espera a missão aparecer (até 1,5 s) em vez de 1,5 s fixos
      for (let t = 0; t < 30 && cac && cac.aceitas.size === qtd0 && (cac.rewardCount | 0) === rc0; t++) await dorme(50);
      await dorme(150);
      // gravado: a missão já vem concluída (contrato dos elfos) e é entregue no rastreamento → 8291 {1: templateId}
      if (cac) for (const [id, r] of [...cac.aceitas]) { try { if (cac.completa(r)) { cac.entregar(+id); for (let t = 0; t < 20 && cac.aceitas.has(id); t++) await dorme(50); await dorme(100); } } catch (_) {} }
      await dorme(150);
    }
  }
  // Missões de ciclo: 5× "concluir agora" (10 diamantes vinculados cada) — usa a mesma função do botão do jogo
  // O jogo agora pergunta antes (10 diamantes, "Diamante vinculado prioritário" / "Não alertar mais"):
  // liga as mesmas marcas que a janela liga ao confirmar com "Não alertar mais" + vinculado prioritário.
  async function etapaCiclo(c, ativo) {
    if (cc(c, 'cicloNasDiarias') === true) {
      if (tarefaFeita(c.jogo, 56) === true) throw new JaFeito(); const t = tarefaDiaria(c.jogo, 56);
      return fazerCiclos(c, ativo, Math.max(1, 5 - (t ? t.curCount | 0 : 0)));
    }
    const j = c.jogo; const mod = await importar(c, 'ui/janelas/missoes_rotina.js'); const rot = j.rotina;
    const prog = () => { const t = tarefaDiaria(j, 56); return t ? t.curCount | 0 : null; };
    let semAvanco = 0;
    for (let i = 0; i < 8; i++) {
      if (tarefaFeita(j, 56) === true) return;
      const antes = prog();
      try { if (!rot.ativa || !rot.ativa()) { rot.aceitar(); await dorme(600); for (let t = 0; t < 30 && !(rot.ativa && rot.ativa()); t++) await dorme(50); await dorme(300); } } catch (_) {}
      rot.completeRingTaskFlag = true; rot.completeRingTaskUseBind = true;
      await mod.concluirJa(j);
      // espera o contador da missão subir (até 2,5 s) em vez de 2,5 s fixos
      await dorme(500);
      for (let t = 0; t < 60 && prog() === antes; t++) await dorme(50);   // até ~3,5 s pelo contador subir
      await dorme(300);
      const depois = prog();
      if (antes != null && depois != null && depois <= antes) { if (++semAvanco >= 2) throw new Error('não avançou (sem diamantes ou ciclos do dia esgotados?)'); }
      else semAvanco = 0;
      if (antes == null && i >= 4) return;   // sem a lista do jogo: faz 5 como antes
    }
  }
  // Guilda: contribuição de ouro (valor nas Configurações; 0 = não contribui), bênção 2×. O Eremitério fica de fora: é evento para jogar junto com a guilda.
  async function etapaGuilda(c) {
    const j = c.jogo; const g = j.guilda;
    if (!temGuilda(j)) throw new Error('sem guilda');
    const doar = Math.max(0, Math.floor(+String(cc(c, 'contribuicaoOuro') || 0).replace(/\D/g, '') || 0));
    if (doar > 0 && !(g.todayOffer > 0) && (j.jogador.ouro || 0) >= doar) { g.contribuir(doar, 0); await dorme(2000); }   // 5144 {1: ouro, 2: 0}
    if (tarefaFeita(j, 12) !== true) for (let i = 0; i < 2; i++) {                 // bênção (gravado): 5145 {1:1,2:1} e depois coletar o item do altar
      g.isBlessing = true; j.socket.enviar(5145, new (j.Escritor)().int(1, 1).int(2, 1).fim()); await dorme(1200);
      g.coletarAltar(); await dorme(1500);
    }
  }
  // =====================================================================
  // Loja da guilda: compra por dia os itens escolhidos, pagando com contribuição da guilda (nunca diamante ou ouro).
  // Mesmos pedidos da janela do jogo: 8693 consulta quantos já comprou hoje (resposta 4599: {1:{2:id,3:quantos}}) e 8970 compra (a confirmação vem de consultar de novo).
  // [id da oferta, id do item, nome, preço, limite por dia]
  // =====================================================================
  const LOJA_GUILDA = [
    ['Planos', [[20014, 2131064, 'Baú das coordenações do Plano', 1000, 50]]],
    ['Pet (Einherjar)', [[20053, 208023, 'Pedra do Crescimento', 20, 100], [20054, 208045, 'Pedra de Crescimento Avançada', 20, 50], [20055, 3040001, 'Esfera de Energia de Einherjar', 20, 100], [20056, 3040002, 'Esfera de Energia Avançada', 20, 50]]],
    ['Guardião', [[20057, 2269000, 'Pergaminho de Habilidades Ativas', 20, 50], [20058, 2269001, 'Pergaminho de Habilidades Passivas', 20, 50], [20059, 2269002, 'Pergaminho de Habilidades Comuns', 20, 50],
      [20047, 2271001, 'Minério de Ferro Branco', 20, 10], [20048, 2271002, 'Turquesa Verde', 20, 10], [20049, 2271003, 'Cianita', 20, 10],
      [20050, 2272001, 'Pedra Mágica grossa', 10, 100], [20051, 2272002, 'Pedra Mágica Fina', 10, 100], [20052, 2272003, 'Pedra Mágica Misteriosa', 10, 100]]],
    ['Outros', [[20010, 208014, 'Cristal de Almas', 100, 500], [20038, 2129006, 'Pedra de Sintetização nv. 6', 600, 600], [20039, 2129700, 'Pedra Legendária nv. 70', 800, 1200]]],
  ];
  const ITENS_LOJA_GUILDA = LOJA_GUILDA.flatMap(([, l]) => l);
  const qtdLojaGuilda = (c, it) => Math.min(it[4], Math.max(0, Math.floor(+cc(c, 'lojaG_' + it[0]) || 0)));
  const querLojaGuilda = c => ITENS_LOJA_GUILDA.some(it => qtdLojaGuilda(c, it) > 0);
  const motivoLoja = (j, r) => { try { const k = 'shop.utils.ShopingHelper.command' + String(r).padStart(2, '0'); const t = j.fabrica.texto(k); if (t && t !== k) return t; } catch (_) {} return 'código ' + r; };
  // envia e espera a resposta que interessa; null = o servidor não respondeu
  function pedirLoja(j, cod, corpoMsg, resp, ler, ms) {
    return new Promise(ok => {
      let off = null, t = null; const fim = v => { clearTimeout(t); try { off && off(); } catch (_) {} ok(v); };
      off = j.socket.ao(resp, pk => { let v; try { v = ler(pk.msg); } catch (_) {} if (v !== undefined) setTimeout(() => fim(v), 0); });
      t = setTimeout(() => fim(null), ms); j.socket.enviar(cod, corpoMsg);
    });
  }
  async function etapaLojaGuilda(c, ativo) {
    const j = c.jogo, g = j.guilda, E = j.Escritor; const segue = () => !ativo || ativo();
    if (!temGuilda(j)) throw new Error('sem guilda');
    const lista = ITENS_LOJA_GUILDA.filter(it => qtdLojaGuilda(c, it) > 0);
    if (!lista.length) throw new Error('nenhum item escolhido (aba Loja da guilda)');
    try { g.pedirInfo(); } catch (_) {}
    await dorme(1500);
    const nivel = (g.info && g.info.shopLevel) | 0; if (!nivel) throw new Error('a guilda não tem loja ou o jogo ainda não carregou os dados dela');
    const tab = await j.dados.tabela('ShopTempInfo'); const linhas = Array.isArray(tab) ? tab : Object.values(tab || {});
    const reserva = Math.max(0, Math.floor(+cc(c, 'lojaGReserva') || 0));
    let saldo = g.consortiaOffer | 0, un = 0, gasto = 0, falhou = false; const compras = [], avisos = [];
    for (const it of lista) {
      if (!segue()) break;
      const [id, item, nome, preco, limite] = it;
      const r = linhas.find(x => +x.Id === id);
      // só compra se a oferta for exatamente a conhecida: mesmo item, mesmo preço e paga só com contribuição
      const outraMoeda = r && ['Point', 'GiftToken', 'Gold', 'Honor', 'MazeCoin', 'NeedItem', 'Score', 'LordsScore', 'MineScore', 'CrossGuildScore', 'CrossLeagueMedal', 'PokerScore'].some(k => +r[k] > 0);
      if (!r || +r.ShopType !== 2 || +r.ItemId !== item || +r.ConsortiaOffer !== preco || outraMoeda) { avisos.push(nome + ': a oferta mudou no jogo, não comprei'); continue; }
      if (+r.NeedConsortiaLevels > nivel) { avisos.push(`${nome}: precisa de loja nível ${+r.NeedConsortiaLevels}`); continue; }
      status(c, `Loja da guilda: conferindo ${nome}…`);
      const consulta = () => pedirLoja(j, 8693, new E().mensagem(1, new E().bool(1, false).int(2, id).int(6, 0)).fim(), 4599,
        m => { const b = m.sub(1); if (b && b.int(2) && (b.int(2) | 0) !== id) return undefined; return b ? b.int(3) | 0 : 0; }, 4000);
      let feito = await consulta(); if (feito === null && segue()) feito = await consulta();   // uma segunda tentativa
      if (feito !== null && j.lojaCompras) j.lojaCompras.set(id, feito);   // como a loja do jogo faz: o limite na janela fica certo
      if (feito === null) { falhou = true; avisos.push(nome + ': a loja não respondeu'); continue; }
      const lim = +r.VIP0Count >= 0 ? +r.VIP0Count : limite;
      const falta = Math.min(qtdLojaGuilda(c, it), lim) - feito; if (falta <= 0) continue;
      saldo = Math.min(saldo, g.consortiaOffer | 0);
      const n = Math.min(falta, Math.floor((saldo - reserva) / preco));
      if (n < falta) avisos.push(`${nome}: contribuição só deu para ${Math.max(0, n)} de ${falta}`);
      if (n <= 0) continue;
      if (!segue()) break;
      status(c, `Loja da guilda: comprando ${n}× ${nome}…`);
      const saldoAntes = g.consortiaOffer | 0;
      const res = await pedirLoja(j, 8970, new E().int(2, j.jogador.id | 0).int(3, 0).mensagem(4, new E().int(1, id).int(2, n).int(3, 1).bool(4, false)).fim(), 90,
        m => { const x = m.sub(1); return x && (!x.int(2) || (x.int(2) | 0) === id) && x.int(5) ? x.int(5) | 0 : undefined; }, 2500);
      // quem confirma é a própria loja: pergunta de novo quantos já foram comprados hoje (o aviso de resultado nem sempre vem)
      let comprou = 0;
      for (let t = 0; t < 5 && !comprou; t++) {
        if (t) await dorme(1200);
        const agora = await consulta(); if (agora === null) continue;
        if (j.lojaCompras) j.lojaCompras.set(id, agora);
        comprou = Math.max(0, agora - feito);
        if (!comprou && res && res !== 1 && res !== 12) break;   // recusado e a contagem não mudou
      }
      if (!comprou && (res === 1 || res === 12 || saldoAntes - (g.consortiaOffer | 0) === n * preco)) comprou = n;   // ou o saldo caiu exatamente o valor da compra
      if (comprou) { un += comprou; gasto += comprou * preco; saldo -= comprou * preco; compras.push(`${comprou}× ${nome}`); if (comprou < n) avisos.push(`${nome}: a loja só vendeu ${comprou} de ${n}`); }
      else if (res) { falhou = true; avisos.push(`${nome}: recusado (${motivoLoja(j, res)})`); }
      else throw new Error((un ? `comprou ${compras.join(', ')} · ` : '') + `${nome}: a loja não confirmou a compra; parei para não comprar em dobro`);
      await dorme(1200);
    }
    if (avisos.length) console.info('[painelLR] loja da guilda', c.nome, avisos);
    const txt = un ? `comprou ${compras.join(', ')} · ${gasto.toLocaleString('pt-BR')} de contribuição` : avisos.length ? 'nada comprado' : 'tudo já comprado hoje';
    if (falhou && !un) throw new Error(avisos.join(' · '));   // nas Diárias aparece como erro, não como feito
    return txt + (avisos.length ? ' · ' + avisos.join(' · ') : '');
  }
  async function loopLojaGuilda(c, ativo) {
    try { status(c, 'Loja da guilda: ' + await etapaLojaGuilda(c, ativo)); } catch (e) { status(c, 'Loja da guilda: ' + (e.message || e)); }
  }
  function blocoLojaGuilda() {
    const est = 'width:76px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit';
    const linha = ([id, , nome, preco, lim]) => { const v = Math.min(lim, Math.max(0, +vc('lojaG_' + id) || 0));
      return `<div class="campo"><div>${esc(nome)}${marca('lojaG_' + id)}<br><small style="color:var(--mut)">${preco.toLocaleString('pt-BR')} cada · até ${lim}/dia${v ? ` · <b style="color:var(--ouro1)">${(v * preco).toLocaleString('pt-BR')}/dia</b>` : ''}</small></div><input data-c="lojaG_${id}" type="number" min="0" max="${lim}" value="${v}" style="${est}"></div>`; };
    const total = ITENS_LOJA_GUILDA.reduce((t, it) => t + Math.min(it[4], Math.max(0, +vc('lojaG_' + it[0]) || 0)) * it[3], 0);
    return barraConta() + `<div class="card"><h3>Quanto comprar por dia</h3>
      <p style="margin:0 0 6px"><small style="color:var(--mut)">0 = não compra. Paga só com contribuição da guilda. Se a contribuição não der para tudo, compra na ordem desta lista.</small></p>
      ${LOJA_GUILDA.map(([t, l]) => `<div class="rot" style="margin-top:12px">${esc(t)}</div>${l.map(linha).join('')}`).join('')}
      <p style="margin:12px 0 0">Total por dia: <b style="color:var(--ouro1)">${total.toLocaleString('pt-BR')}</b> de contribuição</p></div>
      <div class="card"><h3>Reserva</h3><div class="campo"><div>Contribuição para guardar${marca('lojaGReserva')}<br><small style="color:var(--mut)">nunca deixa o saldo cair abaixo deste valor (habilidades da guilda, por exemplo)</small></div><input data-c="lojaGReserva" type="number" min="0" value="${Math.max(0, +vc('lojaGReserva') || 0)}" style="${est};width:100px"></div>
      <p style="margin:6px 0 0"><small style="color:var(--mut)">Com algum item escolhido, as Diárias também fazem essas compras, logo depois da guilda.</small></p></div>`;
  }
  // Campanha da guilda: ataca o chefe atual da guilda (o vermelho no mapa = currFightingNodeId, informado pelo servidor)
  // 8554: op 0 pedir dados · op 2 lutar(nodeID) · op 4 retirar todos os prêmios de fase
  async function etapaCampanhaGuilda(c) {
    const j = c.jogo; const mod = await importar(c, 'dados/campanhas_guilda.js');
    const m = mod.campanhasGuilda(j); try { await m.pronto; } catch (_) {}
    m.requestOp(0); await dorme(2500);
    try { if (m.getFightRewards && m.getFightRewards() > 0) { m.requestOp(4); await dorme(1500); } } catch (_) {}   // "Retirar todos os prêmios de fase"
    if ((m.configMaxFightNum | 0) - (m.currFightNum | 0) <= 0) throw new JaFeito('sem ataques hoje');
    const lista = m.nos instanceof Map ? [...m.nos.values()] : Array.isArray(m.nos) ? m.nos : [];
    let id = m.currFightingNodeId;
    if (!(id > 0)) { const n = lista.find(x => x.rewardState === mod.FIGHT_ING); id = n ? n.nodeID : -1; }
    if (!(id > 0)) throw new Error('chefe atual da guilda não encontrado');
    const tpl = m.tempInfo && m.tempInfo(id);
    status(c, 'Diárias → Campanha da guilda: atacando ' + ((tpl && (tpl.NodeName || tpl.Name)) || ('fase ' + id)));
    m.requestOp(2, id);
    if (!await esperaCena(j, 'batalha', 15000)) throw new Error('a luta não começou');
    await esperaCena(j, ['castelo', 'ceu'], 300000);
    try { m.requestOp(0); await dorme(1500); if (m.getFightRewards && m.getFightRewards() > 0) m.requestOp(4); } catch (_) {}
  }
  class JaFeito extends Error {}
  // Lista "Atividades diárias" do jogo (pacote 529 → eventos1.ativDiaria.tarefas "master|son|tipo").
  // Retorna {curCount,isComplete} ou null se o jogo ainda não mandou a lista.
  function tarefaDiaria(j, tipo) {
    const a = j.eventos1 && j.eventos1.ativDiaria; if (!a || !a.tarefas || !a.tarefas.size) return null;
    const mt = a.masterType || 1; let achou = null;
    for (const [k, v] of a.tarefas) { const p = k.split('|').map(Number); if (p[2] === tipo) { if (p[0] === mt) return v; achou = achou || v; } }
    return achou;
  }
  const tarefaFeita = (j, tipo) => { const t = tarefaDiaria(j, tipo); return t ? !!t.isComplete : null; };
  // temGuilda virou propriedade na versão empacotada (antes era função)
  const temGuilda = j => { const g = j.guilda; if (g) { const t = g.temGuilda; if (typeof t === 'function') { try { return !!t.call(g); } catch (_) {} } else if (t != null) return !!t; } return (j.jogador && j.jogador.consortiaId | 0) > 0; };
  // ---------- Multiplayer (Portal dos Heróis) — missão diária TaskType 5 ----------
  // Sala PvE (tipo 0) → escolherMasmorra → iniciar. Dentro do mapa usa o "auto-dirigir" do próprio jogo
  // (anda até o próximo monstro, passa portais e pega baús); se o servidor não liberar o botão, clica nos alvos
  // pela mesma regra do jogo (_alvo). Lutas ficam no Auto (intervalo das lutas).
  const MAPAS_MULTI = [
    [9000, 'Floresta Infernal', 20], [9001, 'Ilha de Theron', 25], [9002, 'Tumba das Trevas', 30], [9003, 'Terra Sanguinária', 35],
    [9004, 'Porta do Abismo', 40], [9005, 'Deserto do Julgamento', 45], [9006, 'Heranças da Morte', 50], [9007, 'Toca dos Dragões', 55],
    [9008, 'Tribo dos Lunos', 60], [9009, 'Santuário do Demônio', 65], [9010, 'Reino da Transmigração', 70], [9011, 'Campo de Batalha Mítico', 70],
    [9012, 'Nirvana de Deus', 80], [9013, 'Floresta Elemental', 80], [9014, 'Pântano da Praga', 80], [9015, 'Caverna do Ouro Negro', 80], [9016, 'Submundo dos Espíritos', 80],
    [9104, 'Porta do Abismo (Pesadelo)', 40], [9105, 'Deserto do Julgamento (Pesadelo)', 45], [9106, 'Heranças da Morte (Pesadelo)', 50], [9107, 'Ninho do Tarrasque (Pesadelo)', 55],
    [9108, 'Tribo dos Lunos (Pesadelo)', 60], [9109, 'Santuário do Demônio (Pesadelo)', 65], [9110, 'Reino da Transmigração (Pesadelo)', 70], [9111, 'Campo de Batalha Mítico (Pesadelo)', 70],
    [9112, 'Nirvana Divina (Pesadelo)', 80], [9113, 'Floresta Elemental (Pesadelo)', 80], [9116, 'Submundo dos Espíritos (Pesadelo)', 80], [9218, 'Pântano da Praga (Pesadelo)', 80],
    [9209, 'Santuário do Demônio (Inferno)', 80], [9210, 'Reino da Transmigração (Inferno)', 80], [9211, 'Campo de Batalha Mítico (Inferno)', 80],
    [9212, 'Nirvana Divino (Inferno)', 80], [9213, 'Floresta Elemental (Inferno)', 80], [9216, 'Submundo dos Espíritos (Inferno)', 80],
  ];
  // mapas multiplayer que o jogo carregou (pega os novos sozinho): Types 0, SonTypes 0, Capacity > 1, fora da campanha comum
  const mapasExtras = new Map();
  function lerMapasDoJogo(j) {
    try {
      const cs = j.salas && j.salas.campanhas; if (!cs || !cs.porId) return;
      const fixos = new Set(MAPAS_MULTI.map(x => x[0]));
      for (const t of cs.porId.values()) {
        const id = +t.CampaignId;
        if ((+t.Types || 0) === 0 && (+t.SonTypes || 0) === 0 && (+t.Capacity || 0) > 1 && !fixos.has(id) && id >= 9000 && id < 10000) mapasExtras.set(id, [id, String(t.CampaignName || id) + ((+t.DifficultyGrade || 1) === 2 ? ' (Pesadelo)' : (+t.DifficultyGrade || 1) === 3 ? ' (Inferno)' : ''), +t.MinLevel || 0]);
      }
    } catch (_) {}
  }
  const listaMapasMulti = () => [...MAPAS_MULTI, ...[...mapasExtras.values()].sort((a, b) => a[0] - b[0]).map(x => [x[0], x[1] + ' · novo', x[2]])];
  function mapaMulti(j, escolha) {
    lerMapasDoJogo(j);
    const cs = j.salas && j.salas.campanhas; const nv = j.jogador.nivel | 0;
    const tpl = id => { const t = cs && cs.template ? cs.template(id) : null; return t && (+t.Types || 0) === 0 && (+t.SonTypes || 0) === 0 && (+t.Capacity || 0) > 1 ? t : null; };
    if (escolha && escolha !== 'auto') { const t = tpl(+escolha); if (!t) throw new Error('mapa multiplayer ' + escolha + ' não existe neste servidor'); if ((+t.MinLevel || 0) > nv) throw new Error(t.CampaignName + ' pede nível ' + t.MinLevel); return t; }
    // automático: o mais fácil liberado no seu nível (menor poder recomendado) — a missão só pede passar 1 vez
    const l = listaMapasMulti().map(([id]) => tpl(id)).filter(t => t && (+t.MinLevel || 0) <= nv);
    l.sort((a, b) => (+a.NeedFightPower || 0) - (+b.NeedFightPower || 0));
    if (!l.length) throw new Error('nenhum mapa multiplayer liberado no seu nível');
    return l[0];
  }
  async function etapaMultiplayer(c, ativo, chaveMapa = 'multiMapa', repetir = false) {
    let j = c.jogo; const sl = j.salas;
    if (!repetir && tarefaFeita(j, 5)) throw new JaFeito();
    if ((sl.multiCopyMaxCount | 0) > 0 && (sl.multiCopyCount | 0) <= 0) throw new Error('sem entradas de multiplayer hoje');
    const tpl = mapaMulti(j, cc(j.jogador.id, chaveMapa)); const id = +tpl.CampaignId;
    const fim = Date.now() + 25 * 60000;
    // dentro da campanha o jogo usa o id do MAPA (ex.: 2091, 2092), não o da campanha (9000)
    const campDoMapa = cz => { try { const t = sl.campanhas.templateDoMapa(cz.mapaId, j.dados); return t ? +t.CampaignId : 0; } catch (_) { return 0; } };
    let falhasSala = 0, ultAlvo = null, ultVisita = 0, ultMapa = 0, iniciei = false, entrou = false, terminou = false, cartaPedida = false, semAlvoDesde = 0, ocupadoDesde = 0, posAntes = '', posDesde = Date.now();
    while (ativo() && Date.now() < fim) {
      const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
      const cn = cena(j);
      if (cn === 'batalha') { status(c, 'Multiplayer: em combate'); await esperaCena(j, ['campanha', 'castelo', 'ceu', 'sala'], 300000); continue; }
      if (cn === 'campanha') {
        const cz = j.cena;
        // espera o mapa terminar de carregar antes de qualquer coisa (mandar comando no meio da carga trava o personagem)
        if (!cz.carregado || cz.transferindo || !cz.proprio) { status(c, 'Multiplayer: carregando o mapa…'); await dorme(1000); continue; }
        if (!entrou) {
          // só sai se tiver CERTEZA de que é outra campanha (id conhecido e diferente); na dúvida, segue
          const daSala = sl.sala && (sl.sala.campaignId | 0), doMapa = campDoMapa(cz);
          if (daSala !== id && doMapa && doMapa !== id) { status(c, 'Multiplayer: saindo de outra campanha'); try { sl.sairCampanha(); } catch (_) {} await dorme(4000); await irCastelo(j); continue; }
        }
        entrou = true;
        // fim: baú de cartas do último chefão — escolhe a 1ª carta (grátis) pelo clique do próprio jogo; ele fecha e volta à sala
        const bau = j._bauCampanha && j._bauCampanha.frame;
        if (bau && !bau.destroyed) {
          terminou = true;
          if (!cartaPedida && bau._itens && bau._itens.length && bau._itens[0].buttonMode) { cartaPedida = true; try { bau._clique(bau._itens[0]); } catch (_) {} }
          status(c, 'Multiplayer: último chefão derrotado — pegando o baú'); await dorme(1500); continue;
        }
        const ad = cz._autoDirigir; const eu = cz.proprio;
        if (!ad || !eu || !cz.carregado || cz.transferindo) { await dorme(1000); continue; }
        const chefes = (cz.nos || []).filter(x => x.tipo === 41);
        if (chefes.length && chefes.every(x => x.state === 8)) { terminou = true; status(c, 'Multiplayer: chefão final derrotado'); await dorme(1500); continue; }
        if (ad.botao && ad.botao.visible && ad.st.feat === 1) {
          // se um dia o servidor liberar o auto-dirigir, usa o botão do próprio jogo
          if ((ad.st.on !== 1 || ad.pausa) && Date.now() - ultVisita > 4000) { ad._clique(); ultVisita = Date.now(); }
          status(c, 'Multiplayer: ' + tpl.CampaignName + ' — auto-dirigir do jogo'); await dorme(1500); continue;
        }
        // auto-dirigir desligado no servidor: mesma escolha de alvo do jogo (monstros → portal aberto → chefão), clicando nós
        // onde cheguei neste mapa: o jogo usa isso para saber qual portal é a SAÍDA (só grava quando o auto-dirigir dele roda)
        if (ultMapa !== (cz.mapaId | 0) && eu.pronto !== false) { const viuChegar = ultMapa || iniciei; ultMapa = cz.mapaId | 0; if (viuChegar) ad._nascer = { mapa: ultMapa, x: eu.x, y: eu.y }; }
        const vivo = eu.estado !== 1 && eu.estado !== 3;
        // "ocupado" (janela aberta por cima, diálogo de NPC, alvo de baú preso): o jogo não deixa andar — antes o bot
        // ficava parado aqui sem avisar. Depois de alguns segundos, fecha o que estiver atrapalhando.
        const ocupado = vivo && eu.parado && ad._ocupado();
        if (ocupado) {
          if (!ocupadoDesde) ocupadoDesde = Date.now();
          const camada = j.fabrica && j.fabrica.camadaJanelas; const abertas = [];
          if (camada && camada.numChildren) for (let k = 0; k < camada.numChildren; k++) { const w = camada.getChildAt(k); if (w && w.visible) abertas.push(w); }
          const nomes = abertas.map(w => (w.titleText || (w.constructor && w.constructor.name) || 'janela')).join(', ');
          status(c, `Multiplayer: esperando — ${cz.janelaDialogo ? 'diálogo aberto' : cz._coleta ? 'coletando' : cz.bauAlvo ? 'indo a um baú' : 'janela aberta: ' + nomes}`);
          if (Date.now() - ocupadoDesde > 6000) {
            ocupadoDesde = Date.now();
            try { if (cz.janelaDialogo && !cz.janelaDialogo.destroyed) cz.janelaDialogo.fechar ? cz.janelaDialogo.fechar() : cz.janelaDialogo.destroy(true); } catch (_) {}
            try { if (cz.bauAlvo) cz.bauAlvo = null; } catch (_) {}
            for (const w of abertas) { try { if (typeof w.dispose === 'function') w.dispose(); else if (typeof w.close === 'function') w.close(); else w.visible = false; } catch (_) {} }
            console.info('[painelLR] multiplayer: fechei o que travava o mapa', nomes);
          }
          await dorme(1000); continue;
        }
        ocupadoDesde = 0;
        // parado no mesmo lugar sem andar por muito tempo, com alvo: tenta de novo e, se não sair, usa o outro portal / próximo alvo
        if (vivo && eu.parado) {
          const pos = Math.round(eu.x) + ',' + Math.round(eu.y);
          if (pos !== posAntes) { posAntes = pos; posDesde = Date.now(); }
          else if (Date.now() - posDesde > 25000) { posDesde = Date.now(); ultAlvo = null; ultVisita = 0; try { cz.noSelecionado = null; } catch (_) {} console.info('[painelLR] multiplayer: parado há 25 s, repetindo o alvo'); }
        }
        if (vivo && eu.parado && !ad._ocupado()) {
          let alvo = ad._alvo();
          if (!alvo) {
            // dois portais abertos e sem saber de onde vim: a entrada é o de número menor ("…01"); vai no outro mais perto
            const portais = (cz.nos || []).filter(x => [62, 63, 171].includes(x.tipo) && x.state === 1).sort((a, b) => b.id - a.id);
            if (portais.length > 1) { const sem = portais.slice(0, -1); sem.sort((a, b) => Math.hypot(eu.x - a.x, eu.y - a.y) - Math.hypot(eu.x - b.x, eu.y - b.y)); alvo = sem[0]; }
          }
          if (!alvo) { if (!semAlvoDesde) semAlvoDesde = Date.now(); status(c, 'Multiplayer: esperando (sem alvo no mapa ' + cz.mapaId + ')'); }
          else {
            semAlvoDesde = 0;
            const repetido = alvo === ultAlvo && Date.now() - ultVisita < (cz.noSelecionado === alvo && cz._noNoAlcance() ? 10000 : 3000);
            if (!repetido) { ultAlvo = alvo; ultVisita = Date.now(); cz.visitarNo(alvo); }
            const tipo = [62, 63, 171].includes(alvo.tipo) ? 'portal' : alvo.tipo === 41 ? 'chefão' : 'monstro';
            status(c, `Multiplayer: ${tpl.CampaignName} · mapa ${cz.mapaId} — indo ao ${tipo}`);
          }
        }
        await dorme(1200); continue;
      }
      if (terminou || (entrou && cn !== 'campanha')) {
        // voltou para a sala depois do baú (ou foi tirado do mapa)
        await dorme(1500); try { if (cena(j) === 'sala') { sl.sair(); await dorme(1500); } } catch (_) {} await irCastelo(j);
        if (terminou) { if (!repetir) placar(c).v++; status(c, 'Multiplayer: concluído ✔'); return; }
        throw new Error('saiu do mapa antes do chefão final');
      }
      if (cn === 'sala' && sl.sala && sl.sala.roomType === 0) {
        if ((sl.sala.campaignId | 0) !== id) { status(c, 'Multiplayer: escolhendo ' + tpl.CampaignName); sl.escolherMasmorra(sl.sala.id, +tpl.DungeonId | 0, id); await dorme(2000); continue; }
        status(c, 'Multiplayer: iniciando ' + tpl.CampaignName);
        sl.iniciar(id, false); iniciei = true;
        if (await esperaCena(j, 'campanha', 30000)) { await dorme(3000); continue; }
        { if (++falhasSala >= 3) { await irCastelo(j); throw new Error('o servidor não iniciou o mapa (sem entradas ou poder baixo?)'); } await dorme(3000); }
        continue;
      }
      if (cn === 'sala') { try { sl.sair(); } catch (_) {} await dorme(2000); continue; }
      if (cn !== 'castelo') { status(c, 'Multiplayer: voltando ao castelo'); await irCastelo(j); await dorme(2000); if (cena(j) !== 'castelo') { await dorme(3000); continue; } }
      status(c, 'Multiplayer: criando sala');
      sl.pedirLista(0); await dorme(800); sl.criarSala(0);
      if (!await esperaCena(j, 'sala', 15000)) { if (++falhasSala >= 3) throw new Error('não conseguiu criar a sala do Portal dos Heróis'); await dorme(4000); }
      await dorme(1500);
    }
    if (Date.now() >= fim) { try { if (cena(j) === 'campanha') sl.sairCampanha(); } catch (_) {} await dorme(2000); await irCastelo(j); throw new Error('passou de 25 min sem concluir'); }
  }
  async function loopFazenda(c, ativo) {
    try { await etapaFazenda(c); } catch (e) { status(c, 'Fazenda: ' + (e.message || e)); return; }
    if (ativo()) marcarHoje(c, 'fazenda');
  }
  async function loopMultiplayer(c, ativo) {
    let feitas = 0;
    while (ativo()) {
      const j = c.jogo = (await pegarJogo(c.frame).catch(() => null)) || c.jogo;
      const meta = Math.max(0, +cc(c, 'multiVezes') || 0), sl = j.salas;
      if (meta && feitas >= meta) { status(c, `Multiplayer: ${feitas} mapa(s) feito(s) ✔`); return; }
      if (!sl) { await dorme(3000); continue; }
      if ((sl.multiCopyMaxCount | 0) > 0 && (sl.multiCopyCount | 0) <= 0) { status(c, `Multiplayer: sem entradas hoje (${feitas} feito(s) agora)`); return; }
      try { await etapaMultiplayer(c, ativo, 'multiRepetirMapa', true); feitas++; placar(c).v = feitas; }
      catch (e) { status(c, 'Multiplayer: ' + (e.message || e)); return; }
      await dorme(3000);
    }
    status(c, 'Parado');
  }

  // =====================================================================
  // Campo de Batalha (mapas 4000–4499: time azul × vermelho, até 15 cada, uma base em cada ponta).
  // Vai até a porta da base inimiga e ataca quem aparecer (o mesmo clique no inimigo do jogo: ele persegue
  // e pede a luta quando chega perto). Porta vazia por alguns segundos → procura inimigos pelo mapa.
  // Morreu → o jogo renasce na nossa base (~15 s) e a gente volta. Conta lutas e partidas (V/D).
  // =====================================================================
  const CAMPO_CHAVE = 'painelLR_campo';
  let histCampo = (() => { try { return JSON.parse(localStorage[CAMPO_CHAVE] || '[]'); } catch (_) { return []; } })();
  const salvarCampo = () => { try { if (histCampo.length > 2000) histCampo = histCampo.slice(-2000); localStorage[CAMPO_CHAVE] = JSON.stringify(histCampo); } catch (_) {} };
  // 4701 = Pico de Gelo e Fogo (fogo embaixo à esquerda × gelo em cima à direita); 4000–4499 = campos antigos
  const ehCampo = id => { id = id | 0; return id === 4701 || (id >= 4000 && id < 4500 && id !== 4401 && !(id >= 4301 && id <= 4303)); };
  const baseDoTime = (cz, time) => (cz.nos || []).find(n => (n.tipo | 0) === 40 && (n.param1 | 0) === time && n.posX != null) || null;
  const mortoCampo = s => s === 1 || s === 3 || s === 7;
  const posAtor = a => [a.lx != null ? a.lx : a.x, a.ly != null ? a.ly : a.y];
  const distP = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  function anotarCampo(rec) { histCampo.push(rec); salvarCampo(); if (secao === 'campo') desenharSecao(); }
  // registra as lutas e o resultado das partidas do Campo, rodando a automação ou não
  setInterval(() => {
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !j.socket) continue;
        const cn = j.cena; const nome = cena(j);
        if (nome === 'campanha' && cn && ehCampo(cn.mapaId)) { j.__lrCampoEm = Date.now(); if (cn.evento && cn.evento.meuTime) j.__lrCampoTime = cn.evento.meuTime | 0; }
        // resultado da partida: 4254 (oneTeamId = time vencedor, igual ao "vitória" da janela do jogo)
        if (j.__lrCampoSock !== j.socket) {
          j.__lrCampoSock = j.socket;
          j.socket.ao(4254, pk => {
            try {
              const venc = pk.msg.int(1) | 0; const meu = j.__lrCampoTime | 0; if (!venc || !meu) return;
              if (Date.now() - (j.__lrCampoFim || 0) < 120000) return;   // o servidor pode mandar de novo
              j.__lrCampoFim = Date.now();
              anotarCampo({ t: Date.now(), k: 'partida', contaId: j.jogador.id, conta: j.jogador.apelido, r: venc === meu ? 'v' : 'd' });
            } catch (_) {}
          });
        }
        // luta: a tela de batalha abriu logo depois de estar no mapa do Campo, contra jogador
        if (nome !== 'batalha') j.__lrCampoBat = false;
        if (nome === 'batalha' && cn && !j.__lrCampoBat && Date.now() - (j.__lrCampoEm || 0) < 4000) {
          const prep = cn.prep || (cn.modelo && cn.modelo.prep); if (!prep) continue;
          j.__lrCampoBat = true;
          const lado = (cn.modelo && cn.modelo.selfSide) || prep.side || 1;
          const ops = (prep.heros || []).filter(h => h && h.side !== lado && h.userId && h.nickName);
          if (!ops.length) continue;   // torre/monstro do mapa: não conta
          const rec = { t: Date.now(), k: 'luta', contaId: j.jogador.id, conta: j.jogador.apelido, r: null, op: [...new Set(ops.map(h => h.nickName))].slice(0, 3) }; const t0 = Date.now();
          const off = j.socket.ao(4103, pk => {
            try { rec.r = pk.msg.int(1) === 2 ? 'd' : 'v'; } catch (_) { rec.r = '?'; } rec.dur = Math.round((Date.now() - t0) / 1000); rec.m = marcaLuta(cn);
            try { off && off(); } catch (_) {}
            anotarCampo(rec);
          });
        }
      } catch (_) {}
    }
  }, 700);
  // ponto na frente da porta da base inimiga. Fontes, nesta ordem: prédios do time inimigo no mapa (param1 = time),
  // onde os inimigos nascem/estavam antes de abrir, e o lado oposto do mapa ao nosso nascimento.
  function portaInimiga(cz, ctx, inim) {
    if (ctx.porta && Date.now() - ctx.portaT < 20000) return ctx.porta;
    const S = ctx.spawn; let E = null, fonte = '', afasta = 80;
    // base de cada time = nó tipo 40 (ponto de renascer). A porta fica ~1000 px da base inimiga, no caminho da nossa
    // (no Gelo e Fogo é a saída da escada da base de gelo/fogo, onde os dois times se encontram)
    const bi = inim ? baseDoTime(cz, inim) : null;
    const nos = !bi && S && inim ? (cz.nos || []).filter(n => (n.param1 | 0) === inim && n.posX != null && !(n.state === 0 || n.state === 8 || n.state === 9)) : [];
    if (bi && S) { E = [bi.posX * 20 + 10, bi.posY * 20 + 10]; fonte = 'base inimiga'; afasta = Math.min(1000, distP(E, S) * 0.4); }
    else if (nos.length) {
      nos.sort((a, b) => distP([a.posX * 20, a.posY * 20], S) - distP([b.posX * 20, b.posY * 20], S));
      E = [nos[0].posX * 20 + 10, nos[0].posY * 20 + 10]; fonte = 'prédio inimigo ' + nos[0].id;
    } else if (ctx.inimSpawn.length) {
      E = [0, 1].map(i => ctx.inimSpawn.reduce((s, p) => s + p[i], 0) / ctx.inimSpawn.length); fonte = 'onde o inimigo nasce';
    } else if (S && cz.mapa && cz.mapa.largura) {
      E = [cz.mapa.largura - S[0], cz.mapa.altura - S[1]]; fonte = 'lado oposto do mapa';
    }
    if (!E) return null;
    const d = S ? distP(E, S) : 0; const u = d ? [(S[0] - E[0]) / d, (S[1] - E[1]) / d] : [0, 0];
    ctx.porta = { x: E[0] + u[0] * afasta, y: E[1] + u[1] * afasta, E, fonte, base: !!bi }; ctx.portaT = Date.now();
    return ctx.porta;
  }
  // anda até o ponto; sem caminho, tenta pontos um pouco mais para o lado da nossa base
  function andarCampo(cz, x, y, S) {
    for (let k = 0; k < 10; k++) {
      const px = S ? x + (S[0] - x) * k / 12 : x, py = S ? y + (S[1] - y) * k / 12 : y;
      let r = 'nada'; try { r = cz.perseguirAte(Math.trunc(px), Math.trunc(py)); } catch (_) {}
      if (r !== 'nada') return r;
    }
    return 'nada';
  }
  function passoCampo(c, j, cz, ctx) {
    const ev = cz.evento, eu = cz.proprio, agora = Date.now();
    const meu = ev.meuTime | 0, inim = meu === 1 ? 2 : meu === 2 ? 1 : 0;
    const timeNome = meu === 1 ? 'azul' : meu === 2 ? 'vermelho' : '?';
    const todos = [...ev.exercitos.porUser.values()].filter(a => a && a !== eu && !a.destroyed && a.ficha);
    const inimigos = todos.filter(a => !a.ehAmigo && a.ficha.online !== false && a.visible !== false);
    // aprende onde o inimigo nasce: antes de abrir todos estão na base; e quem acabou de renascer também
    for (const a of inimigos) {
      const m = mortoCampo(a.estado | 0);
      if ((a.__lrMorto && !m) || (ev.openTime > 0 && ev.openTime < 1800 && !ctx.viuAbertura.has(a.ficha.playerId))) {
        ctx.viuAbertura.add(a.ficha.playerId); ctx.inimSpawn.push(posAtor(a)); if (ctx.inimSpawn.length > 30) ctx.inimSpawn.shift();
      }
      a.__lrMorto = m;
    }
    const placarHoje = () => { const ini = hojeIni(); const l = histCampo.filter(x => x.k === 'luta' && x.contaId === c.id && x.t >= ini); return `${l.filter(x => x.r === 'v').length}V · ${l.filter(x => x.r === 'd').length}D`; };
    const st = t => status(c, `Campo (${timeNome}) · ${placarHoje()} — ${t}`);
    if (mortoCampo(eu.estado | 0)) {
      ctx.morto = true; ctx.naPortaDesde = 0; ctx.ronda = null;
      const resta = Math.max(0, Math.round(((eu.riverTime | 0) - (eu.riverInicio ? agora - eu.riverInicio : 0)) / 1000));
      return st(`morreu, renascendo na base${resta ? ' em ' + resta + ' s' : ''}…`);
    }
    if (ctx.morto) { ctx.morto = false; ctx.ultMov = 0; }
    if (!ctx.spawn) { const bm = baseDoTime(cz, meu); ctx.spawn = bm ? [bm.posX * 20 + 10, bm.posY * 20 + 10] : posAtor(eu); }   // nossa base (ou onde nascemos)
    if (ev.openTime > 0 && ev.openTime < 1800) return st(`esperando a partida abrir (${Math.ceil(ev.openTime)} s)`);
    if (eu.lutando) return st('em combate');
    const pe = posAtor(eu);
    // o jogo larga o alvo quando chega perto e pede a luta. Se a luta não abre em ~2,5 s, o servidor recusou
    // (ex.: "Já está em combate" — o jogo nem sempre mostra o inimigo como em combate): ignora esse e vai em outro
    if (ctx.alvoId && !(ev.alvo && !ev.alvo.destroyed)) {
      if (!ctx.pediuT) ctx.pediuT = agora;
      if (agora - ctx.pediuT > 2500) { ctx.ignorar.set(ctx.alvoId, agora + 45000); ctx.alvoId = 0; ctx.pediuT = 0; }
      else return st('pediu a luta, esperando abrir…');
    }
    // já perseguindo alguém (clique do jogo): se a luta não começa, larga e ignora esse um tempo (pode estar protegido)
    if (ev.alvo && !ev.alvo.destroyed) {
      const a = ev.alvo;
      if (a.lutando && !mortoCampo(a.estado | 0)) { try { ev._destravar(); } catch (_) {} }   // entrou em combate com outro: larga e vai em outro livre
      else if (agora - ctx.alvoT > 15000 || mortoCampo(a.estado | 0)) { ctx.ignorar.set(a.ficha.playerId, agora + 30000); try { ev._destravar(); } catch (_) {} }
      else return st(`atacando ${a.ficha.nickName || 'inimigo'}`);
    }
    const portaB = ctx.porta && ctx.porta.base ? ctx.porta : null;
    const naBaseInimiga = a => portaB && distP(posAtor(a), portaB.E) < 600;   // dentro da base deles: não dá para atacar
    const disponivel = a => !mortoCampo(a.estado | 0) && !naBaseInimiga(a) && !((ctx.ignorar.get(a.ficha.playerId) || 0) > agora);
    const livres = inimigos.filter(a => disponivel(a) && !a.lutando);   // quem já está em combate é ignorado: a luta dele costuma passar de 30 s
    const maisPerto = l => l.slice().sort((a, b) => distP(posAtor(a), pe) - distP(posAtor(b), pe))[0];
    const porta = portaInimiga(cz, ctx, inim); const P = porta ? [porta.x, porta.y] : null;
    const naPorta = P && distP(pe, P) <= 80;
    const ve = cc(c, 'campoEspera'); const espera = Math.max(0, ve === '' || ve == null || isNaN(+ve) ? 3 : +ve) * 1000;
    if (naPorta) { if (!ctx.naPortaDesde) ctx.naPortaDesde = agora; } else if (!ctx.ronda) ctx.naPortaDesde = 0;
    let alvo = null;
    const pertoDeMim = livres.filter(a => distP(posAtor(a), pe) <= 320);
    const pertoDaPorta = P ? livres.filter(a => distP(posAtor(a), P) <= 420) : [];
    const procurar = !P || ctx.ronda || (naPorta && agora - ctx.naPortaDesde > espera);   // porta vazia: procura pelo mapa
    if (pertoDeMim.length) alvo = maisPerto(pertoDeMim);
    else if (pertoDaPorta.length) alvo = maisPerto(pertoDaPorta);
    else if (procurar && livres.length) alvo = maisPerto(livres);
    if (alvo) {
      let ok = false; try { ok = ev._clicouExercito(alvo); } catch (_) {}
      if (ok) { ctx.alvoT = agora; ctx.alvoId = alvo.ficha.playerId; ctx.pediuT = 0; ctx.ronda = null; return st(`indo atacar ${alvo.ficha.nickName || 'inimigo'}`); }
      ctx.ignorar.set(alvo.ficha.playerId, agora + 5000);
    }
    const mover = (x, y) => { if (eu.parado || agora - ctx.ultMov > 4000) { ctx.ultMov = agora; return andarCampo(cz, x, y, ctx.spawn); } return 'anda'; };
    // ronda: porta ficou vazia e ninguém à vista — anda por pontos do mapa e depois volta à porta
    if (ctx.ronda) {
      const R = ctx.ronda;
      if (distP(pe, R.p) <= 60 || agora - R.t0 > 25000 || mover(R.p[0], R.p[1]) === 'nada') { ctx.ronda = null; ctx.naPortaDesde = 0; }
      return st('procurando inimigos pelo mapa');
    }
    if (P && !naPorta) {
      const r = mover(P[0], P[1]);
      if (r === 'nada' && !ctx.semCaminho) { ctx.semCaminho = agora; }
      if (r === 'nada' && agora - ctx.semCaminho > 8000) { ctx.porta = null; ctx.semCaminho = 0; ctx.ronda = rondaNova(cz, ctx); }
      return st(`indo para a porta da base inimiga (${porta.fonte})`);
    }
    ctx.semCaminho = 0;
    if (!P || agora - ctx.naPortaDesde > espera) { ctx.ronda = rondaNova(cz, ctx); return st('ninguém na porta — procurando pelo mapa'); }
    return st('na porta da base inimiga, esperando inimigos');
  }
  function rondaNova(cz, ctx) {
    const W = (cz.mapa && cz.mapa.largura) || 2000, H = (cz.mapa && cz.mapa.altura) || 1200;
    // pontos entre as duas bases (meio do mapa e laterais) e alguns ao acaso
    const S = ctx.spawn || [W / 2, H / 2], E = ctx.porta ? ctx.porta.E : [W - S[0], H - S[1]];
    const meio = [(S[0] + E[0]) / 2, (S[1] + E[1]) / 2];
    const cand = [meio, [meio[0], H * 0.25], [meio[0], H * 0.75], [E[0], E[1]], [Math.random() * W, Math.random() * H], [Math.random() * W, Math.random() * H]];
    ctx.rondaI = ((ctx.rondaI | 0) + 1) % cand.length;
    return { p: cand[ctx.rondaI].map(Math.trunc), t0: Date.now() };
  }
  // horários do Pico de Gelo e Fogo (hora do servidor): abre na hora cheia e fica 30 min
  const CAMPO_HORAS = [1, 2, 6, 7, 13, 15, 17, 18, 19, 20];
  function janelaCampo(j) {
    const d = new Date((j && j.jogador && +j.jogador.horaServidor) || Date.now());
    const aberto = CAMPO_HORAS.includes(d.getHours()) && d.getMinutes() < 30;
    let prox = null;
    for (let k = 0; k < 48 && !prox; k++) { const t = new Date(d); t.setMinutes(0, 0, 0); t.setHours(d.getHours() + k); if (CAMPO_HORAS.includes(t.getHours()) && t > d) prox = t; }
    return { aberto, prox, faltaMin: prox ? Math.ceil((prox - d) / 60000) : 0 };
  }
  // "Já atingiu o limite de lucro de hoje… tem certeza que deseja entrar?" → Confirmar (o mesmo que clicar no botão)
  function confirmarEntradaSemGanhos(j) {
    if (j.__lrAlertaCampo) return;
    const orig = j.alerta; if (typeof orig !== 'function') return;
    j.__lrAlertaCampo = true;
    j.alerta = function (titulo, texto, cb, ...resto) {
      try {
        const aviso = j.fabrica && j.fabrica.texto && j.fabrica.texto('pvpselectFrame.enterwarTip');
        const t = String(texto || ''); const ehAviso = (aviso && t === aviso) || (/limite/i.test(t) && /deseja entrar/i.test(t));
        if (j.__lrCampoAuto && typeof cb === 'function' && ehAviso) { setTimeout(() => { try { cb(true); } catch (_) {} }, 300); return null; }
      } catch (_) {}
      return orig.call(this, titulo, texto, cb, ...resto);
    };
  }
  async function loopCampo(c, ativo) {
    let j = c.jogo; let pediu = 0, fimVisto = 0;
    const novoCtx = () => ({ spawn: null, inimSpawn: [], viuAbertura: new Set(), ignorar: new Map(), porta: null, portaT: 0, naPortaDesde: 0, ronda: null, ultMov: 0, alvoT: 0, morto: false, semCaminho: 0 });
    let ctx = novoCtx(), mapaAtual = 0;
    const sessao = { ini: Date.now(), fama0: j && j.jogador ? j.jogador.fama | 0 : 0, conta: c.nome, contaId: c.id };
    window.__lrCampoInfo = window.__lrCampoInfo || {};
    try {
    while (ativo()) {
      const novo = await pegarJogo(c.frame).catch(() => null); if (novo && novo !== j) j = c.jogo = novo;
      const nome = cena(j); const cz = j.cena;
      if (nome === 'batalha') { ctx.alvoId = 0; ctx.pediuT = 0; status(c, 'Campo de Batalha: em combate'); await esperaCena(j, ['campanha', 'castelo', 'ceu', 'sala', 'cidade'], 300000); continue; }
      if (nome === 'campanha' && cz && ehCampo(cz.mapaId)) {
        if (!cz.carregado || cz.transferindo || !cz.proprio || !cz.evento || !cz.evento.exercitos) { status(c, 'Campo de Batalha: carregando o mapa…'); await dorme(800); continue; }
        if (mapaAtual !== cz) { mapaAtual = cz; ctx = novoCtx(); }
        try { passoCampo(c, j, cz, ctx); } catch (e) { console.warn('[painelLR] campo', e); }
        window.__lrCampoInfo[c.nome || c.id] = { time: cz.evento.meuTime, nascimento: ctx.spawn, porta: ctx.porta, nosDoMapa: (cz.nos || []).map(n => [n.id, n.tipo, n.param1, n.posX, n.posY, n.state]) };
        await dorme(500); continue;
      }
      // fora do mapa do Campo
      if (j.__lrCampoFim && j.__lrCampoFim !== fimVisto) {
        fimVisto = j.__lrCampoFim;
        if (cc(c, 'campoRepetir') === false) { status(c, 'Campo de Batalha: partida encerrada ✔'); return; }
      }
      // sem limite: acabadas as rodadas com ganhos, o próprio botão do jogo continua deixando entrar (sem custo)
      const n = j.jogador.warFieldCount | 0;
      if (nome === 'sala') { try { j.salas.sair(); } catch (_) {} await dorme(1500); continue; }
      const jan = janelaCampo(j);
      if (!jan.aberto) {
        const h = jan.prox ? String(jan.prox.getHours()).padStart(2, '0') + ':00' : '?';
        status(c, `Campo de Batalha: fechado — próxima abertura às ${h} (em ${jan.faltaMin >= 60 ? Math.floor(jan.faltaMin / 60) + 'h' + String(jan.faltaMin % 60).padStart(2, '0') : jan.faltaMin + ' min'})`);
        await dorme(15000); continue;
      }
      if (nome !== 'castelo') { status(c, 'Campo de Batalha: voltando ao castelo para entrar'); await irCastelo(j); await dorme(1500); continue; }
      { const rg = porConta.get(c.id); if (rg && rg.agenda && n <= 0 && cc(c, 'agCampoSemGanho') !== true) { status(c, 'Campo de Batalha: rodadas com ganhos de hoje concluídas ✔'); return; } }   // pela agenda, só com ganhos
      confirmarEntradaSemGanhos(j); j.__lrCampoAuto = true;
      if (Date.now() - pediu > 20000) {
        pediu = Date.now();
        try { j.abrirJanela('warfield', 4701); } catch (e) { console.warn('[painelLR] campo: entrar', e); }   // o mesmo pedido do botão "Entrar" do Pico de Gelo e Fogo
        status(c, `Campo de Batalha: pedindo para entrar${n > 0 ? ` (${n} rodada(s) com ganhos)` : ' (rodadas com ganhos acabaram — entra sem ganhos)'} — só abre no horário do evento`);
        if (await esperaCena(j, 'campanha', 15000)) continue;
      }
      await dorme(1500);
    }
    } finally {
      try { if (j) j.__lrCampoAuto = false; } catch (_) {}
      try {
        // relatório da sessão: lutas e partidas deste período + fama ganha
        const l = histCampo.filter(x => x.contaId === c.id && x.t >= sessao.ini);
        const r = { ...sessao, fim: Date.now(), v: l.filter(x => x.k === 'luta' && x.r === 'v').length, d: l.filter(x => x.k === 'luta' && x.r === 'd').length,
          pv: l.filter(x => x.k === 'partida' && x.r === 'v').length, pd: l.filter(x => x.k === 'partida' && x.r === 'd').length,
          fama: Math.max(0, ((c.jogo && c.jogo.jogador && c.jogo.jogador.fama) | 0) - sessao.fama0) };
        if (r.v + r.d + r.pv + r.pd > 0) {
          localStorage['painelLR_campoSessao_' + c.id] = JSON.stringify(r);
          toast(`Campo de Batalha · ${c.nome}: ${r.v}V ${r.d}D nas lutas, ${r.pv}V ${r.pd}D nas partidas, +${r.fama.toLocaleString('pt-BR')} de fama`);
          if (secao === 'campo') desenharSecao();
        }
      } catch (_) {}
    }
    status(c, 'Parado');
  }
  function blocoCampo() {
    const ini = hojeIni(), sem = Date.now() - 7 * 864e5;
    const contasH = [...new Map(histCampo.map(x => [x.contaId, x.conta])).entries()];
    const est = (id, k, desde) => (() => { const l = histCampo.filter(x => x.contaId === id && x.k === k && x.t >= desde); const v = l.filter(x => x.r === 'v').length, d = l.filter(x => x.r === 'd').length; return { v, d, n: v + d, taxa: v + d ? Math.round(v * 100 / (v + d)) : null }; })();
    const celula = e => `<div style="text-align:center"><div style="font-size:18px;font-weight:800">${e.n}</div>${linhaTaxa(e)}</div>`;
    const extras = id => {
      const l = histCampo.filter(x => x.contaId === id && x.k === 'luta' && (x.r === 'v' || x.r === 'd')).sort((a, b) => a.t - b.t);
      let seq = 0; for (let i = l.length - 1; i >= 0 && l[i].r === 'v'; i--) seq++;
      let melhor = 0, cur = 0; for (const x of l.filter(x => x.t >= ini)) { cur = x.r === 'v' ? cur + 1 : 0; melhor = Math.max(melhor, cur); }
      const dur = l.filter(x => x.t >= ini && x.dur > 0).map(x => x.dur); const media = dur.length ? Math.round(dur.reduce((a, b) => a + b, 0) / dur.length) : 0;
      let ses = null; try { ses = JSON.parse(localStorage['painelLR_campoSessao_' + id] || 'null'); } catch (_) {}
      const min = ms => { const m = Math.round(ms / 60000); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min'; };
      return `<div style="display:flex;gap:14px;flex-wrap:wrap;margin-top:8px;font-size:13px"><span>🔥 sequência: <b>${seq}</b></span><span>🏆 melhor hoje: <b>${melhor}</b></span><span>⏱ média por luta: <b>${media ? media + ' s' : '—'}</b></span></div>`
        + (ses ? `<div style="margin-top:8px;padding:8px 10px;background:#0f1117;border-radius:8px;font-size:13px"><small style="color:var(--mut)">Última sessão · ${new Date(ses.ini).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} (${min(ses.fim - ses.ini)})</small><br>Lutas <b>${ses.v}V · ${ses.d}D</b> · Partidas <b>${ses.pv}V · ${ses.pd}D</b> · Fama <b style="color:#f6c75e">+${(ses.fama || 0).toLocaleString('pt-BR')}</b></div>` : '');
    };
    const resumo = contasH.map(([id, nome]) => `<div class="card"><b>${esc(nome)}</b>
        <div style="display:grid;grid-template-columns:70px 1fr 1fr;gap:6px 10px;align-items:center;margin-top:8px">
          <span></span><small style="text-align:center;color:var(--mut)">Lutas</small><small style="text-align:center;color:var(--mut)">Partidas</small>
          <small style="color:var(--mut)">Hoje</small>${celula(est(id, 'luta', ini))}${celula(est(id, 'partida', ini))}
          <small style="color:var(--mut)">7 dias</small>${celula(est(id, 'luta', sem))}${celula(est(id, 'partida', sem))}
        </div>${extras(id)}</div>`).join('');
    const ult = [...histCampo].sort((a, b) => b.t - a.t).slice(0, 25).map(x => {
      const cor = x.r === 'v' ? 'var(--ok)' : x.r === 'd' ? '#ff8a8f' : 'var(--mut)';
      return `<div class="mina"><i style="color:${cor};font-style:normal;font-weight:800">${x.r === 'v' ? 'V' : x.r === 'd' ? 'D' : '?'}</i><div><small style="color:var(--mut)">${new Date(x.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${x.k === 'partida' ? '<b>Partida</b>' : 'Luta'} · ${esc(x.conta)}</small>${x.op && x.op.length ? '<br>' + x.op.map(esc).join(', ') : ''}</div></div>`;
    }).join('');
    return barraConta() + `<div class="card"><h3>Como joga</h3>
      <div class="campo"><div>Segundos na porta antes de procurar pelo mapa${marca('campoEspera')}<br><small style="color:var(--mut)">se ninguém aparecer na porta da base inimiga nesse tempo, sai caçando pelo mapa e depois volta</small></div><input data-c="campoEspera" type="number" min="0" max="120" value="${vc('campoEspera') ?? 3}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>
      ${sw('campoRepetir', 'Entrar de novo quando a partida acabar', 'enquanto o evento estiver aberto, mesmo depois das rodadas com ganhos')}</div>
      ${blocoFama()}<div class="rot">Vitórias e derrotas</div>${resumo || '<div class="vazio">Nada registrado ainda — conta a partir da próxima luta no Campo de Batalha.</div>'}
      ${ult ? `<div class="rot">Últimos resultados</div>${ult}<div class="linha" style="margin-top:8px"><button class="btn sec" data-limparcampo>Apagar histórico do Campo</button></div>` : ''}`;
  }
  // Labirinto e Abismo: varredura (sweepType 2) até o último andar + acelerar (payType 2 = vinculados)
  async function etapaTorre(c, indice) {
    const j = c.jogo; const mop = await modMopup(j, c.frame);
    const ti = j.torre.info(indice);
    const alvo = ti.maxIndex | 0; if (!alvo) throw new Error('torre indisponível');
    let st = 0;
    for (let tent = 0; tent < 2; tent++) {
      const r = j.socket.esperar(4425, 10000).catch(() => null);
      mop.enviarVarredura(j, 2, 1, ti.campaignId, 0, alvo, j.mopup.isDoubleProfit | 0);
      const pk = await r; st = pk ? pk.msg.int(2) : 0;
      if (st !== 14) break;
      // 14: o servidor ainda está fechando a varredura anterior (Labirinto → Abismo em seguida); espera e tenta de novo
      status(c, 'Diárias → esperando a varredura anterior terminar…'); await dorme(3000);
    }
    if (st === 13) throw new JaFeito('já feito hoje');
    if (st === 14) throw new Error('o jogo recusou a varredura (código 14: andar ainda não liberado para varrer?)');
    if (st !== 1) throw new Error('não iniciou (código ' + st + ')');
    await dorme(500);
    mop.enviarVarredura(j, 2, 2, 0, 0, 0, 1, false, false, 2);
    for (let t = 0; t < 30 && !j.mopup.mopupEnd; t++) await dorme(100);   // a varredura costuma acabar em seguida
    let t0 = Date.now();
    while (!j.mopup.mopupEnd && Date.now() - t0 < 120000) { mop.enviarVarredura(j, 2, 3); for (let t = 0; t < 25 && !j.mopup.mopupEnd; t++) await dorme(100); }
    mop.enviarVarredura(j, 2, 4); await dorme(1200);   // o servidor precisa fechar a varredura antes da próxima
    try { j._fecharJanela('mopup'); } catch (_) {}
  }


  // Caminho da Glória (gravado): 9624 op0 pedir dados → op8 tipo 0 → op1 lutar(dificuldade) → luta → op8 tipo 1
  async function etapaGloria(c) {
    const j = c.jogo; const g = j._caminhoGloria;
    g.requestData(1); await dorme(1500);
    g.opTag(0); await dorme(1000);
    const dif = (g.model && g.model.difficulty) || 2;
    g.fight(dif);
    if (!await esperaCena(j, 'batalha', 15000)) throw new Error('luta não começou');
    await esperaCena(j, ['castelo', 'ceu'], 300000);
    g.opTag(1); await dorme(1000);
  }
  // Fazenda: igual ao botão "Colher tudo" do jogo.
  // Própria: colhe a árvore, a plantação (15044 op 25) e o pasto (op 26).
  // Amigos: pede o estado de todos (8231) e só visita quem tem algo: regar a árvore ou colher o que está maduro.
  async function etapaFazenda(c) {
    const j = c.jogo; const E = j.Escritor; const s2 = j.socket; const eu = j.jogador.id;
    const fz = j.fazenda; const arv = j.arvore;
    // espera a resposta do servidor (o primeiro destes pacotes que chegar) em vez de um tempo fixo
    const resp = (ids, ms) => Promise.race(ids.map(id => s2.esperar(id, ms).catch(() => null)));
    const abrir = async id => { const r = resp([4386, 4387], 1500); s2.enviar(15044, new E().int(2, id).int(3, 0).fim()); await r; await dorme(120); };
    const colherTudo = async id => { const r = resp([4387, 4190, 4386], 1200); s2.enviar(15044, new E().int(2, id).int(3, 25).fim()); await r; await dorme(80); };
    const colherPasto = async id => { const r = resp([4387, 4190, 4386], 1200); s2.enviar(15044, new E().int(2, id).int(3, 26).fim()); await r; await dorme(80); };
    // minha fazenda
    await abrir(eu);
    try { if (arv && arv.atual && arv.atual.canPick && arv.colher) { arv.colher(0); await dorme(500); } } catch (_) {}
    await colherTudo(eu); await colherPasto(eu);
    // amigos
    // a mesma lista da janela da fazenda: amigos (relação 1) com nível 12 ou mais
    const soc = j.social; const lista = soc ? (soc.amigosRel1 || (Array.isArray(soc.listaAmigos) ? soc.listaAmigos : soc.amigos instanceof Map ? [...soc.amigos.values()] : [])) : [];
    const amigos = [...new Set(lista.filter(a => a && (a.relation === 1 || a.relation == null) && a.userId && a.userId !== eu && (a.grades == null || (a.grades | 0) >= 12)).map(a => a.userId))];
    if (!amigos.length) { status(c, 'Fazenda: sem amigos na lista'); return; }
    // estados de 11 em 11, como a janela do jogo pede (um pedido com todos de uma vez pode voltar pela metade)
    if (fz && fz.pedirEstadosAmigos) for (let i = 0; i < amigos.length; i += 11) { const r = resp([4190], 2500); fz.pedirEstadosAmigos(amigos.slice(i, i + 11)); await r; await dorme(80); status(c, `Fazenda: lendo amigos ${Math.min(i + 11, amigos.length)}/${amigos.length}`); }
    const est = id => (fz && fz.estados && fz.estados.get(id)) || null;
    const ajudar = cc(c, 'fazendaAjudar') !== false;
    const alvos = amigos.filter(id => { const e = est(id); return !e || e.canSteal || e.canGivePower || e.canPastureSteal || (ajudar && (e.canRevive || e.canWorm || e.canWeed)); });
    let n = 0, ajudas = 0, revividas = 0;
    // ajuda nas terras do amigo: a própria terra diz o que precisa (curOper, na numeração deste modelo: 6 reviver · 2 insetos · 3 ervas).
    // O servidor usa a numeração da janela da fazenda: reviver 8 · insetos 2 · ervas 3 (6 lá é "colher"!).
    const OPS = { 6: ['canRevive', 8], 2: ['canWorm', 2], 3: ['canWeed', 3] };
    async function ajudarTerras(id) {
      const f = fz.farms && fz.farms.get(id); if (!f || !f.listaTerras) return;
      for (const t of f.listaTerras) {
        let op; try { op = t.curOper; } catch (_) { continue; }
        const x = OPS[op]; if (!x) continue; const [flag, opServidor] = x; const e = est(id);
        if (e && !e[flag]) continue;
        const r = resp([4387, 4190], 1200); fz.operar(id, opServidor, t.pos); await r; await dorme(120); ajudas++;
        if (op === 6) revividas++;
      }
    }
    for (const id of alvos) {
      const e = est(id);
      // abre pela própria fazenda do jogo, para as terras do amigo ficarem guardadas (e dar para ver o que cada uma precisa)
      if (fz && fz.selecionar) { const r = resp([4387, 4386], 1500); try { fz.selecionar(id); } catch (_) {} await r; await dorme(150); } else await abrir(id);
      if (ajudar && (!e || e.canRevive || e.canWorm || e.canWeed)) await ajudarTerras(id);
      try { if ((!e || e.canGivePower) && arv && arv.regar) { const r = resp([4158], 1000); arv.regar(id); await r; await dorme(80); } } catch (_) {}
      if (!e || e.canSteal) await colherTudo(id);
      if (!e || e.canPastureSteal) await colherPasto(id);
      n++; status(c, `Fazenda: ${n}/${alvos.length} amigos com algo a fazer` + (ajudas ? ` · ${ajudas} ajuda(s), ${revividas} revivida(s)` : ''));
    }
    try { if (fz && fz.selecionar) fz.selecionar(eu); else await abrir(eu); } catch (_) {}
    status(c, `Fazenda concluída: ${amigos.length} amigo(s) na lista, ${n} com algo a fazer` + (ajudas ? ` · ${ajudas} ajuda(s), ${revividas} planta(s) revivida(s)` : ''));
  }

  // Planos (missão diária: 1 julgamento). Usa o explorador do Bot de Planos: em cada plano aberto passa pelos
  // pisos liberados (1º, 2º…5º — nunca as salas do olho), anda pelo mapa até achar um Julgamento, luta e escolhe a carta.
  async function etapaPlanos(c) {
    const j = c.jogo; const P = await importar(c, 'castelo/planos_modelo.js');
    if (tarefaFeita(j, 42) === true) throw new JaFeito('já completo');
    const B = await criarBotPlanos(j, P, { protetor: false, parado: () => !!(c.ativo && !c.ativo()), log: (...a) => { status(c, 'Diárias → Planos: ' + a.join(' ')); console.info('[planos diária]', c.nome, ...a); } });
    let feito = false;
    try {
      const planos = await B.lista();
      if (!planos.length) throw new Error('nenhum plano aberto');
      for (const pl of planos) {
        if (feito) break;
        const base = pl.planesId * 100;
        const ativos = new Set((pl.planesLayerList || []).filter(l => l.isActived).map(l => l.layerId));
        const pisos = [base + 1, base + 4, base + 5, base + 6, base + 7].filter(id => id === base + 1 || ativos.has(id));
        for (const layer of pisos) {
          if (feito || (c.ativo && !c.ativo())) break;
          try {
            await B.entrar(pl.planesId, layer);
            if (B.W().layerId !== layer) continue;
            B.log('procurando julgamento no piso', layer - base === 1 ? 1 : layer - base - 2);
            const missaoOk = () => tarefaFeita(j, 42) === true;
            const alvo = await B.explorarAte([P.EV.MONSTRO], 250, null, { semTesouros: true, pararNoJulgamento: true, parar: missaoOk });
            if (B.julgamentos() > 0 || missaoOk()) { feito = true; break; }      // já lutou com um abrindo caminho
            if (!alvo) continue;
            await B.pisarEm(alvo);
            if (await esperaCena(j, 'batalha', 10000)) { await B.depoisDaLuta(); feito = true; }
          } catch (e) { console.info('[planos diária] piso', layer, e.message); }
        }
      }
    } finally { try { await B.sair(); } catch (_) {} }
    if (!feito) throw new Error('nenhum julgamento encontrado nos pisos dos planos abertos');
  }


  // =====================================================================
  // =====================================================================
  // Missões de ciclo: faz cada missão do jeito normal (o mesmo caminho do botão "Ir" do jogo) e entrega.
  // Para cada tipo a pessoa escolhe: fazer, pagar 10 diamantes vinculados para concluir na hora, ou parar e avisar. O jogo não deixa abandonar.
  // [tipo no jogo, nome, explicação, sabe fazer?, padrão]
  // =====================================================================
  const TIPOS_CICLO = [
    [16, 'Entregar carta', 'anda até o NPC e conversa', true, 'fazer'],
    [160, 'Carta ao Homem Misterioso', 'bug do jogo: a conversa abre, mas não conta · só dá para pular', false, 'parar'],   // tipo 16 com NPC na ilha (2000149): a janela de lá não tem a opção de concluir
    [4, 'Coletar plantas', 'Reino do Céu e Ilha dos Einherjars · 10 por missão', true, 'fazer'],
    [17, 'Monstros da Ilha dos Einherjars', '5 ou 10 lutas · a mais demorada', true, 'fazer'],
    [15, 'Mata-Rato', 'joga o minijogo da marreta, até 30 s', true, 'fazer'],
    [12, 'Treinamento QTE', 'aperta as setas do minijogo', true, 'fazer'],
    [18, 'Eliminar monstros da campanha', 'varre a campanha pedida · 20 de energia e 5 mil de ouro por rodada', true, 'parar'],
    [1, 'Tributar tropas', 'entrega 200 soldados · recruta com ouro o que faltar', true, 'parar'],
    [6, 'Cosmos', 'compra 1 a 3 cosmos com ouro', true, 'parar'],
    [9, 'Contribuir com a guilda', '10 a 100 pontos · mil de ouro cada ponto', true, 'parar'],
    [19, 'Tributar recursos', 'entrega o item se já estiver na mochila', true, 'parar'],
    [2, 'Fortalecer equipamento', '1 a 3 vezes, com ouro, no equipamento escolhido abaixo', true, 'parar'],
    [3, 'Inserir gema', 'coloca a gema mais simples da mochila e tira em seguida · custa um pouco de ouro', true, 'parar'],
    [20, 'Sacrifício de Einherjar', 'nunca é feito, porque você perderia um Einherjar', false, 'parar'],
  ];
  const tipoReal = cond => +cond.CondictionType === 16 && +cond.Para1 === 2000149 ? 160 : +cond.CondictionType;
  const tipoCiclo = t => TIPOS_CICLO.find(x => x[0] === t);
  const modoCiclo = (c, t) => { const d = tipoCiclo(t); if (!d) return 'parar'; const v = cc(c, 'ciclo_' + t) || d[4]; return v === 'fazer' && !d[3] ? 'parar' : v; };
  const mapaDe = para4 => String(para4 || '').split('|').pop().split(',').map(x => parseInt(x, 10) | 0);   // [mapa, nó]
  const noMapa = (j, m) => { const z = j.cena; return !!(z && z.carregado && z.proprio && (m === 10000 ? cena(j) === 'ceu' : cena(j) === 'campanha' && (z.mapaId | 0) === m)); };
  const noDoMapa = (j, id) => ((j.cena && j.cena.nos) || []).find(n => n.id === id || n.campDataId === id);

  // vai até o mapa da missão andando pelos portais do próprio jogo
  const mapaPronto = z => !!(z.nos && z.nos.length) && !(z._semEntrada && !z._entradaTardia);   // antes disso o servidor ignora o clique
  async function viajarCiclo(c, para4, ativo) {
    const [m] = mapaDe(para4), fila = await importar(c, 'dados/fila_portais.js'), mi = await importar(c, 'dados/missoes_ir.js'); let pedido = 0, pos = '', parado = Date.now();
    for (const t0 = Date.now(); ativo() && Date.now() - t0 < 240000;) {
      const j = c.jogo;
      if (cena(j) === 'batalha') { await esperaCena(j, ['ceu', 'campanha', 'castelo'], 300000); pedido = 0; await dorme(1500); continue; }
      if (noMapa(j, m)) {   // chegou: espera só o mapa ficar pronto e cancela o "ir" do jogo, que disputava com o bot
        await espereSe(() => !noMapa(j, m) || mapaPronto(j.cena), 8000, 80); if (!noMapa(j, m)) continue;
        try { fila.filaCruzarMapa.clean(); } catch (_) {} return;
      }
      const z = j.cena, ilha = cena(j) === 'campanha' && (z.mapaId | 0) >= 20001 && (z.mapaId | 0) <= 20004;
      if (!['castelo', 'fazenda', 'ceu'].includes(cena(j)) && !ilha) { await irCastelo(j); await dorme(2500); continue; }
      const p = z.proprio ? Math.round(z.proprio.x) + ',' + Math.round(z.proprio.y) + ',' + (z.mapaId | 0) : cena(j);
      if (p !== pos) { pos = p; parado = Date.now(); }
      if (!pedido || (Date.now() - pedido > 15000 && Date.now() - parado > 10000)) { pedido = Date.now(); mi.andarAteNoDeMapa(j, para4); }
      await dorme(200);
    }
    if (ativo()) throw new Error('não consegui chegar ao mapa da missão');
  }

  async function cicloCarta(c, r, ativo) {
    const cond = r.temp.conditionList[0], [, alvo] = mapaDe(cond.Para4); let visita = 0;
    await viajarCiclo(c, cond.Para4, ativo);
    for (const t0 = Date.now(); ativo() && Date.now() - t0 < 120000; await dorme(500)) {
      const j = c.jogo, z = j.cena, rot = j.rotina; if (rot.completa(r)) return;
      if (cena(j) === 'batalha') { await esperaCena(j, ['ceu', 'campanha'], 300000); continue; }
      const d = z.janelaDialogo;
      if (d && !d.destroyed && d.no && (d.no.id === +cond.Para1 || d.no.campDataId === +cond.Para1)) { await dorme(700); try { d.fechar(); } catch (_) {} rot.concluirConversa(); await dorme(400); continue; }   // opção "concluir" da conversa
      const no = noDoMapa(j, alvo);
      if (no && z.proprio && z.proprio.parado && Date.now() - visita > 9000) { visita = Date.now(); irAoNo(z, no); }
    }
    if (ativo()) throw new Error('não consegui falar com o NPC');
  }

  async function cicloColeta(c, r, ativo) {
    const cond = r.temp.conditionList[0], [, alvo] = mapaDe(cond.Para4), tem = () => c.jogo.mochila.quantidade(+cond.Para1) | 0;
    await viajarCiclo(c, cond.Para4, ativo); let n = tem(), mudou = Date.now(), visita = 0, fim = 0;
    while (ativo() && !c.jogo.rotina.completa(r)) {
      const j = c.jogo, z = j.cena;
      if (cena(j) === 'batalha') { await esperaCena(j, ['ceu', 'campanha'], 300000); mudou = Date.now(); continue; }
      if (!noMapa(j, mapaDe(cond.Para4)[0])) { await viajarCiclo(c, cond.Para4, ativo); mudou = Date.now(); continue; }
      if (tem() !== n) { n = tem(); mudou = Date.now(); }
      status(c, `Ciclo: ${cond.CondictionTitle} ${n}/${cond.Para2}`);
      if (Date.now() - mudou > 90000) throw new Error('a coleta parou de contar');
      const coletando = coletandoAgora(z), no = noDoMapa(j, alvo); if (coletando) fim = 0; else if (!fim) fim = Date.now();
      if (!no) { await dorme(1000); continue; }
      if (!coletando && z.proprio.parado && Date.now() - fim > 350 && Date.now() - visita > 1500) { visita = Date.now(); irAoNo(z, no); }
      await dorme(120);
    }
  }

  // Parar perto de um portal (alcance dele + 2 casas) faz o jogo usar o portal em vez do monstro. Então o bot nunca para ali:
  // se o ponto de chegada cai na área do portal, contorna e chega no alvo por outro lado.
  const noPortal = (z, x, y) => (z.nos || []).some(n => [62, 63, 111, 171].includes(n.tipo | 0) && ![0, 2, 8].includes(n.state) && Math.hypot(Math.trunc(x / 20) - n.posX, Math.trunc(y / 20) - n.posY) <= (n.handlerRangeServidor | 0) + 3.5);
  function pontoSeguro(z, no) {
    const v = no.view && !no.view.destroyed ? no.view : no, eu = z.proprio, ex = eu.lx == null ? eu.x : eu.lx, ey = eu.ly == null ? eu.y : eu.ly, alcance = ((no.handlerRangeServidor != null ? no.handlerRangeServidor | 0 : no.handlerRange | 0) || 2) * 20;
    let melhor = null, dm = 1e9;
    for (const raio of [alcance, alcance * 0.5, 0]) for (let a = 0; a < 16; a++) {
      const x = Math.trunc(v.x + raio * Math.cos(a * Math.PI / 8)), y = Math.trunc(v.y + raio * Math.sin(a * Math.PI / 8));
      if (noPortal(z, x, y) || (z.grade && !z.grade.andavel(Math.trunc(x / 20), Math.trunc(y / 20)))) continue;
      const d = Math.hypot(ex - x, ey - y); if (d < dm) { dm = d; melhor = [x, y]; }
    }
    return melhor;
  }
  // 'normal' = o clique do jogo serve · [x, y] = chegar por esse ponto · null = não dá sem cair no portal
  function comoChegar(z, no) {
    if (!z._pontoDoNo || cena(z.jogo || { cena: z }) !== 'campanha') return 'normal';
    try { const [x, y] = z._pontoDoNo(no); return noPortal(z, x, y) ? pontoSeguro(z, no) : 'normal'; } catch (_) { return 'normal'; }
  }
  function irAoNo(z, no) {
    const m = comoChegar(z, no); if (m === null) return false;
    if (m === 'normal') { z.visitarNo(no); return true; }
    z._disparouAcesso = false; z.noSelecionado = no; return z.irPara(m[0], m[1]) !== false;   // ao parar, o jogo ataca o selecionado que está ao alcance
  }
  // barra de coleta aberta? (cada mapa guarda em um lugar: ilha, campanha ou Reino do Céu)
  const coletandoAgora = z => !!z._coleta || !!(z.evento && z.evento._coleta) || !!(z.coletaCeu && z.coletaCeu.ativa);
  // Monstro comum da ilha: do mesmo tipo do monstro de referência do piso (o nó que as missões de ciclo usam).
  // Esse tipo pode ser o mesmo dos NPCs, então, se a referência tem o elemento no nome ("[Água] Íris"), só vale quem também tem.
  const comElemento = n => /^\s*(<[^>]*>\s*)*\[/.test(String(n.nome || ''));
  const monstroIlha = (n, ref) => ref ? n.tipo === ref.tipo && (!ref.elem || comElemento(n)) : [42, 66].includes(n.tipo | 0) || comElemento(n);
  const refIlha = (j, alvo, antes) => { const n = noDoMapa(j, alvo); return n ? { tipo: n.tipo, elem: comElemento(n) } : antes; };
  const daParaIr = (z, no) => comoChegar(z, no) !== null;
  const violento = n => /violent/i.test(String(n.nome || ''));   // só existem durante a Proteção da Ilha e são mais fortes
  // vai até um monstro da ilha e acompanha até dar em alguma coisa: luta aberta, coleta contada, ou nada. contou() = já valeu; pronta() = não precisa de mais
  async function pegarDaIlha(j, m, no, ativo, contou, pronta) {
    const z = j.cena, eu = z.proprio; let lutou = false, coletou = 0, fimColeta = 0, parado = 0, repetiu = false, andou = false, saiu = false;
    irAoNo(z, no);
    for (const t0 = Date.now(); ativo() && Date.now() - t0 < 40000; await dorme(80)) {
      if (cena(j) === 'batalha') { lutou = true; break; }
      if (cena(j) === 'campanha' && (j.cena.mapaId | 0) !== m) { saiu = true; break; }              // foi parar em outro piso
      if (j.cena !== z || eu.lutando) continue;                                                  // entrando na batalha
      const agora2 = Date.now(), barra = coletandoAgora(z); if (barra) { coletou = agora2; fimColeta = 0; continue; }
      if (coletou && !fimColeta) fimColeta = agora2;
      if (contou()) { if (pronta() || agora2 - (fimColeta || t0) > 250) break; continue; }    // contou sem luta
      if (no.state !== 1 && !coletou && Math.hypot((eu.lx ?? eu.x) - no.x, (eu.ly ?? eu.y) - no.y) > 160) break;   // outro jogador pegou antes
      if (fimColeta) { if (agora2 - fimColeta > (no.state !== 1 ? 2500 : 1500)) break; continue; }  // coletou: dá um instante para a batalha abrir
      if (!eu.parado) { parado = 0; andou = true; continue; }
      if (!parado) parado = agora2;
      if (agora2 - parado > (andou ? 1200 : 500)) { if (repetiu || no.state !== 1) break; repetiu = true; parado = 0; irAoNo(z, no); }   // o clique não pegou: clica mais uma vez e, se nada, vai em outro
    }
    return { lutou, saiu, coletou: !!coletou, sumiu: no.state !== 1 };
  }
  // Monstros da ilha: alguns viram batalha, outros contam só com a coleta. Reage na hora: contou, sumiu ou foi pego por outro → próximo
  async function cicloIlha(c, r, ativo) {
    const cond = r.temp.conditionList[0], [m, alvo] = mapaDe(cond.Para4), fez = () => (r.info ? r.info.cond[0] | 0 : 0), pronta = () => c.jogo.rotina.completa(r);
    const ruins = new Map(); let semGanho = 0, vazio = 0, contadas = fez(), ref = null;
    while (ativo() && !pronta()) {
      const j = c.jogo;
      if (cena(j) === 'batalha') { await espereSe(() => cena(j) !== 'batalha' || !ativo(), 300000, 100); continue; }
      if (!noMapa(j, m)) {
        if (cena(j) === 'campanha' && (j.cena.mapaId | 0) === m && !j.cena.carregado) { await dorme(100); continue; }   // voltando da luta: o mapa ainda está abrindo
        await viajarCiclo(c, cond.Para4, ativo); continue;
      }
      const z = j.cena, eu = z.proprio, agora = Date.now(); ref = refIlha(j, alvo, ref);
      if (eu.estado === 1 || eu.estado === 3) { status(c, 'Ciclo: esperando reviver'); await dorme(500); continue; }
      const px = eu.lx == null ? eu.x : eu.lx, py = eu.ly == null ? eu.y : eu.ly;
      const longe = n => { const v = n.view && !n.view.destroyed ? n.view : n; return Math.hypot(px - v.x, py - v.y); };
      const no = (z.nos || []).filter(n => monstroIlha(n, ref) && n.state === 1 && !(ruins.get(n.id) > agora)).sort((a, b) => violento(a) - violento(b) || longe(a) - longe(b))[0];
      status(c, `Ciclo: ${cond.CondictionTitle} ${fez()}/${cond.Para2}` + (no ? '' : ' · esperando os monstros voltarem'));
      if (!no) { if (!vazio) vazio = agora; if (agora - vazio > 300000) throw new Error('os monstros da ilha não voltaram'); await dorme(250); continue; }
      vazio = 0; const antes = fez(); if (!daParaIr(z, no)) { ruins.set(no.id, Date.now() + 60000); continue; }
      const { lutou, saiu } = await pegarDaIlha(j, m, no, ativo, () => fez() > antes, pronta);
      if (saiu) { ruins.set(no.id, Date.now() + 180000); console.warn('[painelLR] ciclo: caí no portal indo ao monstro', no.id, no.posX, no.posY); continue; }
      if (lutou) {
        await espereSe(() => cena(j) !== 'batalha' || !ativo(), 300000, 100);
        if (fez() > contadas || await espereSe(() => fez() > contadas || pronta(), 700, 100)) semGanho = 0; else if (++semGanho >= 4) throw new Error('4 lutas sem contar (perdendo ou tomado por outro jogador)');
      } else if (fez() <= antes) ruins.set(no.id, Date.now() + 8000);   // não deu em nada: tenta outro e volta neste depois
      contadas = fez();
    }
  }

  // =====================================================================
  // Ilha dos Einherjars: coleta livre no piso escolhido e o evento Proteção da Ilha (1h, 4h, 7h... até 22h, com cotas diárias de 20 médios, 10 avançados e 1 líder)
  // =====================================================================
  const ESSENCIAS = new Set([3101011, 3101021, 3101031, 3101041, 3101051, 3101061, 3101071, 3101081, 2100025]);
  const contarEssencias = j => { let n = 0; try { for (const it of j.mochila.itens.values()) if (ESSENCIAS.has(it.templateId) && !(it.objectId | 0)) n += it.count | 0; } catch (_) {} return n; };
  const ouvirLuta = j => { const o = { res: null }; o.off = j.socket.ao(4103, pk => { try { o.res = pk.msg.int(1); } catch (_) {} }); return o; };   // 2 = derrota
  const distNo = (eu, n) => { const v = n.view && !n.view.destroyed ? n.view : n; return Math.hypot((eu.lx ?? eu.x) - v.x, (eu.ly ?? eu.y) - v.y); };
  // devolve true quando a tela está pronta para escolher um monstro no mapa m
  async function prontoNaIlha(c, m, ativo, rot) {
    const j = c.jogo;
    if (cena(j) === 'batalha') { await espereSe(() => cena(j) !== 'batalha' || !ativo(), 300000, 100); return false; }
    if (!noMapa(j, m)) {
      if (cena(j) === 'campanha' && (j.cena.mapaId | 0) === m && !j.cena.carregado) { await dorme(100); return false; }
      status(c, rot + ': indo até o piso'); await viajarCiclo(c, m + ',0', ativo); return false;
    }
    const e = j.cena.proprio.estado; if (e === 1 || e === 3) { status(c, rot + ': esperando reviver'); await dorme(500); return false; }
    return true;
  }
  async function coletarIlha(c, ativo) {
    if ((c.jogo.jogador.nivel | 0) < 50) throw new Error('a ilha libera no nível 50');
    const piso = Math.min(4, Math.max(1, +cc(c, 'ilhaPiso') || 1)), m = 20000 + piso, meta = Math.max(0, +cc(c, 'ilhaVezes') || 0), rot = `Ilha, ${piso}º piso`;
    const luta = ouvirLuta(c.jogo), ruins = new Map(), ess0 = contarEssencias(c.jogo); let feitos = 0, derrotas = 0, ref = null, vazio = 0;
    const resumo = () => `${feitos} monstro(s) · ${Math.max(0, contarEssencias(c.jogo) - ess0)} essência(s)`;
    try {
      while (ativo() && (!meta || feitos < meta)) {
        if (!await prontoNaIlha(c, m, ativo, rot)) continue;
        const j = c.jogo, z = j.cena, agora = Date.now();
        ref = refIlha(j, m * 100 + 4, ref);   // o mesmo monstro que as missões de ciclo usam de referência em cada piso
        const no = (z.nos || []).filter(n => monstroIlha(n, ref) && n.state === 1 && !violento(n) && !(ruins.get(n.id) > agora)).sort((a, b) => distNo(z.proprio, a) - distNo(z.proprio, b))[0];
        if (no) vazio = 0; else if (!vazio) vazio = agora;
        // 30 s sem achar nada: mostra o que o mapa tem, para dar para descobrir o motivo
        const pista = !no && agora - vazio > 30000 ? ' · mapa: ' + Object.entries((z.nos || []).reduce((o, n) => { const k = n.tipo + '/' + n.state; o[k] = (o[k] || 0) + 1; return o; }, {})).map(([k, v]) => k + '×' + v).join(' ') : '';
        status(c, no ? `${rot}: ${resumo()}` : `${pista ? pista.slice(3) + ' · ' : ''}${rot}: esperando os monstros voltarem · ${resumo()}`);
        if (!no) { await dorme(300); continue; }
        if (!daParaIr(z, no)) { ruins.set(no.id, agora + 60000); continue; }
        const antes = contarEssencias(j); luta.res = null;
        const r = await pegarDaIlha(j, m, no, ativo, () => contarEssencias(j) > antes, () => false);
        if (r.saiu) { ruins.set(no.id, Date.now() + 180000); continue; }
        if (r.lutou) {
          await espereSe(() => cena(j) !== 'batalha' || !ativo(), 300000, 100); if (cena(j) === 'batalha') break;
          if (luta.res === 2) { ruins.set(no.id, Date.now() + 60000); if (++derrotas >= 4) throw new Error('perdi 4 lutas seguidas neste piso, escolha um piso mais fácil'); continue; }
          derrotas = 0; feitos++;
        } else if (contarEssencias(j) > antes || (r.coletou && r.sumiu)) feitos++;
        else ruins.set(no.id, Date.now() + 8000);
        placar(c).v = feitos;
      }
      return resumo();
    } finally { try { luta.off && luta.off(); } catch (_) {} }
  }
  async function loopIlha(c, ativo) {
    try { const s = await coletarIlha(c, ativo); if (ativo()) status(c, 'Concluído: ' + s); } catch (e) { console.warn('[painelLR] ilha', c.nome, e); status(c, 'Ilha: ' + (e.message || e)); }
    if (ativo()) await irCastelo(c.jogo);
  }

  // ---- Proteção da Ilha: o estado vem do pacote 4686, guardado pelo próprio jogo em "defesa"
  const defesaAberta = d => !!(d && d.isOpen && d.mapId && !(d.leftTime > 0 && Date.now() > d.recebidoEm + d.leftTime));
  const CHAVES_DEFESA = ['ilhaEvMedio', 'ilhaEvAvancado', 'ilhaEvLider'];
  const faltaDefesa = (c, d, i) => cc(c, CHAVES_DEFESA[i]) !== false && (d.countArr[i] | 0) < (d.maxCountArr[i] | 0);
  const defesaVale = (c, d) => defesaAberta(d) && [0, 1, 2].some(i => faltaDefesa(c, d, i));
  // 0 médio · 1 avançado · 2 líder · -1 não é do evento
  function classeDefesa(n, d) {
    const t = String(n.nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/violent/.test(t)) return /avanc/.test(t) ? 1 : /medi/.test(t) ? 0 : 2;
    if ((n.tipo === 61 && String(n.param4) === '3') || /\blider\b/.test(t)) return 2;
    if (d.heroId && (n.heroTemplateId | 0) === (d.heroId | 0)) return 2;   // o jogo informa qual Einherjar é o líder desta vez
    return -1;
  }
  async function jogarDefesaIlha(c, ativo) {
    const j = c.jogo; if ((j.jogador.nivel | 0) < 50) throw new Error('libera no nível 50');
    const d = (await importar(c, 'eventos_mapa/fadas.js')).defesa; if (!d) throw new Error('não consegui ler o estado do evento');
    if (!defesaAberta(d)) throw new Error('o evento está fechado. Abre à 1h, 4h, 7h, 10h, 13h, 16h, 19h e 22h');
    const NOMES = ['médio', 'avançado', 'líder'], perdas = [0, 0, 0], ruins = new Map(), luta = ouvirLuta(j); let avisou = false, semLuta = 0, cobrou = false;
    const quer = i => faltaDefesa(c, d, i) && perdas[i] < 3, conta = () => d.countArr.map((v, i) => `${v | 0}/${d.maxCountArr[i]}`).join(' · ');
    const alerta = j.alerta, eraProprio = Object.prototype.hasOwnProperty.call(j, 'alerta');
    try {
      while (ativo() && defesaAberta(d) && [0, 1, 2].some(quer)) {
        const m = d.mapId; if (!await prontoNaIlha(c, m, () => ativo() && defesaAberta(d), 'Proteção da Ilha')) continue;
        const z = j.cena, agora = Date.now(), eu = z.proprio, vivos = (z.nos || []).filter(n => !(ruins.get(n.id) > agora)).map(n => [n, classeDefesa(n, d)]).filter(([n, k]) => k >= 0 && n.state === 1);
        const perto = f => vivos.filter(([, k]) => f(k)).sort((a, b) => distNo(eu, a[0]) - distNo(eu, b[0]))[0];
        // líder primeiro; depois os que ainda dão prêmio; por fim qualquer um, só para encher a barra e chamar o líder
        const alvo = (quer(2) && perto(k => k === 2)) || perto(k => k < 2 && quer(k)) || (quer(2) && perto(k => k < 2 && perdas[k] < 3));
        status(c, `Proteção da Ilha: ${conta()} · barra ${d.ragePoint}/${d.maxRage}` + (alvo ? '' : ' · esperando aparecerem'));
        if (!alvo) { if (quer(2) && d.ragePoint >= d.maxRage && !avisou) { avisou = true; console.info('[painelLR] líder não achado', d.heroId, JSON.stringify((z.nos || []).map(n => [n.id, n.nome, n.tipo, n.sonType, n.state, n.param4]))); } await dorme(300); continue; }
        const [no, k] = alvo; if (!daParaIr(z, no)) { ruins.set(no.id, agora + 60000); continue; }
        const antes = d.countArr[k] | 0; luta.res = null;
        // o jogo pode perguntar se quer mesmo enfrentar o líder; pergunta que fale em pagar continua indo para a tela
        if (k === 2) j.alerta = function (t, x, cb, ...r) { if (typeof cb === 'function' && !/diamante|ouro|comprar/i.test(t + ' ' + x)) { setTimeout(() => cb(true), 300); return null; } cobrou = true; return alerta.call(j, t, x, cb, ...r); };
        let r; try { r = await pegarDaIlha(j, m, no, ativo, () => (d.countArr[k] | 0) > antes, () => false); } finally { if (k === 2) { if (eraProprio) j.alerta = alerta; else delete j.alerta; } }
        if (r.saiu) { ruins.set(no.id, Date.now() + 180000); continue; }
        if (r.lutou) {
          await espereSe(() => cena(j) !== 'batalha' || !ativo(), 300000, 100); if (cena(j) === 'batalha') break;
          await espereSe(() => (d.countArr[k] | 0) > antes, 700, 100);
          if (k === 2 && (d.countArr[2] | 0) <= antes && luta.res !== 2) { ruins.set(no.id, Date.now() + 600000); if (++semLuta >= 8) perdas[2] = 3; }   // venceu, mas não era o líder
          else if ((d.countArr[k] | 0) > antes || luta.res !== 2) { perdas[k] = 0; placar(c).v++; }
          else { ruins.set(no.id, Date.now() + 15000); if (++perdas[k] >= 3) toast(`${c.nome}: perdi 3 lutas seguidas contra o Einherjar ${NOMES[k]}, vou deixar ele de lado.`); }
        } else if ((d.countArr[k] | 0) > antes) placar(c).v++;
        else { ruins.set(no.id, Date.now() + 8000); if (k === 2 && (cobrou || ++semLuta >= 8)) { perdas[2] = 3; toast(`${c.nome}: não consegui abrir a luta com o líder, faça essa à mão.`); } }
      }
      const forte = NOMES.filter((_, i) => perdas[i] >= 3 && faltaDefesa(c, d, i));
      return `${conta()}` + (forte.length ? ` · sem conseguir: ${forte.join(', ')}` : ![0, 1, 2].some(i => faltaDefesa(c, d, i)) ? ' · prêmios do dia completos' : !defesaAberta(d) ? ' · o evento fechou' : '');
    } finally { try { luta.off && luta.off(); } catch (_) {} }
  }
  async function loopDefesaIlha(c, ativo) {
    try { const s = await jogarDefesaIlha(c, ativo); if (ativo()) status(c, 'Proteção da Ilha: ' + s); } catch (e) { console.warn('[painelLR] proteção da ilha', c.nome, e); status(c, 'Proteção da Ilha: ' + (e.message || e)); }
    if (ativo()) await irCastelo(c.jogo);
  }
  function blocoIlha() {
    const est = 'width:76px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit', p = Math.min(4, Math.max(1, +vc('ilhaPiso') || 1)), a = AUTOMACOES.ilhaEvento, roda = rodandoModo('ilhaEvento');
    return barraConta() + `<div class="card"><h3>Coleta</h3><div class="campo"><div>Piso${marca('ilhaPiso')}</div><select data-c="ilhaPiso">${[1, 2, 3, 4].map(x => `<option value="${x}" ${x === p ? 'selected' : ''}>${x}º piso</option>`).join('')}</select></div>
      <div class="campo"><div>Quantos monstros${marca('ilhaVezes')}<br><small style="color:var(--mut)">0 = até você parar</small></div><input data-c="ilhaVezes" type="number" min="0" value="${Math.max(0, +vc('ilhaVezes') || 0)}" style="${est}"></div></div>
      <div class="card"><h3>${a.titulo}</h3><p>${a.desc}</p><div class="linha">${roda ? `<button class="btn stop" data-parar="ilhaEvento">${svg('stop', 15)} Parar</button>` : `<button class="btn pri" data-iniciar="ilhaEvento">${svg('play', 15)} Fazer agora</button>`}</div>
      ${sw('ag_ilha', 'Entrar sozinho quando abrir', '1h, 4h, 7h, 10h, 13h, 16h, 19h e 22h · também fica em Eventos por horário')}${sw('ilhaEvMedio', 'Einherjar violento médio', '20 prêmios por dia')}${sw('ilhaEvAvancado', 'Einherjar violento avançado', '10 prêmios por dia · mais forte')}${sw('ilhaEvLider', 'Einherjar líder', '1 prêmio por dia · aparece quando a barra enche · o jogo recomenda ir em equipe')}</div>${[...estado.placar.values()].some(x => x.modo === 'ilhaEvento') ? blocoContas('ilhaEvento') : ''}`;
  }

  // minijogos: abre a janela do jogo e joga de verdade, com as regras e o tempo dela
  async function cicloQte(c, r, ativo) {
    const j = c.jogo, m = await importar(c, 'ui/janelas/qte_treino.js'); const t = await m.abrirTreinoQte(j, r.temp.conditionList[0], () => j.rotina.concluirQte(r));
    let feito = null;
    for (const t0 = Date.now(); ativo() && !r.qte && Date.now() - t0 < 120000; await dorme(120)) {
      if (t.destroyed) { await dorme(500); if (!r.qte) throw new Error('a janela do minijogo fechou'); break; }
      if (t._restartBtn && t._restartBtn.parent) { await dorme(600); t._recomecar(); continue; }
      const q = t._qte; if (!q || q === feito || !q._ligado) continue;
      feito = q; await dorme(400);
      for (const l of [...q.lista]) { if (q.destroyed || !q._ligado || !ativo()) break; q.tecla(l.letra); await dorme(220 + Math.random() * 160); }
    }
    if (!r.qte && ativo()) { try { t.dispose(); } catch (_) {} throw new Error('não consegui completar o QTE'); }
  }
  async function cicloRato(c, r, ativo) {
    const j = c.jogo, m = await importar(c, 'ui/janelas/mata_rato.js'); const t = await m.abrirMataRato(j, r.temp.conditionList[0], () => j.rotina.concluirHamster(r));
    const g = t._hamsterGame; g._seguirMouse = () => {}; let batida = 0;   // a marreta vai para onde o bot bate, não para o mouse
    for (const t0 = Date.now(); ativo() && !r.hamster && Date.now() - t0 < 200000; await dorme(60)) {
      if (t.destroyed) { await dorme(300); if (!r.hamster) throw new Error('a janela do minijogo fechou'); break; }
      if (t._restartBtn && t._restartBtn.parent) { await dorme(800); t._restartGame(); continue; }
      if (!g._isGameStart || Date.now() - batida < 350) continue;
      const rato = [g._susliks1, g._susliks2].find(x => x && x.naTela && x.currentFrame >= 8 && x.currentFrame < 18); if (!rato) continue;
      if (!g._cursor) g._showCursorByType();
      g._cursor.clipe.pos(rato.clipe.x + 88, rato.clipe.y - 38); batida = Date.now(); g._mouseDown(); await dorme(90); try { g._mouseUp(); } catch (_) {}
    }
    if (!r.hamster && ativo()) { try { t.dispose(); } catch (_) {} throw new Error('não fez os pontos no Mata-Rato'); }
  }

  // poções de energia da mochila: usa a maior que cabe sem desperdiçar, até o limite do dia do servidor (Weary_Limit, 600)
  const POCOES_ENERGIA = [[2131283, 100], [2030503, 50], [2030502, 20], [2030501, 10], [2030500, 5]];
  async function tomarEnergia(c, precisa, ativo) {
    const j = c.jogo, g = j.jogador, teto = +(await valorConfig(j, 'Player_weary')) || 200, limite = +(await valorConfig(j, 'Weary_Limit')) || 600; precisa = Math.min(precisa, teto);
    for (let i = 0; i < 40 && ativo() && (g.fadiga | 0) < precisa; i++) {
      const antes = g.fadiga | 0, cabe = Math.min(teto - antes, limite - (g.fadigaLimite | 0)); if (cabe <= 0) return 'limite de energia do dia atingido';
      let it = null, ganho = 0; for (const [id, q] of POCOES_ENERGIA) if (q <= cabe && (it = j.mochila.geral().find(x => x.templateId === id && x.count > 0))) { ganho = q; break; }
      if (!it) return 'sem poção de energia que caiba'; status(c, `Ciclo: usando poção de energia (+${ganho})`);
      j.socket.enviar(5006, new (j.Escritor)().int(1, it.pos | 0).int(2, 1).int(3, 1).string(4, '').int(5, 0).fim());
      let t = 0; for (; t < 24 && (g.fadiga | 0) <= antes; t++) await dorme(250); if ((g.fadiga | 0) <= antes) return 'a poção de energia não funcionou'; await dorme(300);
    }
    return '';
  }
  async function cicloCampanha(c, r, ativo) {
    const j = c.jogo, id = r.info ? r.info.cond[1] | 0 : 0, fez = () => (r.info ? r.info.cond[0] | 0 : 0), meta = r.info ? r.info.cond[3] | 0 : 0;
    const tpl = j.salas.campanhas.template(id); if (!tpl) throw new Error('campanha ' + id + ' não encontrada');
    if ((+tpl.Capacity || 0) > 1) throw new Error(`${tpl.CampaignName} é de equipe, faça à mão`);
    if (j.mopup.isMopup) throw new Error('já tem uma varredura em andamento');
    if (cena(j) !== 'castelo') { await irCastelo(j); await esperaCena(j, 'castelo', 15000); }
    const mop = await modMopup(j, c.frame), resp = () => j.socket.esperar(4425, 10000).catch(() => null); let porRodada = 0;
    while (ativo() && !j.rotina.completa(r)) {
      const quer = porRodada ? Math.ceil((meta - fez()) / porRodada) : 1; let aviso = '';
      if ((j.jogador.fadiga | 0) < quer * 20 && cc(c, 'cicloPocao') === true) aviso = await tomarEnergia(c, quer * 20, ativo);
      const tem = Math.floor((j.jogador.fadiga | 0) / 20); if (tem < 1) throw new Error('sem energia para a campanha' + (aviso ? ` (${aviso})` : ''));
      const n = Math.min(tem, quer), antes = fez();
      status(c, `Ciclo: ${tpl.CampaignName} ${antes}/${meta} · ${n} rodada(s)`);
      const r1 = resp(); mop.enviarVarredura(j, 1, 1, id, n, 0, 1, false, false); const pk = await r1;
      if (!pk || pk.msg.int(2) !== 1) throw new Error(`não consegui varrer ${tpl.CampaignName} (vença uma vez à mão)`);
      await dorme(1200);
      if (temContratoElfo(j)) { const r2 = resp(); mop.enviarVarredura(j, 1, 2, id, 0, 0, 1, false, false, 1); await r2; }   // com contrato é de graça; sem ele, espera o tempo
      for (const t0 = Date.now(); ativo() && !j.mopup.mopupEnd && Date.now() - t0 < 2 * 3600e3;) { for (let i = 0; i < 20 && ativo() && !j.mopup.mopupEnd; i++) await dorme(500); if (!j.mopup.mopupEnd) mop.enviarVarredura(j, 1, 3, id); }
      if (!ativo()) return;
      mop.enviarVarredura(j, 1, 4, id); await dorme(1200); try { j._fecharJanela('mopup'); } catch (_) {}
      j.rotina.atualizarEstado(); await dorme(1200);
      const ganho = fez() - antes; if (ganho <= 0 && !j.rotina.completa(r)) throw new Error('a varredura não conta para esta missão, faça à mão');
      porRodada = Math.max(1, Math.floor(ganho / n));
    }
  }
  async function cicloTropas(c, r) {
    const j = c.jogo, cond = r.temp.conditionList[0], ex = await j.exercitoPronto(), son = +cond.Para1, meta = +cond.Para2; await dorme(400);
    const tem = () => { const t = ex.castelo.get(son); return t ? t.ownPawns | 0 : 0; };
    if (tem() < meta) {
      const t = ex.quartel.get(son); if (!t || !t.canRecruit) throw new Error('tropa não liberada no quartel');
      const falta = meta - tem(), livre = () => (j.jogador.populacaoMax | 0) - (j.jogador.populacao | 0), precisa = falta * t.needPopulation;
      const m0 = await importar(c, 'ui/janelas/tropas.js'); if (Math.trunc(m0.custoRecrutarUnidade(j, t)) * falta > (j.jogador.ouro | 0)) throw new Error('sem ouro para recrutar');   // confere antes de dispensar alguém
      if (livre() < precisa) {
        if (cc(c, 'cicloDispensar') !== true) throw new Error('população cheia: ligue "Dispensar tropas" ou abra espaço no quartel');
        const v0 = ex.vagas[0], noCastelo = async n => { const id = v0.templateId; ex.setOldData(); ex.removeArmyPawnCountByIndex(0, n); ex.addPawnCountById(id, n); ex.sendMovePawnInfo(); await dorme(1500); };
        // a tropa pedida é a que está equipada: devolve ao castelo só o que a missão precisa, sem recrutar nem dispensar
        if (v0 && v0.sonType === son && v0.ownPawns >= falta) { status(c, `Ciclo: tirando ${falta} soldados do exército`); await noCastelo(falta); if (tem() < meta) throw new Error('a tropa não voltou para o castelo'); j.rotina.atualizarEstado(); await dorme(600); return; }
        // só o que faltar, nunca o tipo que a missão pede: primeiro as reservas dos tipos fora do exército, depois a reserva do tipo equipado
        const noExercito = new Set(ex.vagas.filter(v => v.ownPawns > 0).map(v => v.sonType));
        const dispensar = async (x, n) => {
          const antes = livre(); status(c, `Ciclo: dispensando ${n} ${x.nome || 'soldados'}`); ex.sendDismissPawn(x.templateId, n);
          for (let i = 0; i < 30 && livre() <= antes; i++) await dorme(200); if (livre() <= antes) throw new Error('o quartel não dispensou a tropa');
        };
        const quantos = x => Math.min(x.ownPawns | 0, Math.ceil((precisa - livre()) / x.needPopulation));
        for (const x of [...ex.castelo.values()].filter(x => x.ownPawns > 0 && x.sonType !== son).sort((a, b) => noExercito.has(a.sonType) - noExercito.has(b.sonType) || b.ownPawns - a.ownPawns)) {
          const n = quantos(x); if (n <= 0) break; await dispensar(x, n); if (livre() >= precisa) break;
        }
        // sem reserva nenhuma: tira do exército só o que falta, volta para o castelo (como desmarcar "Batalhar") e dispensa
        if (livre() < precisa && v0 && v0.ownPawns > 0 && v0.sonType !== son) {
          const n = quantos(v0), casa = ex.castelo.get(v0.sonType); if (!casa) throw new Error('não achei a tropa equipada no castelo');
          await noCastelo(n);
          if (casa.ownPawns > 0) await dispensar(casa, Math.min(n, casa.ownPawns | 0));
        }
        if (livre() < precisa) throw new Error('não há tropa suficiente para dispensar');
      }
      status(c, `Ciclo: recrutando ${falta} soldados`); ex.sendRecruitPawn(t.templateId, falta);
      for (let i = 0; i < 40 && tem() < meta; i++) await dorme(250);
      if (tem() < meta) throw new Error('o recrutamento não entrou');
    }
    j.rotina.atualizarEstado(); await dorme(600);
  }
  async function cicloContador(c, r, ativo, pedir) {   // cosmos e guilda: pede e confere o contador da missão
    for (let i = 0; i < 6 && ativo() && !c.jogo.rotina.completa(r); i++) {
      const cond = r.temp.conditionList[0], antes = r.info ? r.info.cond[0] | 0 : 0; await pedir(Math.max(1, +cond.Para2 - antes));
      for (let t = 0; t < 24 && !c.jogo.rotina.completa(r) && (r.info ? r.info.cond[0] | 0 : 0) === antes; t++) await dorme(250);
      if (!c.jogo.rotina.completa(r) && (r.info ? r.info.cond[0] | 0 : 0) === antes) throw new Error('o jogo não contou');
    }
  }
  // bandeja de cosmos cheia: X-Síntese (junta tudo no melhor cosmo, como o botão do jogo) e, se não bastar, vende só os cinzas, que não dão para colher
  async function abrirBandeja(c) {
    const d = c.jogo.destino, cheia = () => d.bandeja.size >= 18, prof = e => +e.tpl.Profile, l = [...d.bandeja.values()].filter(e => e.tpl && prof(e) > 1 && !e.composeLock);
    const alvo = l.filter(e => prof(e) !== 6 && e.grade < d.nivelMax(prof(e))).sort((a, b) => prof(b) - prof(a))[0];
    const rara = l.some(e => e !== alvo && prof(e) >= 5 && prof(e) !== 6);   // o jogo pede confirmação para gastar cosmo raro: não faz sozinho
    if (alvo && l.length > 1 && !rara) { status(c, 'Ciclo: X-Síntese nos cosmos'); d.delWay = 3; d.fundirRapido(alvo.pos, 0); await espereSe(() => !cheia(), 5000); }
    if (cheia() && [...d.bandeja.values()].some(e => e.tpl && prof(e) <= 1 && e.grade === 1 && !e.gp)) { status(c, 'Ciclo: vendendo os cosmos cinzas'); d.delWay = 2; d.coletar(-1, 1); await espereSe(() => !cheia(), 5000); }
    if (cheia()) throw new Error(rara ? 'a bandeja está cheia e tem cosmo raro: colha ou sintetize à mão' : 'a bandeja de cosmos está cheia e não consegui abrir espaço');
    await dorme(500);
  }
  const cicloCosmos = (c, r, ativo) => cicloContador(c, r, ativo, async () => {
    const j = c.jogo; if ((j.jogador.starFreeCount | 0) <= 0 && (j.jogador.ouro | 0) < 20000) throw new Error('sem ouro para o cosmos');
    if (j.destino.bandeja.size >= 18) await abrirBandeja(c);
    j.destino.consultar(0);
  });
  const cicloGuilda = (c, r, ativo) => cicloContador(c, r, ativo, async falta => {
    const j = c.jogo; if (!temGuilda(j)) throw new Error('sem guilda'); if ((j.jogador.ouro | 0) < falta * 1000) throw new Error('sem ouro para contribuir');
    j.guilda.contribuir(falta * 1000, 0);
  });
  async function cicloRecurso(c, r) {
    if (c.jogo.rotina.completa(r)) return; const id = r.info ? r.info.cond[2] | 0 : 0, t = id && c.jogo.mochila.template(id);
    throw new Error('falta ' + (t ? t.TemplateName : 'o item pedido') + ' na mochila');
  }
  // ---- Fortalecer e inserir gema: só em equipamento que está na mochila (nunca no que está vestido).
  // cicloEquip por conta: id do equipamento escolhido, ou 'auto' = o mais barato entre os vinculados e sem trava.
  const naBolsa = j => [...j.mochila.geral(), ...j.mochila.lista(34)];   // mochila comum + bolsa de materiais (é onde ficam as gemas)
  const SON_EQUIP = [101, 103, 104, 106, 107, 108, 117, 118];   // armas, armaduras e joias (moda fica de fora)
  const equipsCiclo = j => j.mochila.geral().filter(x => x.tpl && (x.objectId | 0) === 0 && +x.tpl.MasterType === 1 && SON_EQUIP.includes(+x.tpl.SonType));
  const podeForte = x => (x.strengthenGrade | 0) < (+x.tpl.StrengthenMax || 0), encaixeLivre = x => (x.join || []).findIndex(g => (g | 0) === 0) + 1;
  const nomeEquip = x => `${x.tpl.TemplateName} +${x.strengthenGrade | 0}`;
  async function escolherEquip(c, serve, motivo) {
    const j = c.jogo; if (j.mochila.lista(0).length) { for (const o of [...j.mochila.lista(0)]) moverForja(j, o, 1); await espereSe(() => !j.mochila.lista(0).length, 4000); }   // o que ficou dentro do Ferreiro volta para a mochila
    const m = await importar(c, 'ui/janelas/forja.js'), quer = (cfg.cicloEquip || {})[c.id] || 'auto', l = equipsCiclo(j);
    if (quer !== 'auto') { const x = l.find(e => e.id === +quer); if (!x) throw new Error('o equipamento escolhido não está na mochila'); if (!serve(x)) throw new Error(`${nomeEquip(x)} ${motivo}, escolha outro`); return x; }
    const x = l.filter(e => e.bind && !e.isLock && serve(e)).sort((a, b) => m.ouroMelhorar(a) - m.ouroMelhorar(b))[0];
    if (!x) throw new Error('nenhum equipamento vinculado na mochila serve, escolha um'); return x;
  }
  const naForja = j => j.mochila.porPOB(0, 0, 0);
  const moverForja = (j, x, bolsa) => j.socket.enviar(5005, new (j.Escritor)().int(1, x.bagType).int(2, x.objectId).int(3, x.pos).int(4, bolsa).int(5, 0).int(6, 0).int(7, 1).fim());
  const espereSe = async (f, ms = 6000, passo = 150) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await dorme(passo)) if (f()) return true; return !!f(); };
  async function usandoForja(c, x, fn) {   // põe na oficina, trabalha e devolve à mochila, mesmo se der erro
    const j = c.jogo; for (const o of [...j.mochila.lista(0)]) moverForja(j, o, 1);
    if (!await espereSe(() => !naForja(j))) throw new Error('a oficina do Ferreiro está ocupada');
    moverForja(j, x, 0); if (!await espereSe(() => naForja(j) && naForja(j).id === x.id)) throw new Error('não consegui colocar o equipamento no Ferreiro');
    try { return await fn(); } finally {
      const o = naForja(j); if (o) { moverForja(j, o, 1); if (!await espereSe(() => !naForja(j))) console.warn('[painelLR] ciclo: o equipamento ficou na oficina (mochila cheia?)'); }
    }
  }
  const contouCiclo = r => (r.info ? r.info.cond[0] | 0 : 0);
  async function cicloFortalecer(c, r, ativo) {
    for (let troca = 0; troca < 8 && ativo() && !c.jogo.rotina.completa(r); troca++) {   // no automático, passa para outro quando um chega ao máximo
      const x = await escolherEquip(c, podeForte, 'já está no máximo'), m = await importar(c, 'ui/janelas/forja.js');
      await usandoForja(c, x, async () => {
        for (let i = 0; i < 40 && ativo() && !c.jogo.rotina.completa(r); i++) {
          const j = c.jogo, e = naForja(j); if (!e || !podeForte(e)) return;
          if (m.ouroMelhorar(e) > (j.jogador.ouro | 0)) throw new Error('sem ouro para fortalecer');
          status(c, `Ciclo: fortalecendo ${nomeEquip(e)}`);
          const antes = contouCiclo(r), veio = j.socket.esperar(86, 6000).catch(() => null); j.socket.enviar(5150, new Uint8Array(0));
          const pk = await veio; if (!pk) throw new Error('o Ferreiro não respondeu');
          if (pk.msg.int(3)) { const o = naForja(j); if (o) o.strengthenGrade = pk.msg.int(4); }
          await espereSe(() => contouCiclo(r) > antes || c.jogo.rotina.completa(r), 1500);
        }
      });
    }
  }
  async function cicloGema(c, r, ativo) {
    for (let i = 0; i < 4 && ativo() && !c.jogo.rotina.completa(r); i++) {
      const j = c.jogo, x = await escolherEquip(c, encaixeLivre, 'não tem encaixe livre');
      const tipos = new Set((x.join || []).filter(g => g > 0).map(g => +(j.mochila.template(g) || {}).Property1));   // o jogo não aceita duas do mesmo tipo
      const gemas = () => naBolsa(j).filter(g => g.tpl && +g.tpl.SonType === 205 && !tipos.has(+g.tpl.Property1)).sort((a, b) => (+a.tpl.Property3 || 0) - (+b.tpl.Property3 || 0));
      const g0 = gemas()[0]; if (!g0) throw new Error('sem gema que sirva na mochila');
      if ((+g0.tpl.Property3 || 0) > (j.jogador.ouro | 0)) throw new Error('sem ouro para tirar a gema depois');
      const casa = encaixeLivre(x), id = g0.templateId, dentro = () => { const e = naForja(j); return e ? (e.join || [])[casa - 1] | 0 : 0; };
      await usandoForja(c, x, async () => {
        const g = naBolsa(j).find(y => y.templateId === id); if (!g) throw new Error('a gema sumiu da mochila');
        status(c, `Ciclo: ${g.tpl.TemplateName} em ${nomeEquip(x)}`); const antes = contouCiclo(r);
        j.socket.enviar(5151, new (j.Escritor)().int(3, g.bagType).int(4, g.pos).int(5, casa).fim());
        if (!await espereSe(() => dentro() === id)) throw new Error('a gema não entrou');
        await espereSe(() => contouCiclo(r) > antes || c.jogo.rotina.completa(r), 3000);
        j.socket.enviar(5152, new (j.Escritor)().int(1, casa).bool(2, false).fim());   // tira a gema (volta para a mochila)
        if (!await espereSe(() => dentro() <= 0)) throw new Error('a gema ficou no equipamento (mochila cheia?)');
      });
    }
  }
  const FAZER_CICLO = { 16: cicloCarta, 4: cicloColeta, 17: cicloIlha, 15: cicloRato, 12: cicloQte, 18: cicloCampanha, 1: cicloTropas, 6: cicloCosmos, 9: cicloGuilda, 19: cicloRecurso, 2: cicloFortalecer, 3: cicloGema };

  const pagoCiclo = c => +localStorage.getItem(chaveDia(c, 'cicloPago')) || 0;
  function pagarCiclo(c) {   // conclui na hora: usa o item de conclusão, se tiver, ou 10 vinculados. Nunca diamante comum.
    const j = c.jogo, max = Math.max(0, +cc(c, 'cicloPagarMax') || 0), item = (j.mochila.quantidade(2131021) | 0) > 0;
    if (!item) {
      if (!max) throw new Error('escolha o máximo de diamantes por dia para poder pular missões');
      if (pagoCiclo(c) + 10 > max) throw new Error(`limite de ${max} diamantes por dia atingido`);
      if ((+j.jogador.diamantesVinculados || 0) < 10) throw new Error('sem diamante vinculado');
      localStorage.setItem(chaveDia(c, 'cicloPago'), pagoCiclo(c) + 10);
    }
    j.rotina.concluirJa(true);   // vinculado primeiro
  }
  async function trocouCiclo(c, r, ms = 10000) { for (const t0 = Date.now(); Date.now() - t0 < ms; await dorme(150)) if (c.jogo.rotina.atual !== r) return true; return false; }

  // faz até `quantas` missões (0 = até acabar as da semana). Devolve o resumo.
  async function fazerCiclos(c, ativo, quantas) {
    if ((c.jogo.jogador.nivel | 0) < 35) throw new Error('missões de ciclo liberam no nível 35');
    await c.jogo.rotina.carregarTabelas(); let feitas = 0, pagas = 0;
    const resumo = () => `${feitas} missão(ões) de ciclo` + (pagas ? ` · ${pagas} paga(s)` : '');
    while (ativo() && (!quantas || feitas < quantas)) {
      const rot = c.jogo.rotina; let r = rot.atual;
      if (!r) for (let i = 0; i < 12 && !(r = rot.atual); i++) await dorme(250);   // a próxima costuma vir sozinha
      if (!r) {
        if ((rot.rewardNum0 | 0) >= 200) return resumo() + ' · 200 da semana completas';
        status(c, 'Ciclo: pegando a missão com a Elena'); await viajarCiclo(c, '10000,17', ativo); if (!ativo()) break;
        const no = noDoMapa(c.jogo, 17); if (no) c.jogo.cena.visitarNo(no);
        for (let i = 0; i < 80 && ativo() && !(c.jogo.cena.janelaDialogo && !c.jogo.cena.janelaDialogo.destroyed); i++) await dorme(250);
        rot.aceitar(); for (let i = 0; i < 40 && !rot.atual; i++) await dorme(200);
        try { c.jogo.cena.janelaDialogo && !c.jogo.cena.janelaDialogo.destroyed && c.jogo.cena.janelaDialogo.fechar(); } catch (_) {}
        if (!rot.atual) { if (feitas) return resumo() + ' · sem mais missões'; throw new Error('o jogo não deu missão de ciclo (semana completa?)'); }
        continue;
      }
      const cond = r.temp.conditionList[0] || {}, tipo = tipoReal(cond), d = tipoCiclo(tipo), nome = d ? d[1] : r.temp.Title, modo = modoCiclo(c, tipo);
      const n = `nº ${(rot.rewardNum0 | 0) + 1}`; status(c, `Ciclo ${n}: ${nome}`); console.info('[painelLR] ciclo', c.nome, n, r.temp.TemplateId, 'tipo', tipo, modo, JSON.stringify(r.info && r.info.cond));
      let pagar = modo === 'pagar'; const gasta = [1, 19, 4].includes(tipo);   // entregar estas tira coisas da mochila ou do quartel
      if (tipo === 160 && modo !== 'pagar' && !rot.completa(r)) throw new Error('a carta do Homem Misterioso está com bug no jogo e não conta: mude para "Pular" e defina o máximo de diamantes por dia');
      if (modo === 'parar' && (gasta || !rot.completa(r))) throw new Error(`parei em "${nome}" (${n}): faça à mão ou mude a escolha desta missão`);
      if (modo === 'fazer' && !rot.completa(r)) {
        try { await FAZER_CICLO[tipo](c, r, ativo); }
        catch (e) { if (!ativo()) break; if (cc(c, 'cicloSeFalhar') !== 'pagar') throw new Error(`${nome}: ${e.message || e}`); console.warn('[painelLR] ciclo falhou, pagando', nome, e); pagar = true; }
      }
      if (!ativo()) break;
      if (pagar) pagarCiclo(c); else { await dorme(400); if (!rot.completa(r)) throw new Error(`${nome}: não ficou completa`); rot.entregar(); }
      if (!await trocouCiclo(c, r)) throw new Error(`${nome}: o jogo não ${pagar ? 'concluiu' : 'aceitou a entrega'}`);
      feitas++; if (pagar) pagas++; placar(c).v = feitas; await dorme(600);
    }
    return resumo();
  }
  async function loopCiclo(c, ativo) {
    try { const s = await fazerCiclos(c, ativo, Math.max(0, +cc(c, 'cicloVezes') || 0)); if (ativo()) status(c, 'Concluído: ' + s); }
    catch (e) { console.warn('[painelLR] ciclo', c.nome, e); status(c, 'Ciclo: ' + (e.message || e)); }
    if (ativo()) await irCastelo(c.jogo);
  }
  function blocoEquipCiclo() {
    const contas_ = []; for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.jogador && j.jogador.id && j.mochila && j.mochila.geral) contas_.push(j); }
    const op = (v, t, a) => `<option value="${v}" ${String(a) === String(v) ? 'selected' : ''}>${esc(t)}</option>`;
    return `<div class="card"><h3>Equipamento para fortalecer e pôr gema</h3><small style="color:var(--mut)">Só aparece o que está na mochila, não o que você está usando. No automático ele pega o mais barato, já vinculado e sem trava. O jogo vincula o equipamento usado.</small>${contas_.map(j => {
      const id = j.jogador.id, at = (cfg.cicloEquip || {})[id] || 'auto'; let l = []; try { l = equipsCiclo(j); } catch (_) {}
      const linhas = l.sort((a, b) => a.tpl.TemplateName.localeCompare(b.tpl.TemplateName)).map(x => op(x.id, `${nomeEquip(x)} de ${+x.tpl.StrengthenMax || 0}${encaixeLivre(x) ? ' · encaixe livre' : ''}${x.isLock ? ' · travado' : ''}`, at)).join('');
      return `<div class="campo" style="display:block"><div style="margin-bottom:5px">${esc(j.jogador.apelido || '#' + id)}</div><select data-cicloequip="${id}" style="width:100%;max-width:none">${op('auto', 'Automático (o mais barato)', at)}${linhas}${at !== 'auto' && !l.some(x => x.id === +at) ? op(at, 'O escolhido saiu da mochila', at) : ''}</select></div>`; }).join('') || '<p style="margin:8px 0 0">Entre em uma conta para escolher.</p>'}</div>`;
  }
  function blocoCiclo() {
    const est = 'width:76px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit';
    const op = (v, t, a) => `<option value="${v}" ${a === v ? 'selected' : ''}>${t}</option>`;
    return barraConta() + `<div class="card"><h3>O que fazer em cada missão</h3><button class="btn" data-ciclotudo style="width:100%;margin:2px 0 6px">Marcar todas como Fazer</button><small style="color:var(--mut)">liga também as poções de energia e a dispensa de soldados · gasta ouro, energia e soldados · menos o sacrifício de Einherjar</small>${TIPOS_CICLO.map(([t, nome, sub, sabe, pad]) => { const v = vc('ciclo_' + t) || pad, a = v === 'fazer' && !sabe ? 'parar' : v;
      return `<div class="campo"><div>${nome}${marca('ciclo_' + t)}<br><small style="color:var(--mut)">${sub}</small></div><select data-c="ciclo_${t}">${sabe ? op('fazer', 'Fazer', a) : ''}${op('pagar', 'Pular (10 ◆)', a)}${op('parar', 'Parar e avisar', a)}</select></div>`; }).join('')}</div>
      ${blocoEquipCiclo()}<div class="card"><h3>Limites</h3><div class="campo"><div>Quantas missões${marca('cicloVezes')}<br><small style="color:var(--mut)">0 = até completar as 200 da semana</small></div><input data-c="cicloVezes" type="number" min="0" max="200" value="${Math.min(200, Math.max(0, +vc('cicloVezes') || 0))}" style="${est}"></div>
      <div class="campo"><div>Máximo de diamantes por dia${marca('cicloPagarMax')}<br><small style="color:var(--mut)">só vinculado, 10 por missão pulada · não usa diamante comum${!(+vc('cicloPagarMax') > 0) && [...TIPOS_CICLO.map(x => 'ciclo_' + x[0]), 'cicloSeFalhar'].some(k => vc(k) === 'pagar') ? ' · <b style="color:#f6c75e">com 0 ele não pula nenhuma</b>' : ''}</small></div><input data-c="cicloPagarMax" type="number" min="0" step="10" value="${Math.max(0, +vc('cicloPagarMax') || 0)}" style="${est}"></div>
      <div class="campo"><div>Se não conseguir fazer uma${marca('cicloSeFalhar')}<br><small style="color:var(--mut)">ex.: sem energia ou sem o item</small></div><select data-c="cicloSeFalhar">${op('parar', 'Parar e avisar', vc('cicloSeFalhar'))}${op('pagar', 'Pular (10 ◆)', vc('cicloSeFalhar'))}</select></div>
      ${sw('cicloPocao', 'Usar poção de energia da mochila', 'quando faltar energia para os monstros da campanha · até 600 por dia')}${sw('cicloDispensar', 'Dispensar tropas para tributar', 'só com a população cheia · dispensa só o que faltar: primeiro as reservas, por último a tropa equipada · não tem volta')}${sw('cicloNasDiarias', 'Usar estas escolhas nas Diárias', 'desligado, as Diárias continuam pulando 5 missões com diamante vinculado')}</div>`;
  }

  // Reino do Céu e guilda: Arena dos Einherjars, Expedição de Einherjar, Caminho do Céu e Reino dos Mimos.
  // Gravado no jogo em 26/12/2026; usa os mesmos pedidos das janelas do jogo.
  // =====================================================================
  async function irCeu(j) {
    for (let t = 0; t < 3; t++) {
      if (cena(j) === 'ceu') return true;
      if (cena(j) === 'batalha') { await esperaCena(j, ['ceu', 'castelo', 'caminhoCeu', 'sala', 'cidade'], 300000); continue; }
      try { if (['sala', 'campanha'].includes(cena(j))) { j.salas.sair(); await dorme(1500); } } catch (_) {}
      try { await (j._irAoCeu ? j._irAoCeu() : j.abrirJanela('irCeu')); } catch (_) {}
      if (await esperaCena(j, 'ceu', 12000)) { await dorme(800); return true; }
    }
    throw new Error('não consegui ir ao Reino do Céu');
  }
  const fecharJanelas = (j, re) => { for (const k of [...(j.janelas ? j.janelas.keys() : [])]) if (re.test(k)) try { j._fecharJanela(k); } catch (_) {} };
  // botão "encerrar agora" da luta de Einherjar: só clica depois que a contagem do próprio jogo libera
  function encerrarAgora(j) {
    const raiz = j.cena && j.cena.raiz; if (!raiz) return false; const fila = [raiz]; let n = 0;
    while (fila.length && n++ < 4000) {
      const o = fila.shift(); if (!o || o.destroyed) continue;
      if ('vip3' in o && o.btn && typeof o._clique === 'function') { if (o.vip3 && o.btn.enable && !((o.restante | 0) > 0)) { try { o._clique(); return true; } catch (_) {} } return false; }
      for (let i = 0; i < (o.numChildren | 0); i++) fila.push(o.getChildAt(i));
    }
    return false;
  }
  // pede a luta, espera ela acabar e a tela voltar. Devolve true/false (venceu/perdeu) ou null se a luta não começou.
  async function lutarE(j, pedir, volta, encerrar) {
    let res = null; const off = j.socket.ao(4103, pk => { try { res = pk.msg.int(1); } catch (_) {} });
    try {
      pedir();
      if (!await esperaCena(j, 'batalha', 15000)) return null;
      let clicou = false;
      for (const t0 = Date.now(); cena(j) === 'batalha' && Date.now() - t0 < 300000; await dorme(400)) if (encerrar && !clicou) clicou = encerrarAgora(j);
      if (!await esperaCena(j, volta, 60000)) throw new Error('a tela não voltou depois da luta');
      await dorme(1200);
      return res !== 2;
    } finally { try { off && off(); } catch (_) {} }
  }
  const valorConfig = async (j, k) => { let t = j.dados.tabelas && j.dados.tabelas.get('ConfigInfo'); if (!t) t = await j.dados.tabela('ConfigInfo'); return t && t[k] ? String(t[k].ConfigValue) : ''; };

  // ---- Arena dos Einherjars: sempre o adversário de menor poder da lista, até acabarem as lutas do dia
  async function etapaArenaEin(c, ativo) {
    const j = c.jogo, t = j.torneioFadas; const segue = () => !ativo || ativo();
    if (!t || (j.jogador.nivel | 0) < 50) throw new Error('Arena dos Einherjars libera no nível 50');
    if (!t.petChallengeCount) throw new Error('monte antes a formação de Einherjar para a arena');
    await irCeu(j);
    let v = 0, d = 0, falhas = 0;
    while (segue() && t.remainCount > 0) {
      if (t.remainTime > 0) {
        const vip = j.jogador.vip; if (vip && vip.isVip && !vip.isExpirt) { t.coolDownChallengeCD(); await dorme(1500); }   // com VIP o jogo zera a espera de graça
        while (segue() && t.remainTime > 0) { status(c, `Arena dos Einherjars: próxima luta em ${t.remainTime}s`); await dorme(1000); }
        continue;
      }
      const r = j.socket.esperar(4611, 6000).catch(() => null); t.requestChallengeData(); if (await r) await dorme(300);
      const alvo = [...t.challengeList].sort((a, b) => a.fightCapacity - b.fightCapacity)[0];
      if (!alvo) { if (++falhas >= 3) throw new Error('a lista de adversários não veio'); await dorme(2000); continue; }
      const antes = t.remainCount;
      status(c, `Arena dos Einherjars: ${alvo.userName} (${(+alvo.fightCapacity).toLocaleString('pt-BR')} de poder) · ${v}V ${d}D · restam ${antes}`);
      const g = await lutarE(j, () => t.sendChallengeCommand(alvo.uuid), 'ceu', true);
      if (g === null) { if (++falhas >= 3) throw new Error('a luta não começou'); await dorme(3000); continue; }
      falhas = 0; if (g) v++; else d++;
    }
    fecharJanelas(j, /^petchallenge/);
    if (!v && !d) throw new JaFeito('sem lutas hoje');
    return `${v} vitória(s) e ${d} derrota(s)`;
  }

  const contratoElfos = j => { try { return !!(j.eventos1.config && j.eventos1.config.KING_CONTRACT && j.eventos1.temReiAtivo(4)); } catch (_) { return false; } };
  // ---- Expedição de Einherjar: a varredura automática do jogo, até a maior fase já vencida
  async function etapaExpedicao(c, ativo) {
    const j = c.jogo, e = j.expedicao, T = e && e.turnInfo; const segue = () => !ativo || ativo();
    if (!e) throw new Error('expedição não disponível');
    const hora = horaJogo(j).getHours();
    if (hora < 1 || hora >= 23) throw new Error('fechada das 23h à 1h');
    await irCeu(j);
    const info = async () => { const r = j.socket.esperar(4964, 6000).catch(() => null); e.sendRemotePetInfo(); const ok = await r; await dorme(300); return ok; };
    if (!await info()) throw new Error('a expedição não respondeu');
    // primeira vez do dia: o jogo só aceita a varredura depois do botão "Iniciar" (confirma a equipe que já está montada)
    if (e.isFrist && !(e.mopupCount > 0)) {
      const eq = e.petListInfo; for (let t = 0; t < 50 && eq.pendentes && eq.pendentes.size; t++) await dorme(200);   // os Einherjars ainda estão carregando
      if (eq.pendentes && eq.pendentes.size) throw new Error('a equipe de Einherjar não carregou; tente de novo');
      if (!(e.enterWarNum > 0)) throw new Error('monte a equipe na Expedição uma vez à mão');
      status(c, 'Expedição de Einherjar: iniciando a de hoje');
      const r = j.socket.esperar(4964, 5000).catch(() => null); e.saveRemotePetInfo(true); await r; await dorme(500);
      if (e.isFrist) await info();
      if (e.isFrist) throw new Error('o jogo não aceitou iniciar a expedição');
    }
    if (!(T.maxTurn > 0)) throw new Error('vença a primeira fase à mão antes: a varredura só repete fases já vencidas');
    if (!(e.mopupCount > 0)) {
      if (T.currTurn > T.maxTurn) throw new JaFeito('já varrida');
      e.mopupList = []; e.sendMopup(T.maxTurn);
      for (let t = 0; t < 40 && !(e.mopupCount > 0); t++) await dorme(200);
      if (!(e.mopupCount > 0)) throw new Error('a varredura não começou');
    }
    const fim = e.mopupCount, ini = T.currTurn, t0 = Date.now(); let ultimo = 0, mudou = Date.now();
    const feita = () => e.mopupList.reduce((m, x) => Math.max(m, x.count | 0), 0);
    await dorme(1500);   // o jogo abre a janela da varredura sozinho
    if (contratoElfos(j)) e.sendMopupOP(8, 1);                                     // contrato dos elfos: acelerar é de graça
    else if (cc(c, 'expedAcelerar') === true && (j.jogador.diamantesVinculados | 0) >= Math.ceil((fim - ini + 1) / 2)) e.sendMopupOP(8, 0);   // 1 vinculado por minuto
    while (segue()) {
      const f = feita(); if (f >= fim) break;
      if (f !== ultimo) { ultimo = f; mudou = Date.now(); }
      if (Date.now() - mudou > 180000 && !await info()) throw new Error('a varredura parou de responder');
      if (Date.now() - mudou > 180000 && !(e.mopupCount > 0)) break;
      status(c, `Expedição de Einherjar: fase ${Math.max(f, ini - 1)} de ${fim}`);
      e.sendMopupOP(10, 0);
      for (let t = 0; t < 25 && segue() && feita() < fim; t++) await dorme(200);
    }
    if (!segue()) throw new Error('parada no meio (o jogo continua varrendo sozinho)');
    if (j.janelas && j.janelas.has('mopup')) fecharJanelas(j, /^mopup$/); else e.sendMopupOP(9, 0);
    await dorme(800); fecharJanelas(j, /^remotepet/);
    return `fases ${ini} a ${fim} em ${Math.max(1, Math.round((Date.now() - t0) / 1000))}s`;
  }

  // ---- Caminho do Céu: explora de 10 em 10 e luta com o chefe de cada portal a 100%
  async function etapaCaminhoCeu(c, ativo) {
    const j = c.jogo; const segue = () => !ativo || ativo();
    const g = (await importar(c, 'dados/caminho_ceu.js')).caminhoCeu(j); await g.carregarTabelas(); const m = g.model;
    if (cena(j) !== 'caminhoCeu') await irCeu(j);
    const r0 = j.socket.esperar(4552, 8000).catch(() => null); g.isFirst = true; g.getData();
    if (!await r0) throw new Error('o Caminho do Céu não respondeu');
    if (!await esperaCena(j, 'caminhoCeu', 20000)) throw new Error('não entrou no Caminho do Céu');
    await dorme(1500);
    const [preco] = (await valorConfig(j, 'skytrial_buy_energy') || '25,100').split(',').map(Number);
    const maxJogo = parseInt(await valorConfig(j, 'skytrial_max_buy_energy'), 10) || 0;
    const querComprar = Math.min(maxJogo, Math.max(0, +cc(c, 'ceuCompras') || 0));
    let buscas = 0, chefes = 0, compras = 0, atual = 0, aviso = ''; const perdeu = new Map();
    async function comprar() {
      if ((m.info.buyEnergyCount | 0) >= querComprar) return false;
      const g2 = j.jogador, tipo = (g2.diamantesVinculados | 0) >= preco ? 2 : cc(c, 'ceuDiamante') === true && (g2.diamantes | 0) >= preco ? 1 : 0;
      if (!tipo) { aviso = 'sem diamante vinculado para comprar energia'; return false; }
      const n = m.info.buyEnergyCount | 0; status(c, `Caminho do Céu: comprando energia (${n + 1} de ${querComprar})`);
      g.buyEnergy(tipo);
      for (let t = 0; t < 30 && (m.info.buyEnergyCount | 0) === n; t++) await dorme(200);
      if ((m.info.buyEnergyCount | 0) === n) { aviso = 'a compra de energia não foi confirmada'; return false; }
      compras++; await dorme(500); return true;
    }
    try {
      while (segue()) {
        const cam = m.toptLayer, lista = m.getLayerInfoByLayerNum(cam).portalList;
        const abertos = lista.filter(p => !p.clear);
        if (!abertos.length) { await dorme(3000); if (m.toptLayer === cam) { aviso = 'todos os portais liberados estão concluídos'; break; } continue; }
        const p = abertos.filter(x => (perdeu.get(x.portalTempId) | 0) < 2).sort((a, b) => b.explorePercen - a.explorePercen)[0];
        if (!p) { aviso = 'perdeu duas vezes para cada chefe que falta'; break; }
        const id = p.portalTempId, total = +p.tempInfo.TotalSearchCount || 0, custo = +p.tempInfo.EnergyCost || 20, falta = total - p.searchCount;
        if (falta > 0) {
          const n = Math.min(10, falta);
          if (m.info.energy < custo * n && await comprar()) continue;
          if (m.info.energy < custo) break;
          if (atual !== id) { m.currentPortalId = id; m.lastLayer = cam; g.explore(3, id, 1); atual = id; await dorme(1200); }
          const antes = p.searchCount, vezes = Math.min(n, Math.floor(m.info.energy / custo));
          status(c, `Caminho do Céu: ${p.tempInfo.PortalName} ${antes}/${total} · energia ${m.info.energy}`);
          g.explore(2, id, vezes);
          for (let t = 0; t < 40 && p.searchCount === antes; t++) await dorme(200);
          if (p.searchCount === antes) throw new Error('a exploração não foi confirmada');
          buscas += p.searchCount - antes; await dorme(1500);   // o tempo da animação do jogo entre uma busca e outra
        } else {
          status(c, `Caminho do Céu: chefe de ${p.tempInfo.PortalName}`);
          if (atual !== id) { m.currentPortalId = id; m.lastLayer = cam; g.explore(3, id, 1); atual = id; await dorme(1200); }
          const v = await lutarE(j, () => g.dekaronBoss(id), ['caminhoCeu', 'ceu'], false);
          for (let t = 0; t < 20 && v && !p.clear; t++) await dorme(300);
          if (p.clear) { chefes++; atual = 0; } else perdeu.set(id, (perdeu.get(id) | 0) + 1);
          if (cena(j) !== 'caminhoCeu') { await g.enterScene(); await esperaCena(j, 'caminhoCeu', 15000); atual = 0; }
        }
      }
    } finally {
      try { m.currentPortalId = 0; if (cena(j) === 'caminhoCeu') { g.exitPortal(); await dorme(500); await irCeu(j); } } catch (_) {}
    }
    if (!buscas && !chefes) throw new JaFeito(aviso || 'sem energia');
    return `${buscas} exploração(ões), ${chefes} chefe(s)` + (compras ? `, ${compras} compra(s) de energia` : '') + (aviso ? ` · ${aviso}` : '');
  }

  // ---- Reino dos Mimos (guilda): ataca soldados abertos que ainda não estão em 100%, na dificuldade escolhida. Nunca compra tentativas.
  const DIF_MIMOS = ['', 'Normal', 'Difícil', 'Pesadelo', 'Inferno'];
  async function etapaMimos(c, ativo) {
    const j = c.jogo, E = j.Escritor; const segue = () => !ativo || ativo();
    if (!temGuilda(j)) throw new Error('sem guilda');
    const dif = Math.min(4, Math.max(1, +cc(c, 'mimosDif') || 1));
    const corpoM = (op, fase = 1, x = -1, y = -1, dific = -1) => new E().int(1, op).int(2, dific).int(5, x).int(6, fase).int(19, y).fim();   // mesma ordem do jogo
    await irCeu(j);
    const tab = await j.dados.tabela('MinosNodeTempInfo'); const no = id => tab[id] || (Array.isArray(tab) ? tab.find(x => +x.Id === id) : null);
    const limite = parseInt(await valorConfig(j, 'Minos_ChallengeCount'), 10) || 0;
    // op 1: a temporada (552) e quantas tentativas já usei (556)
    async function entrada() {
      const eu = j.socket.esperar(556, 8000).catch(() => null);
      const s = await pedirLoja(j, 9729, corpoM(1), 552, m => ({ aberto: m.int(2) === 1, fases: m.subs(5).map(f => ({ id: f.int(1), p: f.int(2), max: f.int(3) })) }), 8000);
      const pk = await eu; if (!s || !pk) throw new Error('o Reino dos Mimos não respondeu');
      return { ...s, usadas: pk.msg.int(1), compradas: pk.msg.int(2) };
    }
    const mapa = fase => pedirLoja(j, 9729, corpoM(3, fase), 554,
      m => m.int(1) === fase ? m.subs(2).map(n => ({ x: n.int(1), y: n.int(2), t: no(n.int(3)), aberto: n.int(4) !== 0, prog: n.int(5) })) : undefined, 8000);
    let v = 0, d = 0, seguidas = 0, falhas = 0, fim = '';
    while (segue()) {
      const s = await entrada(); if (!s.aberto) throw new Error('o Reino dos Mimos está fechado agora');
      const restam = limite + s.compradas - s.usadas; if (restam <= 0) break;
      let alvo = null, fase = null;
      for (const f of s.fases.filter(f => f.p < f.max)) {
        const nos = await mapa(f.id); if (!nos) throw new Error('o mapa do Reino dos Mimos não veio');
        const livres = nos.filter(n => n.t && n.aberto && n.prog < +n.t.NodeValueMax);
        const cand = livres.some(n => [2, 3].includes(+n.t.NodeType)) ? livres.filter(n => [2, 3].includes(+n.t.NodeType)) : livres.filter(n => [4, 5].includes(+n.t.NodeType));
        if (cand.length) { alvo = cand[Math.floor(Math.random() * cand.length)]; fase = f; break; }
      }
      if (!alvo) { fim = 'nenhum alvo aberto abaixo de 100%'; break; }
      status(c, `Reino dos Mimos: ${alvo.t.NodeName} (${Math.floor(100 * alvo.prog / +alvo.t.NodeValueMax)}%) na ${fase.id}ª fase · ${DIF_MIMOS[dif]} · restam ${restam}`);
      const g = await lutarE(j, () => j.socket.enviar(9729, corpoM(5, fase.id, alvo.x, alvo.y, dif)), ['ceu', 'castelo'], false);
      try { if (j.minosModelo) j.minosModelo.voltarEntrada = false; } catch (_) {} fecharJanelas(j, /^minos/);
      if (g === null) { if (++falhas >= 3) throw new Error('a luta não começou'); await dorme(2000); continue; }
      falhas = 0; if (g) { v++; seguidas = 0; } else { d++; if (++seguidas >= 2) { fim = `perdeu 2 seguidas no ${DIF_MIMOS[dif]}: escolha uma dificuldade menor`; break; } }
    }
    j.socket.enviar(9729, corpoM(2)); fecharJanelas(j, /^minos/);
    if (!v && !d) { if (fim) throw new Error(fim); throw new JaFeito('sem tentativas hoje'); }
    if (/^perdeu/.test(fim)) throw new Error(`${v} vitória(s) e ${d} derrota(s) · ${fim}`);
    return `${v} vitória(s) e ${d} derrota(s)` + (fim ? ' · ' + fim : '');
  }
  const ETAPAS_CEU = [['arenaEin', 'Arena dos Einherjars', etapaArenaEin], ['expedicao', 'Expedição de Einherjar', etapaExpedicao], ['caminhoCeu', 'Caminho do Céu', etapaCaminhoCeu]];
  async function loopCeu(c, ativo) {
    const res = [];
    for (const [id, nome, fn] of ETAPAS_CEU) {
      if (!ativo()) return; if (cc(c, 'ceu_' + id) === false) continue;
      status(c, nome + '…');
      try { res.push(`${nome}: ${await fn(c, ativo)}`); } catch (e) { res.push(`${nome}: ${e.message || e}`); if (!(e instanceof JaFeito)) console.warn('[painelLR]', c.nome, nome, e); }
    }
    if (ativo()) { status(c, res.length ? res.join(' · ') : 'nada marcado para fazer'); await irCastelo(c.jogo); }
  }
  async function loopMimos(c, ativo) {
    try { status(c, 'Reino dos Mimos: ' + await etapaMimos(c, ativo)); } catch (e) { status(c, 'Reino dos Mimos: ' + (e.message || e)); }
    if (ativo()) await irCastelo(c.jogo);
  }
  function blocoMimos() {
    const dif = Math.min(4, Math.max(1, +vc('mimosDif') || 1));
    return barraConta() + `<div class="card"><h3>Dificuldade</h3><div class="campo"><div>Modo de ataque${marca('mimosDif')}<br><small style="color:var(--mut)">se perder 2 seguidas, para e avisa</small></div><select data-c="mimosDif">${[1, 2, 3, 4].map(n => `<option value="${n}" ${n === dif ? 'selected' : ''}>${DIF_MIMOS[n]}</option>`).join('')}</select></div>
      <p style="margin:6px 0 0"><small style="color:var(--mut)">Vale também quando roda nas Diárias.</small></p></div>`;
  }
  function blocoCeu() {
    const est = 'width:76px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit';
    return barraConta() + `<div class="card"><h3>O que fazer</h3>${sw('ceu_arenaEin', 'Arena dos Einherjars', 'usa as lutas do dia, sempre contra o mais fraco da lista')}
      ${sw('ceu_expedicao', 'Expedição de Einherjar', 'varredura até a maior fase que você já venceu')}
      ${sw('ceu_caminhoCeu', 'Caminho do Céu', 'explora de 10 em 10 e luta com o chefe quando chega a 100%')}</div>
      <div class="card"><h3>Caminho do Céu</h3><div class="campo"><div>Comprar energia por dia${marca('ceuCompras')}<br><small style="color:var(--mut)">0 a 3 vezes · 25 diamantes cada, 100 de energia · usa os vinculados</small></div><input data-c="ceuCompras" type="number" min="0" max="3" value="${Math.min(3, Math.max(0, +vc('ceuCompras') || 0))}" style="${est}"></div>
      ${sw('ceuDiamante', 'Usar diamante comum se acabar o vinculado', 'só para comprar energia aqui')}</div>
      <div class="card"><h3>Expedição de Einherjar</h3>${sw('expedAcelerar', 'Acelerar com diamante vinculado', '1 por minuto que falta. Com contrato dos elfos é de graça e já acelera sozinho. Sem acelerar leva até 50 minutos, e aí as Diárias pulam a expedição')}</div>`;
  }

  // ---------- Pacote Online e baú de tempo online: coleta assim que a contagem acaba ----------
  setInterval(() => {
    if (cfg.coletarOnline === false) return;
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const j = jogoSync(f); if (!j || !j.jogador || !j.jogador.id || !j.socket.aberto || !['ceu', 'castelo', 'cidade', 'sala'].includes(cena(j))) continue;
        const g = j.jogador, ev = j.eventos1, E = j.Escritor, agora = Date.now(); if (!ev) continue;
        const L = j.__lrOnline || (j.__lrOnline = { bau: 0, pac: 0, ped: 0, erros: 0 });
        // baú ao lado do personagem (5019), com a mesma regra da janela do jogo
        if (agora - L.bau > 60000 && (g.nivel | 0) >= 8 && ev.precisaContarBau() && ev.bauRestanteAgora() === 0) {
          L.bau = agora; const faixa = (g.timeProgress | 0) ? (g.timeGet ? ev.proximaFaixaBau() : 0) : (ev.faixasBau || [])[0] | 0;
          if (faixa >= 0) { j.socket.enviar(5019, new E().int(1, faixa).bool(3, true).fim()); console.info('[painelLR] baú online', g.apelido, faixa); }
        }
        // Pacote Online (atividade tipo 14, 8586: 1 = atualizar, 2 = receber)
        const at = (g.atividades || []).find(a => a.type === 14), es = at && g.atividadesEstado && g.atividadesEstado.get(at.id); if (!es || !es.packs) continue;
        const pk = at.packages.map(p => [p.id, es.packs.get(p.id)]).find(([, s]) => s && s.status !== 2); if (!pk) continue;
        const [id, s] = pk, pedir = (op, a, b) => j.socket.enviar(8586, new E().string(1, a).string(2, b).int(3, op).int(4, 1).fim());
        if (s.status === 1) { if (agora - L.pac > 60000) { L.pac = agora; pedir(2, at.id, id); console.info('[painelLR] pacote online', g.apelido, id); setTimeout(() => { try { pedir(1, '', ''); } catch (_) {} }, 3000); } }
        else if (s.countDown > 0 && agora > s.em + s.countDown * 1000 + 2000 && agora - L.ped > 60000) { L.ped = agora; pedir(1, '', ''); }
      } catch (_) {}
    }
  }, 5000);

  // ---------- Diárias: faz em sequência o que estiver disponível ----------
  // Horários PvP informados: Coliseu 09–11 e 21–23 · Arena 11–13 e 19–21.
  const JANELAS_PVP = [[6, 8, 'Arena'], [9, 11, 'Coliseu'], [11, 13, 'Arena'], [19, 21, 'Arena'], [21, 23, 'Coliseu']];
  const pvpAgora = () => { const h = new Date().getHours(); const x = JANELAS_PVP.find(([a, b]) => h >= a && h < b); return x ? x[2] : null; };
  async function loopDiarias(c, ativo) {
    const j = c.jogo;
    // [rótulo, chave do registro diário (null = sempre checar), disponível?, execução]
    const etapas = [
      ['Bar da Fantasia', 'bar', () => true, etapaBar, [46]],
      ['Arredores', null, () => { const m = j.arqueologia || {}; return (j.jogador.nivel | 0) >= 15 && (((m.comprados | 0) + 30 - (m.explorados | 0)) > 0 || (cc(j.jogador.id, 'arredoresMobs') && mobsFaltam(c) > 0)); }, loopArredores],
      ['Campanha (energia)', null, () => (j.jogador.fadiga | 0) >= 20 || j.mopup.isMopup, loopCampanha],
      ['Missões de recompensa', 'recompensa', () => true, etapaRecompensa, [24]],
      ['Missões de ciclo', 'ciclo', () => true, etapaCiclo, [56]],
      ['Labirinto', 'labirinto', () => !!j.torre && (j.torre.info(0).maxIndex | 0) > 0, c2 => etapaTorre(c2, 0), [23]],
      ['Abismo', 'abismo', () => !!j.torre && (j.torre.info(1).maxIndex | 0) > 0, c2 => etapaTorre(c2, 1)],
      ['Guilda (contribuição e bênção)', 'guilda', () => temGuilda(j), etapaGuilda],
      ['Campanha da guilda', 'campGuilda', () => temGuilda(j), etapaCampanhaGuilda],
      ['Loja da guilda', null, () => temGuilda(j) && querLojaGuilda(c), etapaLojaGuilda],
      ['Arena dos Einherjars', null, () => (j.jogador.nivel | 0) >= 50 && !!j.torneioFadas, etapaArenaEin],
      ['Expedição de Einherjar', 'expedicao', () => (j.jogador.nivel | 0) >= 50 && !!j.expedicao && (contratoElfos(j) || cc(c, 'expedAcelerar') === true) /* sem acelerar leva até 50 min: só pela aba Reino do Céu */, etapaExpedicao],
      ['Caminho do Céu', null, () => (j.jogador.nivel | 0) >= 50, etapaCaminhoCeu],
      ['Reino dos Mimos', null, () => temGuilda(j), etapaMimos],
      ['Multiplayer (Portal dos Heróis)', 'multi', () => (j.jogador.nivel | 0) >= 20 && !!j.salas, etapaMultiplayer, [5]],
      ['Caminho da Glória', 'gloria', () => !!j._caminhoGloria, etapaGloria, [19]],
      ['Planos: 1 julgamento (missão diária)', 'planos', () => !!j.planos, etapaPlanos, [42]],
      ['Fazenda (colher)', 'fazenda', () => !!j.fazenda, etapaFazenda],
      ['Chefão Global', null, () => j.chefeMundial.aberto(), loopChefaoUmaVez],
    ];
    // resumo estruturado: { nome, est: 'espera'|'rodando'|'ok'|'hoje'|'na'|'erro', msg }
    estado.resumo = estado.resumo || {};
    const resumo = estado.resumo[c.id] = etapas.map(([nome]) => ({ nome: typeof nome === 'function' ? nome() : nome, est: 'espera', msg: '' }));
    for (let i = 0; i < etapas.length; i++) {
      const [, chave, disponivel, fn, tipos] = etapas[i]; const it = resumo[i];
      if (!ativo()) { it.est = 'parado'; continue; }
      if (cc(c, 'diaria_' + DIARIAS_IDS[i]) === false) { it.est = 'off'; it.msg = 'desmarcada'; desenhar(); continue; }
      // a lista de atividades do jogo manda: completa → pula; incompleta → faz, mesmo que o painel tenha marcado antes
      const lista = tipos && tipos.length ? tipos.map(t => tarefaFeita(j, t)) : [];
      const listaOk = lista.length && lista.every(x => x !== null);
      if (listaOk && lista.every(Boolean)) { it.est = 'hoje'; it.msg = 'já completo na lista de atividades'; if (chave) marcarHoje(c, chave); desenhar(); continue; }
      if (!listaOk && chave && feitoHoje(c, chave)) { it.est = 'hoje'; it.msg = 'já feito hoje'; desenhar(); continue; }
      let ok = false; try { ok = !!fn && disponivel(); } catch (_) {}
      if (!ok) { it.est = 'na'; it.msg = 'não disponível agora'; desenhar(); continue; }
      it.est = 'rodando'; status(c, 'Diárias → ' + it.nome);
      const t0 = Date.now();
      try { const nota = await fn(c, ativo); if (chave) marcarHoje(c, chave); it.est = 'ok'; it.msg = typeof nota === 'string' && nota ? nota : 'feito em ' + Math.max(1, Math.round((Date.now() - t0) / 1000)) + 's'; console.info('[painelLR]', c.nome, it.nome, 'ok'); }
      catch (e) {
        if (e instanceof JaFeito) { it.est = 'hoje'; it.msg = 'já feito hoje'; if (chave) marcarHoje(c, chave); }
        else { it.est = 'erro'; it.msg = e.message || String(e); console.warn('[painelLR]', c.nome, it.nome, e); }
      }
      desenhar();
      await irCastelo(j);
    }
    const n = k => resumo.filter(r => r.est === k).length;
    status(c, `Diárias concluídas · ${n('ok')} feitas agora · ${n('hoje')} já feitas · ${n('erro')} com erro`);
    placar(c).fim = true;
    if ([...estado.placar.values()].filter(p => p.modo === 'diarias').every(p => p.fim) && rodandoModo('diarias')) { for (const [id, r] of [...porConta]) if (r.modo === 'diarias') porConta.delete(id); atualizarModo(); desenhar(); toast('Diárias concluídas nas contas escolhidas.'); }
  }
  // Chefão dentro das diárias: entra, luta e segue (não fica esperando o próximo).
  async function loopChefaoUmaVez(c, ativo) {
    let feito = false; const ativoUmaVez = () => ativo() && !feito;
    const j = c.jogo; const espera = j.socket.esperar(4103, 600000).then(() => { feito = true; }).catch(() => { feito = true; });
    loopChefao(c, ativoUmaVez); await espera;
  }


  // ---------- Contador das minas dos planos (sem abrir a janela "prêmio do plano de minas") ----------
  // 9527 op 30 → resposta 4978 → jogo.planos.planesResourceList
  const minasEstado = { contas: new Map(), lido: 0 };
  async function atualizarMinas() {
    for (const c of await contas()) {
      try {
        const P = await importar(c, 'castelo/planos_modelo.js');
        // lista de planos (mesma ordem do transmissor) para dar nome e posição
        c.jogo.planos.planesInfoList = null; P.enviarPlanos(c.jogo, P.OP.LISTA);
        for (let i = 0; i < 30 && !Array.isArray(c.jogo.planos.planesInfoList); i++) await dorme(150);
        const planos = new Map((c.jogo.planos.planesInfoList || []).map((p, i) => [p.planesId, { pos: i + 1, nome: (P.tplPlano(c.jogo, p.planesTemId) || {}).PlanesName || 'Plano' }]));
        const veio = c.jogo.socket.esperar(4978, 6000).then(() => true).catch(() => false); P.enviarPlanos(c.jogo, 30); const respondeu = await veio; await dorme(200);
        const lista = (c.jogo.planos.planesResourceList || []).map(m => {
          const ev = P.tplEvento(c.jogo, m.eventId) || {};
          const pl = planos.get(Math.floor(m.layerId / 100)) || { pos: '?', nome: 'Plano ' + Math.floor(m.layerId / 100) };
          return { elite: /elite/i.test(ev.Name || ''), plano: Math.floor(m.layerId / 100), nomePlano: pl.nome, posPlano: pl.pos, andar: m.layerId % 100,
                   coletar: m.canGetCount | 0, prox: Date.now() + m.nextRewardTime * 1000, fim: Date.now() + m.totalLeftTime * 1000 };
        });
        minasEstado.contas.set(c.id, { nome: c.nome, lista });
        if (respondeu) conferirMinas(c, P, pl => (planos.get(pl) || {}).nome);
      } catch (e) { console.warn('[painelLR] minas', c.nome, e); }
    }
    minasEstado.lido = Date.now(); desenharMinas();
  }
  // ---- Aviso "a mina acabou": fica na tela até o jogador confirmar, mesmo se o launcher for fechado e aberto de novo
  // vigia: conta → minas que ainda têm tempo · avisos: o que falta confirmar · ditas: já avisadas e ainda na lista do jogo
  const minasVigia = Object.assign({ contas: {}, avisos: [], ditas: {} }, (() => { try { return JSON.parse(localStorage.getItem('painelLR_minasVigia') || '{}'); } catch (_) { return {}; } })());
  const minasLidas = new Map();
  const salvarVigia = () => { try { localStorage.setItem('painelLR_minasVigia', JSON.stringify(minasVigia)); } catch (_) {} };
  function conferirMinas(c, P, nomeDe) {
    const agora = Date.now(), v = minasVigia.contas[c.id] = minasVigia.contas[c.id] || {}, ditas = minasVigia.ditas[c.id] = minasVigia.ditas[c.id] || {}, vistas2 = new Set();
    minasLidas.set(c.id, agora);
    const avisar = m => { if (cfg.minasAviso !== false) minasVigia.avisos.push({ conta: c.nome, nome: m.nome, plano: m.plano, andar: m.andar, falta: m.falta | 0, t: Math.min(agora, m.fim || agora) }); };
    for (const m of c.jogo.planos.planesResourceList || []) {
      const k = [m.layerId, m.x, m.y].join('_'), pl = Math.floor(m.layerId / 100), antes = v[k] || {}; vistas2.add(k);
      const info = { nome: /elite/i.test((P.tplEvento(c.jogo, m.eventId) || {}).Name || '') ? 'Mina Elite' : 'Mina Comum', plano: nomeDe(pl) || antes.plano || 'Plano ' + pl, andar: m.layerId % 100, fim: m.totalLeftTime > 0 ? agora + m.totalLeftTime * 1000 : antes.fim || agora };
      if (m.totalLeftTime > 0) { v[k] = info; delete ditas[k]; continue; }
      delete v[k]; if (!ditas[k]) { ditas[k] = 1; avisar({ ...info, falta: m.canGetCount | 0 }); }   // tempo em 0: avisa mesmo se ainda falta coletar (coletar tira a mina da lista)
    }
    // sumiu da lista: se o tempo tinha acabado, foi o fim normal dela; se ainda tinha tempo, o plano foi excluído ou perdido (sem aviso)
    for (const k of Object.keys(v)) if (!vistas2.has(k)) { if (agora >= v[k].fim - 90e3) avisar(v[k]); delete v[k]; }
    for (const k of Object.keys(ditas)) if (!vistas2.has(k)) delete ditas[k];
    salvarVigia(); mostrarAvisoMinas();
  }
  function mostrarAvisoMinas() {
    const l = minasVigia.avisos; let f = document.getElementById('lr-aviso-minas');
    if (!l.length) { if (f) f.remove(); return; }
    if (!f) {
      f = document.createElement('div'); f.id = 'lr-aviso-minas';
      f.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:14px/1.45 "Segoe UI",system-ui,sans-serif';
      f.addEventListener('click', e => { if (e.target.closest('[data-ok]')) { minasVigia.avisos = []; salvarVigia(); f.remove(); } });   // só o botão fecha
      document.body.appendChild(f);
    }
    const piso = a => a === 3 ? '1º piso' : a === 9 ? '5º piso' : a === 16 ? 'último piso' : 'andar ' + a;
    f.innerHTML = `<div role="alertdialog" style="width:min(420px,calc(100vw - 32px));max-height:calc(100vh - 60px);display:flex;flex-direction:column;background:#12141b;color:#eee;border:1px solid #f6c75e;border-radius:14px;box-shadow:0 18px 50px #000a;overflow:hidden">
      <div style="padding:14px 18px;background:#191c25;border-bottom:1px solid #2c2f38;font-size:17px;font-weight:700;color:#f6c75e">◆ ${l.length > 1 ? l.length + ' minas de diamante acabaram' : 'Mina de diamante acabou'}</div>
      <div style="overflow:auto">${l.map(m => `<div style="padding:10px 18px;border-top:1px solid #20232b"><b>${esc(m.conta)}</b><div style="color:#c8c8c8">${esc(m.nome)} · ${esc(m.plano)} · ${piso(m.andar)}</div><small style="color:#9aa">acabou em ${new Date(m.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${m.falta ? ` · <b style="color:#f6c75e">falta coletar ${m.falta}×</b>` : ''}</small></div>`).join('')}</div>
      <div style="padding:12px 18px;border-top:1px solid #2c2f38;color:#c8c8c8">O tempo chegou a zero.${l.some(m => m.falta) ? ' Colete o que falta.' : ''}</div>
      <div style="padding:0 18px 16px"><button data-ok style="width:100%;background:#bd1422;color:#fff;border:0;border-radius:8px;padding:11px 20px;font-weight:700;font-size:15px;cursor:pointer">Confirmar</button></div></div>`;
  }
  let vigiando = false;
  async function vigiarMinas() {
    if (vigiando || coletando || cfg.minasAviso === false) return; vigiando = true;
    try {
      for (const c of await contas()) {
        const lido = Date.now() - (minasLidas.get(c.id) || 0), venceu = Object.values(minasVigia.contas[c.id] || {}).some(m => m.fim <= Date.now());
        if (lido < (venceu ? 60e3 : 10 * 60e3) || !c.jogo.planos || !c.jogo.socket) continue;
        minasLidas.set(c.id, Date.now());
        try {
          const P = await importar(c, 'castelo/planos_modelo.js');
          const veio = c.jogo.socket.esperar(4978, 6000).then(() => true).catch(() => false); P.enviarPlanos(c.jogo, P.OP.MINAS);
          if (!await veio) continue; await dorme(200);
          for (const t of ['PlanesEvents', 'PlanesTemplate']) if (c.jogo.dados.tabelas && !c.jogo.dados.tabelas.get(t)) await c.jogo.dados.tabela(t);   // nomes da mina e do plano
          const pls = c.jogo.planos.planesInfoList || [];
          conferirMinas(c, P, id => { const p = pls.find(x => x.planesId === id); return p && (P.tplPlano(c.jogo, p.planesTemId) || {}).PlanesName; });
        } catch (e) { console.warn('[painelLR] aviso das minas', c.nome, e); }
      }
    } finally { vigiando = false; }
  }
  setTimeout(() => { try { mostrarAvisoMinas(); } catch (_) {} }, 6000);   // avisos que ficaram sem confirmar
  setInterval(vigiarMinas, 20e3);
  // Coleta todas as minas de todas as contas (9527 op 31 [layerId,x,y]) — igual ao botão da janela, sem entrar no plano
  let coletando = false;
  async function coletarMinas(silencioso) {
    if (coletando) return; coletando = true; let total = 0, contasN = 0;
    try {
      for (const c of await contas()) {
        try {
          const P = await importar(c, 'castelo/planos_modelo.js');
          P.enviarPlanos(c.jogo, P.OP.MINAS); await dorme(1200);
          let n = 0;
          for (const m of c.jogo.planos.planesResourceList || []) {
            if ((m.canGetCount | 0) <= 0) continue;
            P.enviarPlanos(c.jogo, P.OP.COLETAR, [m.layerId, m.x, m.y]); n += m.canGetCount | 0; await dorme(600);
          }
          if (n) { total += n; contasN++; }
        } catch (e) { console.warn('[painelLR] coletar minas', c.nome, e); }
      }
    } finally { coletando = false; }
    if (total || !silencioso) toast(total ? `Minas: ${total} coleta(s) em ${contasN} conta(s).` : 'Nenhuma mina com prêmio para coletar agora.');
    await atualizarMinas();
  }
  setInterval(() => { if (cfg.minasAuto) coletarMinas(true); }, 10 * 60e3);

  const mmss = ms => { ms = Math.max(0, ms / 1000 | 0); const h = ms / 3600 | 0, m = (ms % 3600) / 60 | 0, s2 = ms % 60;
    return (h ? h + 'h' : '') + String(m).padStart(h ? 2 : 1, '0') + 'm' + (h ? '' : String(s2).padStart(2, '0') + 's'); };

  // Bot de Planos — fase 1: abrir plano médio, explorar o 1º piso até o olho, checar a mina.
  // Uso (na página): await window.__botPlanos(jogo, modPlanos, {log})
  const criarBotPlanos = async function (j, P, opt = {}) {
    const log = opt.log || ((...a) => console.info('[botPlanos]', ...a));
    const pm = j.planos;
    const dorme = ms => new Promise(r => setTimeout(r, ms));
    const cena = () => (j.cena && j.cena.raiz && j.cena.raiz.name) || '';
    const tipoEv = c => { const ev = c && c.eventId ? P.tplEvento(j, c.eventId) : null; return ev ? +ev.EventType : 0; };
    const nomeEv = c => { const ev = c && c.eventId ? P.tplEvento(j, c.eventId) : null; return ev ? ev.Name : ''; };
    const W = () => pm.planesWarInfo;
    const grade = () => W().gridArr || [];
    const celula = (x, y) => grade().find(c => c.x === x && c.y === y);
    const tamanho = () => { const cam = P.tplCamada(j, W().layerTempId); return (cam && cam.Size || '10_10').split('_').map(Number); };
    // Tipos (pela quantidade de pisos do plano). Índices de piso = layerId - planesId*100, na ordem da tabela PlanesLayer:
    //  5 pisos (atual/secundário): 1 = 1º piso, 3 = olho do 1º piso
    // 11 pisos (baixo/médio): 1, 2 chave, 3 olho, 4-7 = pisos 2-5 (5→6 é de ouro), 9 = olho do 5º piso
    // 17 pisos (grande): igual até 7 (olho 9), depois 10/11 → 12 (11→12 de ouro) → 13 → 15, 16 = olho do 15
    const TIPOS_PLANO = {
      atual:  { nome: 'atual',  itens: [2131073, 2131074, 2131075, 2131076, 2131077, 2131078] },
      baixo:  { nome: 'baixo',  itens: [2131079, 2131080, 2131081, 2131082, 2131083, 2131084] },
      medio:  { nome: 'médio',  itens: [2131085, 2131086, 2131087, 2131088, 2131089, 2131090] },
      grande: { nome: 'grande', itens: [2131091, 2131092, 2131093, 2131094, 2131095, 2131096] },
    };
    const ITENS_MEDIO = TIPOS_PLANO.medio.itens;
    function layout(nPisos) {
      if (nPisos <= 5) return { olhos: [{ de: 1, sala: 3 }], cadeia: [1], ouro: [] };
      if (nPisos <= 11) return { olhos: [{ de: 1, sala: 3 }, { de: 7, sala: 9 }], cadeia: [1, 4, 5, 6, 7], ouro: [5] };
      return { olhos: [{ de: 1, sala: 3 }, { de: 7, sala: 9 }, { de: 15, sala: 16 }], cadeia: [1, 4, 5, 6, 7, 10, 11, 12, 13, 15], ouro: [5, 11] };
    }
    const nPisosDe = pl => (pl && pl.planesLayerList && pl.planesLayerList.length) || 11;
    const TRANSMISSORES = { normal: [61, 62], ouro: [71, 72], secundario: [91, 92], olho: [8] };
    const MINA_ELITE = /elite/i;

    async function lista() {
      pm.planesInfoList = null; P.enviarPlanos(j, P.OP.LISTA);
      const t0 = Date.now(); while (Date.now() - t0 < 6000 && !Array.isArray(pm.planesInfoList)) await dorme(150);
      return pm.planesInfoList || [];
    }
    async function esperarPos(x, y, ms = 6000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) { const w = W(); if (w.posX === x && w.posY === y) return true; if (cena() === 'batalha') return false; await dorme(50); }
      return false;
    }
    // passável: conhecido, aberto, sem parede/evento (eventos só quando são o alvo)
    const TESOUROS = [10, 11, 15]; const coletados = new Set();
    // opção: conquistar o Protetor de cada piso (derrotar = ocupar a camada). Desligado: só luta se for a única passagem.
    const ALVOS_EXTRAS = opt.protetor ? [...TESOUROS, 14] : TESOUROS;
    const PASSAVEIS = [10, 11, 15, 998];   // baú de prata, tesouros perdidos e a base de entrada: pode pisar
    const SAIDAS = [3, 62, 72, 92]; const saida = c => !!c && SAIDAS.includes(tipoEv(c));   // volta para o outro piso: dá para passar por cima; só funciona se clicar nela
    const livre = c => c && (!c.eventId || PASSAVEIS.includes(tipoEv(c)) || saida(c));
    const vizinhos = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];

    // BFS pelos quadrados conhecidos e livres; devolve {dist, pai}
    function bfs() {
      const w = W(); const [Wd, Hd] = tamanho();
      const ini = w.posX + ',' + w.posY; const dist = new Map([[ini, 0]]); const pai = new Map(); const fila = [[w.posX, w.posY]];
      while (fila.length) {
        const [x, y] = fila.shift();
        for (const [nx, ny] of vizinhos(x, y)) {
          if (nx < 0 || ny < 0 || nx >= Wd || ny >= Hd) continue;
          const k = nx + ',' + ny; if (dist.has(k)) continue;
          const c = celula(nx, ny); if (!livre(c)) continue;
          dist.set(k, dist.get(x + ',' + y) + 1); pai.set(k, x + ',' + y); fila.push([nx, ny]);
        }
      }
      return { dist, pai };
    }
    function caminho(pai, alvo) { const r = []; let k = alvo; while (pai.has(k)) { r.unshift(k.split(',').map(Number)); k = pai.get(k); } return r; }

    // Anda quadrado por quadrado (o jogo recusa clique longe depois de pular de piso pelo mapa).
    // Cada passo: ANDAR [de x,y, para x,y]. Ao chegar no destino: ANDAR [x,y] (é isso que ativa evento/transmissor).
    async function umPasso(x, y) {
      if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
      const w = W(); const de = [w.posX, w.posY];
      P.enviarPlanos(j, P.OP.ANDAR, [de[0], de[1], x, y]); passosDados++;
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) { if (W().posX === x && W().posY === y) return true; if (cena() === 'batalha') return false; await dorme(40); }
      return false;
    }
    async function chegar(n0 = 1e9) {
      const w = W(); const c0 = celula(w.posX, w.posY), ev0 = c0 && c0.eventId; P.enviarPlanos(j, P.OP.ANDAR, [w.posX, w.posY]);
      // até 900 ms, mas sai assim que o servidor responde: luta, janela de evento ou o quadrado mudou
      // quadrado vazio: não há o que ativar, só espera o mapa em volta aparecer
      if (!ev0) { for (const t = Date.now(); Date.now() - t < 200 && grade().length <= n0; await dorme(25)) if (cena() === 'batalha') { log('luta'); await depoisDaLuta(); return; } return; }
      const t0 = Date.now(); await dorme(120);
      while (Date.now() - t0 < 900) { if (cena() === 'batalha' || [...j.janelas.keys()].includes('planos:evento')) break; const c1 = celula(w.posX, w.posY); if (ev0 && (!c1 || c1.eventId !== ev0)) break; await dorme(50); }
      if (cena() === 'batalha' || await esperarCena('batalha', 250)) { log('luta'); await depoisDaLuta(); }
    }
    // revisar: para no meio do caminho assim que o mapa revela algo novo, para refazer a rota
    async function passo(x, y, ativar = false, revisar = false) {
      const w = W(); if (w.posX === x && w.posY === y) { if (ativar) await chegar(); return true; }
      const { dist, pai } = bfs();
      let rota;
      if (dist.has(x + ',' + y)) rota = caminho(pai, x + ',' + y);
      else { // destino com evento: vai até um vizinho livre e dá o último passo
        const viz = vizinhos(x, y).map(([a, b]) => a + ',' + b).filter(k => dist.has(k)).sort((a, b) => dist.get(a) - dist.get(b))[0];
        if (viz === undefined) return false;
        rota = [...caminho(pai, viz), [x, y]];
      }
      let n0 = grade().length;
      for (const [px, py] of rota) {
        n0 = grade().length;
        if (!await umPasso(px, py)) { if (cena() === 'batalha') { log('luta no caminho'); await depoisDaLuta(); } return false; }
        if (revisar && grade().length > n0) return true;
      }
      if (!ativar && saida(celula(x, y))) return true;   // parou em cima de uma saída só de passagem: não clica nela
      await chegar(n0);
      return true;
    }
    async function depoisDaLuta() {
      await esperarCena('planos', 300000);
      // a carta do prêmio aparece logo depois da volta; espera ela (até 1,5 s) em vez de 2 s fixos
      for (let i = 0; i < 30 && !([...j.janelas.keys()].includes('planos:evento')); i++) await dorme(50);
      if ([...j.janelas.keys()].includes('planos:evento')) { P.enviarPlanos(j, P.OP.CARTA, [2, 1]); for (let i = 0; i < 25 && [...j.janelas.keys()].includes('planos:evento'); i++) await dorme(60); await dorme(250); try { j._fecharJanela('planos:evento'); } catch (_) {} }
      else await dorme(300);
    }
    async function irPor(pontos) { if (!pontos.length) return true; const [x, y] = pontos[pontos.length - 1]; return passo(x, y); }
    async function pisarEm(c) { return passo(c.x, c.y, true); }

    // Explora até achar um evento dos tipos pedidos; evita julgamentos.
    let julgamentosLutados = 0; const varridos = new Map();
    // ---------- Onde cada coisa aparece (mapa feito pelos jogadores, medido num piso 12×12) ----------
    // Protetor e transmissor secundário: até 3 quadrados para os lados do castelo e até 2 abaixo dele.
    // Transmissor normal: metade de baixo. De ouro: metade de baixo, quase sempre nas 2 primeiras linhas dela.
    // Olho: mais chance na faixa do castelo para baixo e no terço de baixo inteiro. Chefe da chave e baús: aleatório.
    let passosDados = 0;
    function base() {
      const b = grade().find(c => tipoEv(c) === 998 || c.frontBase); if (b) return { x: b.x, y: b.y };
      const [Wd] = tamanho(), w = W(); if (w.posY <= 1 && Math.abs(w.posX - (Wd - 1) / 2) <= 2) return { x: w.posX, y: w.posY };
      return { x: (Wd - 1) >> 1, y: 0 };
    }
    // devolve quanto vale procurar no quadrado: 0 = não aparece ali, 1 = mais provável
    function regiaoDe(tipos) {
      const b = base(), [, Hd] = tamanho(), meio = Math.floor(Hd / 2);
      if (tipos.includes(14) || tipos.includes(91)) return (x, y) => Math.abs(x - b.x) <= 3 && y >= b.y && y <= b.y + 2 ? 1 : 0;
      if (tipos.includes(71)) return (x, y) => y < meio ? 0 : y <= meio + 1 ? 1 : 0.4;
      if (tipos.includes(61)) return (x, y) => y >= meio ? 1 : 0;
      if (tipos.includes(8)) return (x, y) => Math.abs(x - b.x) <= 2 || y >= Math.floor(Hd * 2 / 3) ? 1 : 0.3;
      return null;
    }
    // Monstros são parede enquanto existir outro jeito de chegar, contando a parte escura do mapa como passagem possível.
    // Só quando o objetivo está mesmo fechado o bot luta, e com o monstro que leva até ele com menos lutas.
    const tentativas = new Map(); const chaveMonstro = c => W().layerId + ':' + c.x + ',' + c.y;
    const barreira = c => !!c && [2, 13, 14].includes(tipoEv(c)) && !c.occupied && (tentativas.get(chaveMonstro(c)) | 0) < 2;
    const mapaVisto = () => new Map(grade().map(c => [c.x + ',' + c.y, c]));
    // objetivos da busca: o alvo já visto, ou os quadrados escuros onde ele pode estar (com o "desconto" de cada um)
    function metas(alvo, peso) {
      if (alvo) return [[alvo.x, alvo.y, 0]];
      const [Wd, Hd] = tamanho(), v = mapaVisto(), r = [];
      for (let y = 0; y < Hd; y++) for (let x = 0; x < Wd; x++) if (!v.has(x + ',' + y)) { const p = peso ? peso(x, y) : 1; if (p > 0) r.push([x, y, (1 - p) * 5]); }
      return r;
    }
    // distância de cada quadrado até a meta mais próxima, andando só por quadrado livre ou escuro
    function distanciaAte(lista) {
      const [Wd, Hd] = tamanho(), v = mapaVisto(), dist = new Map(), filas = [];
      const poe = (k, d) => { if (d >= (dist.has(k) ? dist.get(k) : 1e9)) return; dist.set(k, d); (filas[Math.ceil(d)] = filas[Math.ceil(d)] || []).push(k); };
      for (const [x, y, c] of lista) poe(x + ',' + y, c);
      for (let n = 0; n < filas.length; n++) for (let i = 0; filas[n] && i < filas[n].length; i++) {
        const k = filas[n][i], d = dist.get(k); if (Math.ceil(d) !== n) continue; const [x, y] = k.split(',').map(Number);
        for (const [a, b] of vizinhos(x, y)) { if (a < 0 || b < 0 || a >= Wd || b >= Hd) continue; const q = a + ',' + b, c = v.get(q); if (c && !livre(c)) continue; poe(q, d + 1); }
      }
      return dist;
    }
    // melhor quadrado para andar: perto de mim, no rumo do objetivo e que revela mais mapa
    function melhorFronteira(dist, lista, peso, maxFalta) {
      const [Wd, Hd] = tamanho(), v = mapaVisto(), ate = distanciaAte(lista); let melhor = null;
      for (const [k, d] of dist) {
        if (d === 0 || !ate.has(k)) continue;
        const [x, y] = k.split(',').map(Number); let ganho = 0, abre = false;
        for (const [a, b] of vizinhos(x, y)) if (a >= 0 && b >= 0 && a < Wd && b < Hd && !v.has(a + ',' + b)) { abre = true; ganho += peso ? peso(a, b) : 1; }
        if (!abre) continue;
        const falta = ate.get(k); if (maxFalta && falta > maxFalta) continue;
        const custo = d + falta * 1.5 - ganho * 0.6 + (saida(v.get(k)) ? 2 : 0); if (!melhor || custo < melhor.custo) melhor = { custo, x, y };
      }
      return melhor;
    }
    // Objetivo fechado: rota com o menor número de lutas (e depois de passos) até ele. Devolve o primeiro monstro dessa rota, ou null.
    const INSISTIR = 30;
    function monstroQueAbre(lista) {
      const [Wd, Hd] = tamanho(), v = mapaVisto(), w = W(), ini = w.posX + ',' + w.posY, fim = new Map(lista.map(([x, y, c]) => [x + ',' + y, c]));
      const custo = new Map([[ini, 0]]), pai = new Map(), feito = new Set(); let melhor = null;
      for (;;) {
        let k = null, c = 1e9; for (const [q, n] of custo) if (!feito.has(q) && n < c) { c = n; k = q; }
        if (k === null || (melhor && c >= melhor.c)) break; feito.add(k);
        if (fim.has(k) && k !== ini) { const t = c + fim.get(k); if (!melhor || t < melhor.c) melhor = { c: t, k }; }
        const [x, y] = k.split(',').map(Number);
        for (const [a, b] of vizinhos(x, y)) {
          if (a < 0 || b < 0 || a >= Wd || b >= Hd) continue; const q = a + ',' + b, cel = v.get(q), luta = barreira(cel) && !fim.has(q);
          if (cel && !luta && !livre(cel) && !fim.has(q)) continue;
          const n = c + (luta ? 1000 : cel ? 1 : 1.5); if (n < (custo.has(q) ? custo.get(q) : 1e9)) { custo.set(q, n); pai.set(q, k); }
        }
      }
      if (!melhor) return null;
      for (const [x, y] of caminho(pai, melhor.k)) { const cel = v.get(x + ',' + y); if (!cel) return null; if (barreira(cel) && !fim.has(x + ',' + y)) { const rota = caminho(pai, melhor.k); return { c: cel, lutas: rota.filter(([a, b]) => barreira(v.get(a + ',' + b)) && !fim.has(a + ',' + b)).length, passos: rota.length }; } }
      return null;
    }
    async function abrirPassagem(c) {
      // o mapa pode chegar atrasado: espera um pouco e, se apareceu quadrado novo, refaz a conta antes de lutar
      const n0 = grade().length; for (let i = 0; i < 12; i++) { await dorme(50); if (grade().length > n0) return; }
      const k = chaveMonstro(c); tentativas.set(k, (tentativas.get(k) | 0) + 1);
      log('único caminho: lutando com', nomeEv(c), 'em', c.x, c.y);
      const eraJulgamento = tipoEv(c) === 2, ev0 = c.eventId;   // lido antes: depois da luta o quadrado some
      await pisarEm(c);
      const agora = celula(c.x, c.y);
      if (agora && agora.eventId === ev0 && await esperarCena('batalha', 6000)) await depoisDaLuta();
      const depois = celula(c.x, c.y); if (eraJulgamento && (!depois || depois.eventId !== ev0)) julgamentosLutados++;
    }
    async function explorarAte(tipos, limiteEnergia = 300, preferir = null, opcoes = {}) {
      const e0 = pm.energyLeft, passos0 = passosDados; const peso = regiaoDe(tipos); let lutasRegiao = 0;
      for (let iter = 0; iter < 300; iter++) {
        if (cena() !== 'planos') throw new Error('saiu do plano');
        if (opcoes.parar && opcoes.parar()) return null;
        const alvo = grade().find(c => tipos.includes(tipoEv(c)));
        const { dist, pai } = bfs();
        // tesouros visíveis: coleta todos (pode abrir batalha — prêmio especial — normal)
        const tesouro = !opcoes.semTesouros && (opcoes.comTesouros || !tipos.includes(P.EV.MINA)) && grade().filter(c => ALVOS_EXTRAS.includes(tipoEv(c)) && !coletados.has(c.x + ',' + c.y + ',' + W().layerId))
          .map(c => ({ c, d: Math.min(...vizinhos(c.x, c.y).map(([a, b]) => dist.get(a + ',' + b) ?? 1e9), dist.get(c.x + ',' + c.y) ?? 1e9) }))
          .filter(o => o.d < 1e9).sort((a, b) => a.d - b.d)[0];
        if (tesouro) {
          coletados.add(tesouro.c.x + ',' + tesouro.c.y + ',' + W().layerId);
          log(tipoEv(tesouro.c) === 14 ? 'conquistando' : 'coletando', nomeEv(tesouro.c), 'em', tesouro.c.x, tesouro.c.y);
          await pisarEm(tesouro.c); if (cena() === 'batalha') await depoisDaLuta();
          if (opcoes.parar && opcoes.parar()) return null;
          continue;
        }
        if (alvo && opcoes.varrer) {
          // sala do olho: antes de ir à mina, descobre os quadrados escondidos (podem ter baús)
          const [Wv, Hv] = tamanho(); let fr = null;
          for (const [k, d] of dist) { if (d === 0) continue; const [x, y] = k.split(',').map(Number);
            if (vizinhos(x, y).some(([nx, ny]) => nx >= 0 && ny >= 0 && nx < Wv && ny < Hv && !celula(nx, ny)) && (!fr || d < fr.d)) fr = { d, x, y }; }
          if (fr && (varridos.get(W().layerId) || 0) < 12) { varridos.set(W().layerId, (varridos.get(W().layerId) || 0) + 1); await passo(fr.x, fr.y); continue; }
        }
        if (alvo) {
          // chegar num vizinho livre do alvo e pisar nele
          const viz = vizinhos(alvo.x, alvo.y).map(([x, y]) => x + ',' + y).filter(k => dist.has(k)).sort((a, b) => dist.get(a) - dist.get(b))[0];
          if (viz !== undefined) { await irPor(caminho(pai, viz)); return alvo; }
        }
        // 1º: um quadrado livre no rumo do alvo (ou da região onde ele aparece)
        const [Wd, Hd] = tamanho(), perto = !!opcoes.soRegiao, M = alvo || peso ? metas(alvo, peso) : null;
        if (perto && passosDados - passos0 >= opcoes.maxPassos + (alvo ? 12 : 0)) return null;
        let melhor = M && M.length ? melhorFronteira(dist, M, peso, perto ? (alvo ? 11 : 7) : 0) : null;
        // já andou bastante: só vale a área onde o alvo costuma ficar. Se ela está fechada, conta como caminho fechado em vez de varrer o resto do piso
        let alvoLuta = M;
        if (!alvo && !perto && M && passosDados - passos0 >= INSISTIR) {
          const provavel = M.filter(q => q[2] === 0);
          if (provavel.length) {
            const f = melhorFronteira(dist, provavel, peso, 0);
            if (f) melhor = f; else { const m = monstroQueAbre(provavel); if (m && m.lutas <= 1 && m.passos <= 14) { melhor = null; alvoLuta = provavel; } }
          }
        }
        // 2º: não há como chegar lá sem lutar → o monstro que abre o caminho com menos lutas
        if (!melhor && M && M.length) {
          const m = monstroQueAbre(alvoLuta);
          if (m && (!perto || alvo || (m.lutas <= 1 && m.passos <= 12 && !lutasRegiao))) {
            lutasRegiao++; await abrirPassagem(m.c);
            if (opcoes.pararNoJulgamento && julgamentosLutados) return m.c; if (opcoes.parar && opcoes.parar()) return m.c; continue;
          }
        }
        if (perto && !melhor) return null;   // área fixa toda vista: não gasta energia no resto do piso
        // 3º: qualquer quadrado que revele mapa
        if (!melhor) for (const [k, d] of dist) {
          if (d === 0) continue;
          const [x, y] = k.split(',').map(Number);
          const desconhecidos = vizinhos(x, y).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < Wd && ny < Hd && !celula(nx, ny)).length;
          if (!desconhecidos) continue;
          const custo = d - desconhecidos * 0.6 + (preferir ? preferir(x, y, Wd, Hd) : 0);
          if (!melhor || custo < melhor.custo) melhor = { custo, x, y };
        }
        // 4º: tudo o que era livre já foi visto → luta para abrir o resto do piso
        if (!melhor) {
          const m = monstroQueAbre(metas(null, null)); if (!m) { const n0 = grade().length; for (let i = 0; i < 40 && grade().length === n0; i++) await dorme(100); if (grade().length > n0) continue; throw new Error('nada mais para explorar'); }
          await abrirPassagem(m.c);
          if (opcoes.pararNoJulgamento && julgamentosLutados) return m.c; if (opcoes.parar && opcoes.parar()) return m.c; continue;
        }
        if (e0 - pm.energyLeft > limiteEnergia) throw new Error('limite de energia do piso atingido');
        await passo(melhor.x, melhor.y, false, true);
        await dorme(40);
      }
      throw new Error('exploração não terminou');
    }
    // Opção "Conquistar protetores": antes de sair de um piso, procura o Protetor dele e luta (derrotar = ocupar a camada).
    // Uma vez por piso; se o piso não tem protetor (ou já foi conquistado), desiste sem gastar muita energia.
    const pisosProtetor = new Set();
    async function protetorDoPiso() {
      if (!opt.protetor || cena() !== 'planos') return;
      const lid = W().layerId | 0; if (!lid || pisosProtetor.has(lid)) return;
      pisosProtetor.add(lid);
      // piso que já é meu: o protetor dele já foi derrotado
      const info = pm.getPlanesLayerInfoById ? pm.getPlanesLayerInfoById(lid) : null;
      if (info && info.occupyUserId && (info.occupyUserId | 0) === (j.jogador.id | 0)) return;
      // o Protetor é fixo perto do castelo (3 para cada lado, até 2 abaixo): só procura ali e desiste assim que essa área foi vista
      const b = base(), w = W(), antes = passosDados;
      let p = null;
      try { p = await explorarAte([14], 160, null, { semTesouros: true, soRegiao: true, maxPassos: 24 + Math.abs(w.posX - b.x) + Math.abs(w.posY - b.y) }); }
      catch (e) { if (/parado/.test(e.message)) throw e; log('piso', lid % 100, 'sem protetor à vista (' + e.message + ')'); return; }
      if (!p) { log('piso', lid % 100, 'sem protetor perto do castelo (' + (passosDados - antes) + ' passos)'); return; }
      log('protetor do piso', lid % 100 + ':', nomeEv(p), 'em', p.x, p.y);
      await pisarEm(p);   // a luta e a carta já são tratadas aqui dentro (chegar → depoisDaLuta)
      if (cena() === 'batalha') await depoisDaLuta();
      log('✔ protetor do piso', lid % 100, 'derrotado');
    }
    async function esperarCena(n, ms = 300000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (cena() === n) return true; await dorme(ms <= 1000 ? 50 : 200); } return cena() === n; }
    async function pisar(c) { await pisarEm(c); await dorme(250); }
    async function entrar(planesId, layerId) {
      // se está dentro de OUTRO plano, sai antes de transmitir
      if (cena() === 'planos' && Math.floor((W().layerId | 0) / 100) !== planesId) await sair();
      if (cena() !== 'planos') { P.enviarPlanos(j, P.OP.TRANSMITIR, [planesId]); await esperarCena('planos', 20000); await dorme(1500); }
      if (layerId && W().layerId !== layerId) { P.enviarPlanos(j, P.OP.CAMADA, [layerId]); for (let i = 0; i < 60 && W().layerId !== layerId; i++) await dorme(60); await dorme(400); }
    }

    async function sair() { if (cena() === 'planos') { try { j._fecharJanela('planos:evento'); } catch (_) {} j.cena.sairDoPlano(); await esperarCena('castelo', 15000); } }

    async function abrirPlano(tipo = 'medio') {
      const T = TIPOS_PLANO[tipo] || TIPOS_PLANO.medio;
      const antes = new Set((await lista()).map(p => p.planesId));
      if (antes.size >= (pm.maxPlanesCount || 2)) throw new Error('limite de planos abertos');
      const it = j.mochila.geral().find(i => T.itens.includes(i.templateId));
      if (!it) throw new Error('sem Coordenações do Plano ' + T.nome + ' na bolsa');
      log('abrindo', (j.mochila.template(it.templateId) || {}).TemplateName);
      j.socket.enviar(5006, new (j.Escritor)().int(1, it.pos | 0).int(2, 1).int(3, 1).string(4, '').int(5, 0).fim());
      await dorme(1500);
      const novo = (await lista()).find(p => !antes.has(p.planesId));
      if (!novo) throw new Error('plano não abriu');
      return novo;
    }
    const abrirPlanoMedio = () => abrirPlano('medio');

    // sala do olho: varre e coleta os baús (prata, tesouros perdidos…) e só então devolve a mina
    async function minaDaSalaDoOlho() {
      const mina = await explorarAte([P.EV.MINA], 120, null, { comTesouros: true, varrer: true });
      // um último olhar: baú que apareceu no caminho
      const resta = grade().filter(c => TESOUROS.includes(tipoEv(c)) && !coletados.has(c.x + ',' + c.y + ',' + W().layerId));
      if (resta.length) return explorarAte([P.EV.MINA], 60, null, { comTesouros: true });
      return mina;
    }
    // Fase 1: piso 1 → olho → mina. Devolve 'elite' | 'comum'.
    async function piso1(plano, ocuparSempre = false) {
      const base = plano.planesId * 100;
      await entrar(plano.planesId, base + 1);
      log('explorando o 1º piso do plano', plano.planesId);
      await protetorDoPiso();   // sempre: mesmo que o plano seja excluído depois por não ter mina elite
      const olho = await explorarAte(TRANSMISSORES.olho);
      log('olho em', olho.x, olho.y); await pisar(olho);
      for (let i = 0; i < 60 && W().layerId !== base + 3; i++) await dorme(100);
      await dorme(500);
      // a sala do olho (3×3): coleta todos os baús primeiro, depois vai à mina
      const mina = await minaDaSalaDoOlho();
      const elite = MINA_ELITE.test(nomeEv(mina));
      log('mina', nomeEv(mina));
      if (elite || ocuparSempre) { await pisarEm(mina); await dorme(600); }
      return elite ? 'elite' : 'comum';
    }

    async function excluir(planesId) {
      await sair();
      log('excluindo plano', planesId, '(1º piso sem mina elite)');
      P.enviarPlanos(j, P.OP.DESISTIR, [planesId]); await dorme(2000);
      if ((await lista()).some(p => p.planesId === planesId)) throw new Error('não excluiu — a conta pede senha secundária? digite no jogo e rode de novo');
    }
    // Ciclo: abre plano médio → 1º piso → olho; sem elite, exclui e tenta outro.
    async function buscarElite(maxPlanos = 5, tipo = 'medio', exigirElite = true) {
      for (let n = 1; n <= maxPlanos; n++) {
        if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
        const plano = await abrirPlano(tipo);
        const r = await piso1(plano, !exigirElite);
        if (r === 'elite') { log('✔ mina ELITE ocupada no plano', plano.planesId); return plano; }
        if (!exigirElite) { log('✔ mina comum ocupada no plano', plano.planesId, '(elite não exigida)'); return plano; }
        await excluir(plano.planesId);
      }
      throw new Error('não achou elite em ' + maxPlanos + ' planos');
    }


    // ---------- Fase 2: chave dourada e pisos 2 → 5 ----------
    // Tipos: 61 transmissor normal (sobe) · 62 volta · 71 transmissor de ouro (precisa chave) · 72 volta
    //        91 transmissor secundário (piso da chave) · 92 volta · 1 chefes nomeados (dropam a chave, ~100 de energia) · 8 olho
    async function irCamada(layerId) {
      if (W().layerId === layerId) return;
      P.enviarPlanos(j, P.OP.CAMADA, [layerId]);
      for (let i = 0; i < 90 && W().layerId !== layerId; i++) await dorme(100);
      await dorme(500);
      if (W().layerId !== layerId) throw new Error('não conseguiu ir para a camada ' + layerId);
    }
    async function usarTransmissor(tipos, nome) {
      const antes = W().layerId;
      await protetorDoPiso();
      const t = await explorarAte(tipos, 400);
      log(nome, 'em', t.x, t.y);
      await pisarEm(t);
      for (let i = 0; i < 120 && W().layerId === antes; i++) { await dorme(100); if (cena() === 'batalha') await depoisDaLuta(); }
      await dorme(600);
      if (W().layerId === antes) throw new Error(nome + ': não mudou de piso');
      log('agora na camada', W().layerId);
    }
    async function pegarChave(precisa = 1) {
      await protetorDoPiso();
      for (let tent = 0; tent < 3 * precisa && !((W().goldKeyCount | 0) >= precisa); tent++) {
        const bicho = await explorarAte([1], 400);
        log('bicho da chave:', nomeEv(bicho), 'em', bicho.x, bicho.y);
        await pisarEm(bicho); await esperarCena('planos', 300000); await dorme(400);
        log('chaves de ouro:', W().goldKeyCount);
      }
      if (!((W().goldKeyCount | 0) >= precisa)) throw new Error('não conseguiu ' + (precisa > 1 ? 'as ' + precisa + ' chaves' : 'a chave') + ' de ouro');
    }
    async function ocuparMinaDoOlho(baseOlho) {
      await protetorDoPiso();
      const o = await explorarAte([8]); log('olho em', o.x, o.y); await pisarEm(o);
      for (let i = 0; i < 60 && W().layerId !== baseOlho; i++) await dorme(100);
      await dorme(500);
      const mina = await minaDaSalaDoOlho();
      log('mina do olho:', nomeEv(mina));
      const { dist, pai } = bfs(); const viz = vizinhos(mina.x, mina.y).map(([x, y]) => x + ',' + y).filter(k => dist.has(k))[0];
      await pisarEm(mina); await dorme(600);
      return nomeEv(mina);
    }
    // Depois do 1º piso: chave(s) de ouro no transmissor secundário → sobe pela cadeia de pisos → ocupa a mina de cada olho.
    // Médio/baixo: 1 chave, olho do 5º piso. Grande: 2 chaves, olhos do 5º e do último piso. Atual: nada (só tem o olho do 1º).
    async function completar(planesId) {
      const b = planesId * 100;
      const pl = (await lista()).find(p => p.planesId === planesId) || {};
      const L = layout(nPisosDe(pl));
      if (L.olhos.length < 2) return null;
      await entrar(planesId);
      const ativo = n => (pl.planesLayerList || []).some(l => l.layerId === b + n && l.isActived);
      const pos = n => L.cadeia.indexOf(n);
      // ponto de partida: o piso mais alto da cadeia já liberado
      let atual = 1; for (const n of L.cadeia) if (ativo(n)) atual = n;
      const chavesFaltando = L.ouro.filter(n => pos(n) >= pos(atual)).length;
      if (opt.protetor && !pisosProtetor.has(b + 1)) { await irCamada(b + 1); await protetorDoPiso(); }
      if (chavesFaltando > (W().goldKeyCount | 0)) {
        await irCamada(b + 1);
        await usarTransmissor([91], 'transmissor secundário');
        await pegarChave(chavesFaltando);
      }
      let ultima = null;
      for (const o of L.olhos.slice(1)) {
        if ((opt.parado ? opt.parado() : window.__botParar)) throw new Error('parado');
        if (ativo(o.sala)) { log('olho do piso', o.de, 'já ocupado'); continue; }
        await subirAte(b, L, o.de);
        ultima = await ocuparMinaDoOlho(b + o.sala);
        log('✔ mina do olho:', ultima);
      }
      log('✔ plano completo');
      return ultima;
    }
    // sobe pelos transmissores (normal ou de ouro) até o piso alvo da cadeia
    async function subirAte(b, L, alvo) {
      for (let passo = 0; passo < 14; passo++) {
        let n = (W().layerId | 0) - b;
        if (L.cadeia.indexOf(n) < 0) {                 // fora da cadeia: volta para o piso mais alto conhecido
          const pl = (await lista()).find(p => p.planesId === b / 100) || {};
          const at = L.cadeia.filter(x => (pl.planesLayerList || []).some(l => l.layerId === b + x && l.isActived));
          n = at.length ? at[at.length - 1] : 1; await irCamada(b + n);
        }
        if (n === alvo) return;
        if (L.cadeia.indexOf(n) > L.cadeia.indexOf(alvo)) { await irCamada(b + alvo); return; }
        const ouro = L.ouro.includes(n);
        await usarTransmissor(ouro ? [71] : [61], (ouro ? 'transmissor de ouro ' : 'transmissor normal ') + 'no piso ' + n);
      }
      throw new Error('não chegou ao piso ' + alvo);
    }

    return { completar, subirAte, nomePlano: pl => (P.tplPlano && (P.tplPlano(j, pl.planesTempId) || {}).PlanesName) || ('plano ' + pl.planesId), layout, nPisosDe, TIPOS_PLANO, abrirPlano, irCamada, usarTransmissor, pegarChave, lista, abrirPlanoMedio, piso1, excluir, buscarElite, entrar, sair, explorarAte, bfs, W, grade, tipoEv, nomeEv, pisarEm, depoisDaLuta, log, julgamentos: () => julgamentosLutados };
  };

  // ---------- Bot de Planos (atual, baixo, médio ou grande — escolhido no painel) ----------
  // Regra: 1º piso precisa de Mina Elite (senão exclui e abre outro); depois chave dourada → pisos 2..5 → olho do 5º piso.
  async function loopBotPlanos(c, ativo) {
    const j = c.jogo; const P = await importar(c, 'castelo/planos_modelo.js');
    const B = await criarBotPlanos(j, P, { protetor: !!cc(c, 'protetor'), parado: () => !!(c.ativo && !c.ativo()), log: (...a) => { status(c, 'Planos: ' + a.join(' ')); console.info('[botPlanos]', c.nome, ...a); } });
    const ENERGIA_MIN = 1;     // só para quando a essência zerar
    let erros = 0;
    while (ativo()) {
      if ((j.planos.energyLeft | 0) < ENERGIA_MIN) { status(c, `Planos: essência baixa (${j.planos.energyLeft}) — parado`); break; }
      const lista = await B.lista();
      const ativa = (pl, n) => (pl.planesLayerList || []).some(l => l.layerId === pl.planesId * 100 + n && l.isActived);
      const pendente = lista.find(pl => { const L = B.layout(B.nPisosDe(pl)); return ativa(pl, 3) && L.olhos.some(o => !ativa(pl, o.sala)); });
      const semOlho = !pendente && lista.find(pl => !ativa(pl, 3));   // parou antes de ocupar a mina do olho do 1º piso
      const tipo = cc(c, 'planosTipo') || 'medio';
      try {
        if (semOlho) {
          status(c, `Planos: retomando o ${B.nomePlano(semOlho)} pelo 1º piso`);
          const exigir = cc(c, 'planosElite') !== false;
          const r = await B.piso1(semOlho, !exigir);
          if (r !== 'elite' && exigir) { await B.excluir(semOlho.planesId); erros = 0; continue; }
          await B.completar(semOlho.planesId); placar(c).v++; erros = 0; await B.sair(); continue;
        }
        const NOME_N = { 5: 'atual', 11: 'baixo/médio', 17: 'grande' }; const NOME_T = { atual: 'atual', baixo: 'baixo', medio: 'médio', grande: 'grande' };
        if (pendente) {
          const n = B.nPisosDe(pendente); const nome = (P.tplPlano && (P.tplPlano(j, pendente.planesTempId) || {}).PlanesName) || ('plano ' + (NOME_N[n] || ''));
          status(c, `Planos: terminando o ${nome} que já estava aberto (só depois abre um ${NOME_T[tipo]})`);
          await B.completar(pendente.planesId); placar(c).v++;
        }
        else if (lista.length < (j.planos.maxPlanesCount || 2)) { status(c, 'Planos: abrindo plano ' + NOME_T[tipo]); const pl = await B.buscarElite(6, tipo, cc(c, 'planosElite') !== false); await B.completar(pl.planesId); placar(c).v++; }
        else { status(c, 'Planos: todas as vagas de plano já estão completas'); break; }
        erros = 0;
      } catch (e) {
        if (/parado/.test(e.message) || ++erros >= 3) { status(c, 'Planos: ' + e.message); break; }
        status(c, `Planos: ${e.message} — tentando de novo (${erros}/2)`); console.warn('[botPlanos]', c.nome, e);
        try { await B.sair(); } catch (_) {} await dorme(2000); continue;
      }
      await B.sair();
    }
    try { await B.sair(); } catch (_) {}
  }

  // =====================================================================
  // Agenda: entra sozinho nos eventos com horário, só nas contas em que a pessoa marcou (tudo vem desligado).
  // A ordem abaixo é a prioridade quando dois abrem juntos; o de menor prioridade volta depois, se ainda estiver aberto.
  // =====================================================================
  const horaJogo = j => new Date((j && j.jogador && +j.jogador.horaServidor) || Date.now());
  // "06:00,08:00|11:00,13:00" (tabela do próprio jogo) → está dentro de alguma janela, com pelo menos `folga` minutos pela frente?
  function dentroDaJanela(j, chave, padrao, folga) {
    let txt = ''; try { const t = j.dados.tabelas.get('ConfigInfo'); txt = t && t[chave] ? String(t[chave].ConfigValue) : ''; } catch (_) {}
    const d = horaJogo(j), m = d.getHours() * 60 + d.getMinutes(), min = x => { const [h, n] = x.split(':').map(Number); return h * 60 + (n || 0); };
    return (/\d+:\d+,\d+:\d+/.test(txt) ? txt : padrao).split('|').some(p => { const [a, b] = p.split(','); if (!a || !b) return false; const i = min(a); let f = min(b); if (f <= i) f += 1440; return [m, m + 1440].some(x => x >= i && x < f - folga); });
  }
  const EVENTOS_AGENDA = [
    { id: 'chefao', nome: 'Chefão Global', modo: 'chefao', imediato: true, sub: 'se prepara 1 minuto antes, entra assim que abre e volta ao castelo quando fecha', aberto: j => !!(j.chefeMundial && (j.jogador.nivel | 0) >= 20 && (j.chefeMundial.aberto() || chefaoPerto(j))), dentro: j => ['batalha', 'campanha'].includes(cena(j)) },
    { id: 'campo', nome: 'Campo de Batalha', modo: 'campo', sub: 'nas horas em que abre, enquanto houver rodadas com ganhos', motivo: j => janelaCampo(j).aberto && (j.jogador.warFieldCount | 0) <= 0 && cc(j, 'agCampoSemGanho') !== true ? 'aberto, mas as rodadas com ganhos de hoje acabaram' : '', aberto: j => janelaCampo(j).aberto && ((j.jogador.warFieldCount | 0) > 0 || cc(j, 'agCampoSemGanho') === true), dentro: j => ['batalha', 'campanha'].includes(cena(j)) },
    { id: 'ilha', nome: 'Proteção da Ilha', modo: 'ilhaEvento', sub: '1h, 4h, 7h, 10h, 13h, 16h, 19h e 22h, até completar os prêmios do dia', aberto: j => (j.jogador.nivel | 0) >= 50 && defesaVale(j, j.__lrDefesa), dentro: j => cena(j) === 'batalha' || (cena(j) === 'campanha' && (j.cena.mapaId | 0) > 20000 && (j.cena.mapaId | 0) < 20005) },
    { id: 'arena', nome: 'Arena', modo: 'pvp', sub: '6h às 8h, 11h às 13h, 19h às 21h e 23h à 1h', aberto: j => dentroDaJanela(j, 'MatchTime', '06:00,08:00|11:00,13:00|19:00,21:00|23:00,01:00', 2), dentro: j => cena(j) === 'batalha' },
    { id: 'coliseu', nome: 'Coliseu', modo: 'pvp', sub: '9h às 11h e 21h às 23h', aberto: j => dentroDaJanela(j, 'MatchOfVehicleTime', '09:00,11:00|21:00,23:00', 2), dentro: j => cena(j) === 'batalha' },
  ];
  // feito: conta|evento já atendido nesta abertura · fechou: desde quando está fechado · retomar: o que a pessoa tinha deixado rodando
  const agenda = { feito: new Set(), fechou: new Map(), retomar: new Map(), pedido: new Map(), falhas: new Map() };
  const marcarAgenda = (id, ev) => { agenda.feito.add(id + '|' + ev); };
  // a pessoa mandou parar (ou trocou à mão): não entra de novo nos eventos que já estão abertos
  function agendaDispensar(id) { agenda.retomar.delete(id); for (const e of EVENTOS_AGENDA) if (cc(id, 'ag_' + e.id) === true && !agenda.fechou.has(id + '|' + e.id)) marcarAgenda(id, e.id); }
  function agendaTerminou(c, ev) {
    marcarAgenda(c.id, ev.id);
    const m = agenda.retomar.get(c.id); if (!m) return;
    // espera um pouco: se outro evento marcado estiver aberto, ele entra primeiro e a automação antiga volta depois dele
    if (EVENTOS_AGENDA.some(e => cc(c.id, 'ag_' + e.id) === true && !agenda.feito.has(c.id + '|' + e.id) && !agenda.fechou.has(c.id + '|' + e.id))) return;
    agenda.retomar.delete(c.id); toast(`${c.nome}: ${ev.nome} terminou, voltando para ${(AUTOMACOES[m] || {}).titulo || m}.`);
    setTimeout(async () => { if (porConta.has(c.id)) return; const k = (await contas()).find(x => x.id === c.id); if (k && !porConta.has(c.id)) { await irCastelo(k.jogo); if (!porConta.has(c.id)) rodarConta(k, m); } }, 3000);
  }
  async function agendaEntrar(c, ev) {
    const antiga = porConta.get(c.id), j = c.jogo, token = {};
    // aviso de 15 s: clicar em Parar cancela
    porConta.set(c.id, { modo: ev.modo, token, agenda: ev.id, preparando: true }); const meu = () => { const r = porConta.get(c.id); return !!r && r.token === token; };
    if (antiga && !antiga.agenda) agenda.retomar.set(c.id, antiga.modo);
    estado.placar.delete(c.id); placar(c).modo = ev.modo; atualizarModo();
    toast(ev.imediato ? `${c.nome}: ${ev.nome} — indo se preparar para entrar assim que abrir. Para cancelar, clique em Parar.` : `${c.nome}: ${ev.nome} — entrando em 15 segundos. Para cancelar, clique em Parar.`);
    let livre = !antiga || !antiga.fim; if (antiga && antiga.fim) antiga.fim.then(() => { livre = true; });
    for (let t = ev.imediato ? 0 : 15; t > 0 && meu(); t--) { status(c, `${ev.nome}: entrando em ${t}s`); await dorme(1000); }
    // deixa a automação anterior e a luta atual terminarem antes de sair do lugar
    for (const t0 = Date.now(); meu() && Date.now() - t0 < 300000 && (cena(j) === 'batalha' || (!livre && Date.now() - t0 < (ev.imediato ? 30000 : 120000))); await dorme(500)) status(c, `${ev.nome}: esperando terminar o que estava fazendo`);
    if (!meu()) return;
    for (let n = 0; n < 3 && meu() && cena(j) !== 'castelo'; n++) { await irCastelo(j); await esperaCena(j, 'castelo', 12000); }
    if (!meu()) return;
    if (cena(j) !== 'castelo') { // sem marcar: tenta na próxima volta, até 3 vezes
      const k = c.id + '|' + ev.id, n = (agenda.falhas.get(k) || 0) + 1; agenda.falhas.set(k, n);
      porConta.delete(c.id); atualizarModo(); status(c, `${ev.nome}: não consegui voltar ao castelo` + (n < 3 ? ', tento de novo' : ', desisti desta vez'));
      if (n >= 3) { agenda.falhas.delete(k); agendaTerminou(c, ev); } return;
    }
    if (ev.modo === 'pvp' && cfg.dividirPvp !== false && (await contas()).length > 1) { if (!grade.on) ligarGrade(true); }
    if (meu()) rodarConta(c, ev.modo, ev);
  }
  async function agendaVolta() {
    for (const c of await contas()) {
      try {
        const j = c.jogo; if (!j || !j.jogador || !j.socket || !j.socket.aberto || !j.cena || !j.cena.raiz) continue;
        const marcados = EVENTOS_AGENDA.filter(e => cc(c.id, 'ag_' + e.id) === true); const r = porConta.get(c.id);
        // o jogo só atualiza o estado do chefão quando alguém pergunta
        if (Date.now() - (agenda.pedido.get(c.id) || 0) > 45000 && marcados.some(e => e.id === 'chefao')) {
          agenda.pedido.set(c.id, Date.now());
          try { await Promise.race([j.chefeMundial.templates(), dorme(4000)]); if (j.chefeMundial.pedirEstados) j.chefeMundial.pedirEstados(); } catch (_) {}
        }
        if (!j.__lrDefesa && marcados.some(e => e.id === 'ilha')) try { const m = await Promise.race([importar(c, 'eventos_mapa/fadas.js'), dorme(8000)]); if (m) j.__lrDefesa = m.defesa; } catch (_) {}
        for (const e of EVENTOS_AGENDA) {
          const k = c.id + '|' + e.id; let ab = false; try { ab = e.aberto(j); } catch (_) {}
          if (ab) agenda.fechou.delete(k);
          else { if (!agenda.fechou.has(k)) agenda.fechou.set(k, Date.now()); if (Date.now() - agenda.fechou.get(k) > 60000) agenda.feito.delete(k); }
        }
        // evento que a agenda começou já fechou e a conta não está mais dentro dele: encerra
        if (r && r.agenda && !r.preparando) {
          const e = EVENTOS_AGENDA.find(x => x.id === r.agenda), f = agenda.fechou.get(c.id + '|' + r.agenda);
          if (e && f && Date.now() - f > 60000 && !e.dentro(j)) {
            porConta.delete(c.id); atualizarModo(); try { j.salas.cancelarBusca && j.salas.cancelarBusca(); } catch (_) {}
            status(c, `${e.nome}: encerrado`); await irCastelo(j); agendaTerminou(c, e); continue;
          }
        }
        if (r && r.preparando) continue;
        const ev = marcados.find(e => !agenda.fechou.has(c.id + '|' + e.id) && !agenda.feito.has(c.id + '|' + e.id)); if (!ev) continue;
        if (r) {
          if (r.modo === ev.modo) { if (!r.agenda) marcarAgenda(c.id, ev.id); continue; }                    // já está nisso
          if (r.agenda && EVENTOS_AGENDA.findIndex(e => e.id === r.agenda) < EVENTOS_AGENDA.indexOf(ev)) continue;   // o atual tem prioridade
          if (!r.agenda && cc(c.id, 'agInterromper') === false) continue;
          if (r.modo === 'natal' && j.equipeNatal && j.equipeNatal.ativa) continue;
          if (['multi', 'campo', 'chefao'].includes(r.modo) && ['campanha', 'batalha'].includes(cena(j))) continue;   // no meio de uma partida: espera sair
        } else if (!['castelo', 'ceu', 'cidade'].includes(cena(j))) continue;   // jogando à mão: não tira de luta, sala ou mapa
        agendaEntrar(c, ev).catch(e => { console.warn('[painelLR] agenda', c.nome, e); const x = porConta.get(c.id); if (x && x.preparando) { porConta.delete(c.id); atualizarModo(); } });
      } catch (e) { console.warn('[painelLR] agenda', c.nome, e); }
    }
  }
  let agendaRodando = false;
  setInterval(() => { if (agendaRodando) return; agendaRodando = true; agendaVolta().catch(() => {}).finally(() => { agendaRodando = false; }); }, 5000);
  function blocoAgenda() {
    const l = contasAbertas(), agora = [];
    for (const f of document.querySelectorAll('iframe')) {
      const j = jogoSync(f); if (!j || !j.jogador || !j.jogador.id) continue; const id = j.jogador.id;
      const on = EVENTOS_AGENDA.filter(e => cc(id, 'ag_' + e.id) === true); const ab = on.filter(e => { try { return e.aberto(j); } catch (_) { return false; } });
      agora.push(`<p style="margin:6px 0 0"><b>${esc(j.jogador.apelido || '#' + id)}</b><br><small style="color:var(--mut)">${on.length ? (ab.length ? 'aberto agora: ' + ab.map(e => esc(e.nome) + (agenda.feito.has(id + '|' + e.id) ? ' (já atendido)' : '')).join(', ') : 'esperando o próximo horário') : 'nada marcado'}${on.map(e => { try { const t = e.motivo && e.motivo(j); return t ? `<br><span style="color:#e0a060">${esc(e.nome)}: ${esc(t)}</span>` : ''; } catch (_) { return ''; } }).join('')}</small></p>`);
    }
    return `<div class="card"><h3>Entrar sozinho nos eventos</h3><p>Deixe o launcher aberto com a conta logada. Quando um evento marcado abrir, o painel avisa 15 segundos antes e entra. No Chefão Global ele se prepara 1 minuto antes, para entrar assim que abrir.</p>${l.length ? agora.join('') : ''}</div>`
      + barraConta() + `<div class="card"><h3>Eventos</h3>${EVENTOS_AGENDA.map(e => sw('ag_' + e.id, e.nome, e.sub) + (e.id === 'campo' && vc('ag_campo') ? sw('agCampoSemGanho', 'Campo: entrar mesmo sem ganhos', 'continua entrando depois que as rodadas com ganhos do dia acabam') : '')).join('')}</div>
      <div class="card"><h3>Se a conta estiver ocupada</h3>${sw('agInterromper', 'Interromper e voltar depois', 'espera a luta atual acabar, faz o evento e retoma a automação que estava rodando. Desligado: só entra se a conta estiver livre')}
      <p style="margin:6px 0 0"><small style="color:var(--mut)">Se dois abrirem juntos, a ordem é: Chefão, Campo de Batalha, Proteção da Ilha, Arena ou Coliseu. Se você clicar em Parar, ele não entra de novo até a próxima abertura.</small></p></div>`;
  }

  // ---------- controle ----------
  const LOOPS = () => ({ pvp: loopPvp, chefao: loopChefao, arredores: loopArredores, campanha: loopCampanha, diarias: loopDiarias, planos: loopBotPlanos, natal: loopNatal, multi: loopMultiplayer, fazenda: loopFazenda, campo: loopCampo, lojaguilda: loopLojaGuilda, ceu: loopCeu, mimos: loopMimos, ciclo: loopCiclo, ilha: loopIlha, ilhaEvento: loopDefesaIlha });
  async function iniciar(modo) {
    estado.ultimoModo = modo; window.__botParar = false; if (modo === 'diarias') estado.resumo = {};
    const ex = excluidas(modo);
    const lista = (await contas()).filter(c => !ex.has(c.id));
    if (!lista.length) { estado.msg = 'Nenhuma conta marcada (ou logada) para esta automação.'; desenhar(); return; }
    estado.msg = '';
    if (modo === 'pvp' && cfg.dividirPvp !== false && !grade.on) ligarGrade(true);
    if (modo === 'natal' && !grade.on) ligarGrade(true);   // as contas precisam andar ao mesmo tempo
    for (const c of lista) { const r = porConta.get(c.id); if (r && r.agenda) agendaDispensar(c.id); agenda.retomar.delete(c.id); rodarConta(c, modo); }
    atualizarModo(); desenhar();
  }
  // roda uma automação em uma conta; ev = evento da agenda que pediu (vazio quando foi a pessoa)
  function rodarConta(c, modo, ev) {
      // a conta troca de automação: o token novo faz a anterior parar sozinha só nela
      const token = {}, reg = { modo, token, agenda: ev ? ev.id : null }; porConta.set(c.id, reg);
      const ativo = () => { const r = porConta.get(c.id); return !!r && r.token === token; };
      c.ativo = ativo;
      estado.placar.delete(c.id); const p = placar(c); p.modo = modo;
      reg.fim = LOOPS()[modo](c, ativo).catch(e => status(c, 'Erro: ' + e.message)).finally(() => {
        const r = porConta.get(c.id), meu = !!r && r.token === token; if (meu) porConta.delete(c.id);
        if (meu) { atualizarModo(); desenhar(); if (ev) agendaTerminou(c, ev); }
      });
    atualizarModo(); desenhar();
  }
  // parar(modo): só as contas daquela automação; parar(): todas
  function parar(modo) {
    for (const [id, r] of [...porConta]) if (!modo || r.modo === modo) { porConta.delete(id); agendaDispensar(id); }
    if (!modo) for (const id of [...vistas.keys()]) agendaDispensar(id);
    if (!modo) window.__botParar = true;
    atualizarModo(); desenhar();
  }
  async function castelo() {
    parar();
    for (const c of await contas()) {
      try {
        const j = c.jogo;
        if (cena(j) === 'sala') { j.salas.sair(); await dorme(1500); }
        await j.entrarCastelo();
      } catch (e) { console.warn('castelo', c.nome, e); }
    }
  }

  // =====================================================================
  //  INTERFACE — Legend Remake Plus
  //  Trilho de ícones à direita + gaveta com as seções. F2 abre/fecha.
  // =====================================================================
  const ICON = {
    diarias: '<path d="M4 5h16M4 12h16M4 19h10"/><path d="m17 17 2 2 4-4"/>',
    pvp: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 17.5 21 6V3h-3L6.5 14.5"/><path d="M11 19l-6-6M8 16l-4 4M5 21l-2-2"/>',
    chefao: '<path d="M12 2 4 6v6c0 5 3.5 8.5 8 10 4.5-1.5 8-5 8-10V6z"/><path d="M9 12l2 2 4-4"/>',
    arredores: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    campanha: '<path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-6h6v6"/>',
    natal: '<path d="M12 2 5 12h4l-3 5h12l-3-5h4z"/><path d="M12 17v5"/>',
    agenda: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M5 3 2 6M19 3l3 3"/>',
    ciclo: '<path d="M20 12a8 8 0 1 1-2.3-5.7L20 8"/><path d="M20 3v5h-5M9 12l2 2 4-4"/>',
    ilha: '<path d="M3 19c3-2 6 2 9 0s6 2 9 0"/><path d="M5 15c1-4 4-6 7-6s6 2 7 6"/><path d="M12 9V4M12 4c-2-1-4 0-5 2M12 4c2-1 4 0 5 2"/>',
    mimos: '<path d="M3 3h18v18H3z"/><path d="M3 9h6v6h6M15 3v6M9 21v-3M15 15h6"/>',
    ceu: '<path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.5 8.5z"/><path d="M12 2v2M4 5l1.5 1.5M20 5l-1.5 1.5"/>',
    lojaguilda: '<path d="M4 9l1.5-5h13L20 9"/><path d="M4 9h16v2a3 3 0 0 1-5.3 1.9A3 3 0 0 1 12 14a3 3 0 0 1-2.7-1.1A3 3 0 0 1 4 11z"/><path d="M6 14v7h12v-7"/>',
    fazenda: '<path d="M12 21V11"/><path d="M12 11c0-4 3-6 7-6 0 4-3 6-7 6z"/><path d="M12 14c0-3-2.5-5-6-5 0 3 2.5 5 6 5z"/><path d="M4 21h16"/>',
    ganhos: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
    apoio: '<path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z"/>',
    campo: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/><path d="M19 21v-7"/><path d="M19 14h-4"/>',
    multi: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M2 20c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5M10 20c0-3 2.7-5.5 6-5.5s6 2.5 6 5.5"/>',
    planos: '<path d="M12 3 3 8l9 5 9-5z"/><path d="m3 13 9 5 9-5"/><path d="m3 18 9 5 9-5" opacity=".5"/>',
    minas: '<path d="M6 3h12l3 6-9 12L3 9z"/><path d="M3 9h18M9 3l3 6 3-6M12 9v12"/>',
    visual: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A5.6 5.6 0 0 0 22 10c0-4.4-4.5-8-10-8z"/>',
    config: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    play: '<path d="M7 4v16l13-8z"/>',
    castelo: '<path d="M3 21h18M5 21V9l3-2 3 2V5l1-1 1 1v4l3-2 3 2v12"/><path d="M10 21v-4h4v4"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    contas: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2c2.9.3 5.5 2.6 5.5 5.8"/>',
    dividir: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 11h18M12 11v10"/>',
  };
  const svg = (n, s = 18) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

  // Seções (ordem do trilho) e automações
  const SECOES = [
    ['contas', 'Contas'], ['agenda', 'Eventos por horário'], ['diarias', 'Diárias'], ['pvp', 'Arena e Coliseu'], ['chefao', 'Chefão Global'], ['arredores', 'Arredores'],
    ['campanha', 'Campanha'], ['multi', 'Multiplayer'], ['campo', 'Campo de Batalha'], ['fazenda', 'Fazenda'], ['lojaguilda', 'Loja da guilda'], ['ciclo', 'Missões de ciclo'], ['ilha', 'Ilha dos Einherjars'], ['ceu', 'Reino do Céu'], ['mimos', 'Reino dos Mimos'], ['planos', 'Bot de Planos'], ['natal', 'Equipe de Natal'], ['minas', 'Minas dos planos'], ['ganhos', 'Relatório de ganhos'], ['visual', 'Visual'], ['apoio', 'Apoiar'], ['config', 'Configurações'],
  ];
  const AUTOMACOES = {
    diarias: { titulo: 'Diárias completas', desc: 'Bar, arredores, campanha, recompensas, ciclos, labirinto, abismo, guilda, multiplayer, glória, 1 julgamento nos planos, fazenda e chefão — faz só o que estiver disponível.', modo: 'diarias' },
    pvp: { titulo: 'Arena / Coliseu automático', desc: 'Cria a sala, entra na fila, luta e repete. O servidor decide Coliseu (09–11 · 21–23) ou Arena (06–08 · 11–13 · 19–21). Para sozinho sem entradas.', modo: 'pvp' },
    chefao: { titulo: 'Chefão Global', desc: 'Pode iniciar antes do horário: espera abrir, entra na hora, luta no Auto (o jogo reentra sozinho a cada morte) e volta ao castelo quando o chefão fecha.', modo: 'chefao' },
    arredores: { titulo: 'Exploração dos Arredores', desc: 'Explora com arqueologia ou astrolábio (escolha abaixo) usando a busca automática do jogo, destrava o personagem quando prende e, no fim, caça os monstros do dia (5 normais, 3 elite, 1 chefão — completa até a meta). Volta ao castelo no fim.', modo: 'arredores' },
    campanha: { titulo: 'Campanha 10× (energia)', desc: 'Varre a campanha escolhida com toda a energia (20 por rodada) e acelera — de graça com contrato dos elfos, senão com vinculados.', modo: 'campanha' },
    natal: { titulo: 'Equipe de Natal (Caça aos Presentes)', desc: 'Funciona com 1 a 4 contas suas no launcher na mesma equipe (o resto pode ser gente de fora). O líder inicia quando o horário abre; em cada rodada, cada conta descobre a própria cor pelas outras contas do launcher ou por eliminação (1 de cada cor) e vai coletar o presente dela. Para depois de garantir o prêmio do dia.', modo: 'natal' },
    campo: { titulo: 'Campo de Batalha (Pico de Gelo e Fogo)', desc: 'Entra no evento quando ele abre (e entra de novo quando a partida acaba, mesmo sem rodadas com ganhos), vai até a porta da base inimiga e ataca quem aparecer. Se a porta ficar vazia, procura inimigos pelo mapa e depois volta. Morreu: espera renascer na base (15 s) e volta para a porta. Conta vitórias e derrotas das lutas e das partidas.', modo: 'campo' },
    ceu: { titulo: 'Reino do Céu', desc: 'Faz em sequência o que estiver marcado abaixo: Arena dos Einherjars, Expedição de Einherjar e Caminho do Céu. Volta ao castelo no fim. Também roda junto com as Diárias.', modo: 'ceu' },
    ciclo: { titulo: 'Missões de ciclo', desc: 'Faz as missões de ciclo sozinho: anda até os NPCs, coleta, luta na ilha, joga os minijogos e entrega. Você escolhe abaixo quais fazer, quais pular com diamante vinculado e em quais parar.', modo: 'ciclo' },
    ilha: { titulo: 'Coletar na Ilha dos Einherjars', desc: 'Vai ao piso escolhido e fica coletando os monstros para juntar as essências de Einherjar. Quando a coleta vira luta, ele luta e segue. Não ataca os violentos do evento.', modo: 'ilha' },
    ilhaEvento: { titulo: 'Proteção da Ilha', desc: 'Vai ao piso do evento, derrota os Einherjars violentos médios e avançados até completar os prêmios do dia e enfrenta o líder quando ele aparece.', modo: 'ilhaEvento' },
    mimos: { titulo: 'Reino dos Mimos', desc: 'Usa as tentativas grátis do dia na guilda, em alvos aleatórios que ainda não estão em 100%. Nunca compra tentativas. Também roda junto com as Diárias.', modo: 'mimos' },
    lojaguilda: { titulo: 'Loja da guilda', desc: 'Compra os itens que você escolher abaixo com a contribuição da guilda, até a quantidade do dia. O que já foi comprado hoje é descontado.', modo: 'lojaguilda' },
    fazenda: { titulo: 'Fazenda', desc: 'Colhe a sua fazenda e o pasto, rega a árvore dos amigos, colhe deles e ajuda nas terras (reviver plantas mortas, tirar insetos e ervas) enquanto o servidor deixar no dia.', modo: 'fazenda' },
    multi: { titulo: 'Multiplayer (Portal dos Heróis)', desc: 'Faz o mapa multiplayer escolhido abaixo do começo ao fim (monstros, portais, chefão final e baú) e repete até acabarem as entradas do dia ou chegar no número de vezes escolhido. Mapas novos que o jogo adicionar aparecem na lista sozinhos.', modo: 'multi' },
    planos: { titulo: 'Bot de Planos', desc: 'Abre o plano do tipo escolhido abaixo, garante a mina do 1º piso (Elite, se marcado — senão exclui e abre outro), pega as chaves de ouro no transmissor secundário, sobe pelos pisos e ocupa a mina de cada olho. Coleta tesouros. Para quando a essência zera.', modo: 'planos' },
  };

  const css = `
  #lrp{--bg:rgba(13,15,21,.86);--bg2:rgba(255,255,255,.04);--ln:rgba(255,255,255,.08);--tx:#ece7dc;--mut:#9a958a;
    --ouro1:#f6c75e;--ouro2:#d9892b;--red:#e11d2a;--ok:#4ade80;--azul:#7cc8ff;
    position:fixed;top:44px;right:0;bottom:0;z-index:2147483647;display:flex;font:13px/1.4 Inter,"Segoe UI",system-ui,sans-serif;color:var(--tx);pointer-events:none}
  #lrp *{box-sizing:border-box}
  #lr-conteudo{right:52px !important}
  #lrp .rail{pointer-events:auto;width:52px;background:linear-gradient(180deg,rgba(10,11,16,.92),rgba(18,12,10,.92));border-left:1px solid var(--ln);
    display:flex;flex-direction:column;align-items:center;padding:8px 0;gap:4px;backdrop-filter:blur(10px)}
  #lrp .logo{width:38px;height:38px;border-radius:50%;background:none;display:grid;place-items:center;
    font-weight:800;font-size:13px;letter-spacing:.5px;color:#fff;margin-bottom:6px;box-shadow:0 4px 14px rgba(225,29,42,.35);cursor:pointer}
  #lrp .rb{position:relative;width:38px;height:38px;border-radius:10px;border:0;background:transparent;color:#b8b2a6;display:grid;place-items:center;cursor:pointer;transition:.15s}
  #lrp .rb:hover{background:var(--bg2);color:#fff}
  #lrp .rb.sel{background:linear-gradient(135deg,rgba(246,199,94,.18),rgba(217,137,43,.12));color:var(--ouro1);box-shadow:inset 0 0 0 1px rgba(246,199,94,.35)}
  #lrp .rb.run::after{content:"";position:absolute;top:6px;right:6px;width:7px;height:7px;border-radius:50%;background:var(--ok);box-shadow:0 0 8px var(--ok);animation:lrpulso 1.4s infinite}
  #lrp .rb .tip{position:absolute;right:46px;white-space:nowrap;background:#111;border:1px solid var(--ln);padding:4px 8px;border-radius:6px;font-size:12px;opacity:0;pointer-events:none;transition:.12s;color:#eee}
  #lrp .rb:hover .tip{opacity:1}
  #lrp .rb.on{color:var(--ouro1);background:rgba(246,199,94,.12)}
  #lrp .esp{flex:1}
  #lrp.cel .rail{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none}#lrp.cel .rail::-webkit-scrollbar{display:none}#lrp.cel .rail>*{flex-shrink:0}#lrp.cel .esp{flex:0 0 4px}#lrp.cel .rb .tip{display:none}
  #lrp.cel .gav{width:min(360px,calc(100vw - 52px))}
  @keyframes lrpulso{50%{opacity:.35}}
  #lrp .gav{pointer-events:auto;width:360px;background:var(--bg);backdrop-filter:blur(14px) saturate(1.2);border-left:1px solid var(--ln);
    display:flex;flex-direction:column;transform:translateX(0);transition:transform .22s ease,opacity .22s;order:-1}
  #lrp.fechado .gav{transform:translateX(30px);opacity:0;pointer-events:none;width:0;border:0}
  #lrp .topo{padding:14px 16px 10px;border-bottom:1px solid var(--ln);display:flex;align-items:center;gap:10px}
  #lrp .topo h2{margin:0;font-size:15px;font-weight:700;flex:1;letter-spacing:.2px}
  #lrp .topo small{display:block;font-weight:500;color:var(--mut);font-size:11px;margin-top:1px}
  #lrp .x{border:0;background:var(--bg2);color:#bbb;width:28px;height:28px;border-radius:8px;cursor:pointer;display:grid;place-items:center}
  #lrp .corpo{flex:1;overflow:auto;padding:14px 16px 18px;display:flex;flex-direction:column;gap:12px}
  #lrp .corpo::-webkit-scrollbar{width:8px}#lrp .corpo::-webkit-scrollbar-thumb{background:rgba(255,255,255,.12);border-radius:8px}
  #lrp .card{background:linear-gradient(180deg,rgba(255,255,255,.05),rgba(255,255,255,.02));border:1px solid var(--ln);border-radius:14px;padding:14px}
  #lrp .card h3{margin:0 0 4px;font-size:14px}
  #lrp .card p{margin:0;color:var(--mut);font-size:12px}
  #lrp .btn{display:inline-flex;align-items:center;gap:8px;border:0;border-radius:10px;padding:9px 14px;font:600 13px inherit;font-family:inherit;cursor:pointer;transition:.15s}
  #lrp .btn.pri{background:linear-gradient(135deg,var(--ouro1),var(--ouro2));color:#1d1306;box-shadow:0 6px 18px rgba(217,137,43,.25)}
  #lrp .btn.pri:hover{filter:brightness(1.08)}
  #lrp .btn.stop{background:rgba(225,29,42,.15);color:#ff8a8f;box-shadow:inset 0 0 0 1px rgba(225,29,42,.4)}
  #lrp .btn.sec{background:var(--bg2);color:var(--tx);box-shadow:inset 0 0 0 1px var(--ln)}
  #lrp .linha{display:flex;gap:8px;margin-top:12px;flex-wrap:wrap}
  #lrp .contas{display:flex;flex-direction:column;gap:8px}
  #lrp .conta{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:center;padding:10px;border-radius:12px;background:var(--bg2);border:1px solid var(--ln)}
  #lrp .av{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:700;color:#1d1306;background:linear-gradient(135deg,var(--ouro1),var(--ouro2))}
  #lrp .conta b{display:block;font-size:13px}
  #lrp .conta span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:var(--mut);font-size:11.5px;overflow:hidden;max-width:210px}
  #lrp .badge{font:700 11px inherit;font-family:inherit;padding:4px 8px;border-radius:999px;background:rgba(74,222,128,.12);color:var(--ok);white-space:nowrap}
  #lrp .rot{font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:var(--mut);margin:4px 2px -4px}
  #lrp .chips{display:flex;gap:6px;flex-wrap:wrap}
  #lrp .chip{padding:5px 10px;border-radius:999px;background:var(--bg2);border:1px solid var(--ln);font-size:12px}
  #lrp .chip.el{color:var(--azul);border-color:rgba(124,200,255,.35)}
  #lrp .mina{display:grid;grid-template-columns:auto 1fr auto;gap:8px;align-items:center;padding:8px 10px;border-radius:10px;background:var(--bg2)}
  #lrp .mina i{font-style:normal;font-size:16px}
  #lrp .mina .el{color:var(--azul)}
  #lrp .barra{height:4px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden;margin-top:4px}
  #lrp .barra>div{height:100%;background:linear-gradient(90deg,var(--ouro2),var(--ouro1))}
  #lrp .mina small{color:var(--mut);font-size:11px}
  #lrp .campo{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--ln)}
  #lrp .campo:last-child{border:0}
  #lrp select{background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;max-width:190px;font-family:inherit}
  #lrp .sw{position:relative;width:38px;height:22px;flex:none}
  #lrp .sw input{opacity:0;width:0;height:0}
  #lrp .sw span{position:absolute;inset:0;border-radius:22px;background:rgba(255,255,255,.12);transition:.15s;cursor:pointer}
  #lrp .sw span::after{content:"";position:absolute;left:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#ddd;transition:.15s}
  #lrp .sw input:checked+span{background:linear-gradient(135deg,var(--ouro1),var(--ouro2))}
  #lrp .sw input:checked+span::after{transform:translateX(16px);background:#fff}
  #lrp .grade{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  #lrp .img{border-radius:10px;overflow:hidden;background:#0b0c10;border:1px solid var(--ln);cursor:pointer;position:relative;aspect-ratio:1}
  #lrp .img img{width:100%;height:100%;object-fit:cover;display:block}
  #lrp .img small{position:absolute;left:0;right:0;bottom:0;background:rgba(0,0,0,.65);font-size:10px;padding:2px 4px;color:#ddd;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #lrp .img.ativo{box-shadow:0 0 0 2px var(--ouro1)}
  #lrp .vazio{color:var(--mut);font-size:12px;text-align:center;padding:14px}
  #lrp .toast{position:fixed;right:70px;bottom:18px;background:#16120c;border:1px solid rgba(246,199,94,.4);color:var(--tx);padding:10px 14px;border-radius:12px;
    box-shadow:0 10px 30px rgba(0,0,0,.5);font-size:13px;pointer-events:none;opacity:0;transform:translateY(8px);transition:.2s}
  #lrp .toast.on{opacity:1;transform:none}
  `;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'lrp'; el.className = 'fechado'; if (window.lrApp && window.lrApp.android) el.classList.add('cel');
  el.innerHTML = `
    <div class="gav"><div class="topo"><div style="flex:1"><h2 class="tit"></h2><small class="sub"></small></div><button class="x" title="Fechar (F2)">${svg('close', 16)}</button></div><div class="corpo"></div></div>
    <div class="rail">
      <div class="logo" title="Legend Remake Plus"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAj50lEQVR4nM2bd3Bd133nP+fc8hoe8NALUQiCRawSVShLVkRZkluiJFJWkBx77MRJ5D4TZ5PNrmeTQHbazmQ96x33EifZRC5kbMuxLRdFlmh1SqSowiqAJEASRG+v3HbK/nEfKLpG9tqevTO/wdz3Hs45v++v/8458At6RkZG5MjIiLtnzx4HxM80xp49e5zdu3e7gPy5L7D+/Gwr+wnjDQ8Pyz179hghhL3o8+yVV1470N7esS6bzfV7ntNlrSy5rswarVDahFqbpTiOpsIwnJidnT35/PNPTwDB6gDWWnHHHXfIvXv3GsD+6Ol/hgX/vMbZs2ePvOOOO/TqB1dddd3GdevW3VQoFG70/exO13X7s5mc53oejpREiWHTQIGlpRXOzhkcaUmShCgMqQVVFcfxRBSFB6vVynfPnj3zwLFjz51YHXt4eNj5eQHx/wxAfTGrjDfeeuubbuvq6nhTJpO9rrHYmHM9H20MURwR1KomCGo2DGo2jiKMCjHGgJPBdV08LyM83xeu50tHOmANURRRqayElUr1kem5uXsOPrXvK8Dyj5j7lwvAyMiI/MAH/tJYa2hspOW22972tsbG5rdt39A6OLesCZRLeWVRz06fZ+bcGbEwOyWqSwtCVSrEUYhNFKGxeFIgAem5uJkM5PM0FEu2odRqm1rbbam5DSE9Z7CvhYaM5qEnTpyK49qnH3zw258EFoQQWGslYH5pAAwP73H27r1DA+KNb3zrXZ2d3e9rLrWsFY5LEs7qkycnOD06JmdOj4ry3CyxsUSAD7QAmYxPNuNRA1CGrCuIo4RalDBT93gOkJGCfEsLxbYeu27DOtPV1cFSxTpWa5ZXlsaXlhb/9oknHvoUYH9WbfhpAbhg69dff/327duv/lB7W/uNnu9TqdXU6LEX5LGDT8nFM6dYUIoc0JLxGRhoo3+oldaWBkp5DykkDpZsg8uGvjxHTqwQaTDWMl+LmZ8pMzY2x+z5Rc4FMQJocCT59m7WDG00bZ1rjOu4bhLHLK8sPnj69Nh7T5068dzP4ht+GgCEtRYhhH3DG37nrv7+wQ+WmkrFWCk9NnpcPPvog3Lu1CixhQYEQ1t7uHz7GtrbCiRRzLOHZyjPV0gWaiwsBXS1+tz9Z7uYn1rhr//Xc8RGUGjIYJpybBpq5dLtnZxfUtRqMYeePcuJw5NUsGQlFDp76Fm/xTS3dFopcCqVlfLCwsyfHDz45KestUIIwcsFwX2ZzEsphBFCOL/3e+/+UH//wHtc12NheUk/te9+5/jBJ4gTTcl1ueHqtVx26RqWqzEHn5rg8sEM2zc08q0TZ5iaC+nJZfANdJRyzCzG/OO/jOLi4AhLUo54cXaFNkI27S7xna8fp+Zm2XVFH6/evZ4Dh87y+JOnmT4/STw/Kxf7h+hat0lns/liR8eaT1599fU7hBB/KITQL9cvvBwNkFJKY4zJ/8Hb/uiedQMDt2pr9fjpMfnIN74sKucnCYCrL+vj+l0DLMzXeOqxk5w4v0QeePudmxj+rU384+ePsvfeMdZkPRbDmB3rm2kbKnLvt8fpcT20sUhXMh4nvOPOTayUI1pKWf7mc0fJAv2dTVy3ez2NpTz3PzbG0Rcm8QG3pZU1my+zjU2tRmCcs5OT9z536LE3CSFqLweE/wiAVbXP/Zc//pMvr+nufu1SFXX0+YPuE/d9GV0LaMpn+bXf3IaODRtaDf/yhSOsrCi8xgwi0GwbKrJlYzPPHl9gdl7RW8rh533aW3M4TR5LMyGutQSholyOOFsOuP7yFmqBIggN39w/TWPBx4SKqSThzhvX0rulj9m5Gl+693lqYYyby9Kx+TLa2nvUxnVd7okXx77z7X//9m3W2uA/MoeflGKKPXv2SCGE/P27/vBza7p7Xquj5eSJxx5y9937eXQtYKi/hd/7navozFoaRZmNg0Xe8ZatZBxBWEnwjSWIBKcmFR19neza1U9/b4mmrEd1NuDFF+YJFwNUJSbvOvT1NnH5lX1EMk9Le4n5xQTXWOJajNWWG7e2M3zLWv73Rx9m6uwSf/SOaxnsayYKQs688BSTZ066Xe0NSXtb22t27nzl54QQcnh4WP4kQf/YL0ZGRtz3v//96nd/950f2bhx07vjRKv9jz3k7r//a2gD12/v4fWv3siXPn+Ic9MrfPzvrifnSgxwzz8cZqxsuHpbF0moWJhcYWJyhagc02pA1UPcjLUURBoejbVoC+ewtBUzlNoL9A00Y7IOJ1+c59zoHH/83p109zfywU88y9NH5tjQW2J4+FL+7d9P8Mjz52n0HIprN9O7dkg5Qrgzs1Mfe+aZJ969e/dud9++feplA7Aa52+//U1/sG3bZZ92XVc9d+gp93tf+QKBNlx/RS+/du1a/v7vn8KNDSvGcuX2Fu74tUHu2TvKtdcMcPT0CrPH51iaq+ILgfIccq5DpyPRgIdl2lgahCAjUkPVwGmlyWpDlGiMsfiteYY2d7B+TQOnT83x0BNncfIZCkKyUotx8y6/+9ar+OYjpzhw6BwZ36Vjy+W0dvQoo5Q7NX32rsOHD33mx+UJPwRAmuF9wLzyla/acu21v7K/qak5d+rUqLjvXz4jwjBk5+ZObr52LZ/77NMUPIei77KiNDpS3H7LBhIjeeGpc5yar9KT9cl4Dh5Qs4aMkHQ6IgVAwIwxFwDQtg5AoskDGoEQMBdpolixpr3AJZf1UK6E3P/YBG2+i+NJlmoJkdG85w+vZc+/HefoqTn8XIa+HVfbYrFkg6AWnDlzetfExNgR+GGn+IM+QNx9991Ya52tWy/9RKmppbC0vGT3ff1fRRSGDHU38VuvG+Kpx8fYOljEdyRCGTwheP0tG5mZCnj8O6OocowvJEQaXY3QtQiCBBEmOKsUJIhAIYIEGSTIMP1LnWwtRlcibKTwhSRcjnj0gVGEMvzmr27EdwRRqGjIOXzgT69ibavhv779Mno7iqggYvLE8yKMQ5vL5QsdHV2fAOuMjIz8kNC/72XPnj3OHXe8pPoIoe//xpedY/sfoynn89Y7tqGqVW5+RScf/LuDzM/HtOQ9rrp5kNEXZpgZW6SY83EcReeOdgqug7QWF0hI8/4GITB15KvW4os07bV1WtIWDzA2XV2IINGGU4dmiLVLOYhoH2rhym0d7N8/wW23DFJVFtezHDqyyNpN3Xzin5+lEieUBoboXXeJtsY4U1Pn7zp27IdN4WIAhLWWgYGB0q23/vbznZ3dPcePHbbf+PxnpVGaP7htM+fPVbh//xl+/5Yh1hQ8vvbN07zu5vU8duA8s2dX6GnIEoVVfv8vb+am4RsYPTJDz2A3TZ1toBRWiO+LR+JHxCeZ1v4I12V5eo7zp84ztKWD+/c+xEf/+/142QITlZBNaxq54aZ+9j10moPjS8isz1IYc+OuPtasKfLxrxyhlPHo2HqFaSq1iUplZfL48We3Ly8vL9Wnst9nAvWQZ1/5ypve3tbWvqZSq5pDjzwgA6W5cmM7xbzL9/afoTOX4StfP82ZUyv8xi3rOXpomtmzZUqFDCYJecuf/Qqve+sNLIxPcHL/YyyPH8cuTxDNj6MXJ7AXkamTnh9Hz49jFydQdWLlDMvjxxjb/xjz4xP86ltv4O1/cT1WhTQWMsxOlnns4bOs29hGs+fjIOgrZHl4/xka8w5XbGwjjhKWz56SsYpNPl9Y09e3/u31wkleDDiAuPPOO3VLS0tjS0vbu6R07eixw2Jm/BQF1+Haqzr56n1jNPoerhR4QlCJ4OSJJaZOL9NQzJAEEb/17sv49Tdfg5qewyYBUihMUkOYkIyXYOMKSbCCjiophWVsXMFzYzwnRoVldFDGRBVMWMaodAySgGR6jt948zW88T07UUFIS2OW86eWiZYjrri8gyhMcAQ0ZXy+et8Y113ZRdZ1UYtzlBfmhLXC+n7mXS0tLY11ExAXABgZGXGstey65qbbLr2kvS8JZ83Rg0/K2Fiu2NxG3rEIo1GxplyN6e4u0N/bwLFDs5SKPo62OI5lcH0LtlLGRDWsCtGJIuMa9j/4HP/ysfvRcUDW1aigig6roELCcpnPfug+nnzwOTKexpcJKqimYyQRVmusCtP3Spl1Qy34Djja0lT0efbANG3NWfp6GqhUEqIoAa1pyQqu2tyGSjRzE6fkji195vWv2tlnKNwKsHv3bucCAHfffbcB6OvpfsvckrZjJyeYPztOg+OwY12R1iafT33wVfzeHevZ0N/Ats0tHDs4Q85z8BBkpSAjBVGlho1qmLiKiUOMSpAmZvTIGfbec4iRP/4ihw+Okc9oSAJIAsrzizy27zgf+eD9/PX7/pUTL4xT8DVShZg4BK3SseIqNqoRVat4UuBJcCxkPcmRZ2bYuaWVwd48f/LOy/jSZ16L4wkG1zZQcF1kbYXnnj/K8ZNTtr+3+y0AN9xwg6kDMCKFEGbnzlesz+fz1wbKFeOjYzJMFBsGmvB8wdC6Zl48scDTz8/xisva0eWYhdmQnC9xAU9YXAmYGBOl0jNxCEZjkxAVh7ziVZewY9dW/ur99/PPn36EpFrGxlVMEpAr5Ljrj26jtbOdD31wH5/6yEPMT88hTYxZBSCqYaIq6KRuhmkpm/UcZmdD5pcirr2ig+62DPd88RgPPHyOOFJsXNeEVppzp8fl2ekVkcn4r2xv713//ve/3wBSjoykWrB+/fpXNxabsuWVJT116kVhgUsvaeLxZ+Z41/se5vCReS7d2Mz0QsjxkyvkMw7CpgmNK8ERApvE6KiGDmvYOACjsEmEimI8z+VNb97Ef/6TV/HokzN8+OPPIIXEhlUSZRnqy3LLa9bgOPDgw1NMrzTgmAijFDYOMGGtbloxrhAIYZECsJaMLxl9cYlEW77xzdN89ksnOHBkgYnxMpvXN6YhtrosrEm072ezzc0tr66bgXS3bt1qAQqF4k2u5zM7PWlX5udpy3iUCg7jZypkNdzz9TG29TaybqiRpYWIrmIGicUV4AowQmBVjI2qmMhgkxCrNaYOhNGGaHqKHQMJd79vF+fLjaigho4DfE/wj5/5Hi8em+TK66/k1lu30ZGb4+SxCsKmWmQigUGmAEiBL1I3ZoUg60mmVhJWlmPGTpdp8n1cAafHK+y6tIXmjE+lUiGolm1TcxvZrH8j8PGOjg4r77zzTg1kM75/uTaG6XMTMjKG/u4CtVpCkGhyOYcGx6W9I8vEmSqOFCnzgCNACvBkujhdl5SOQ6xJ1dfqJI01KmZ5YZmsXmBD4wTx8jRoRRyGzM4F/LcP/DZ3vWENxeohgtkzWK2wRqHrJqDDGkbFSCFwhcARNp0fcKVg+nyNobUNJLHBcwVBrKlUYvq686hEEdfK0lqLlM7lQHbv3r1aWmvZvv3KAdfz+qI4YmlmShigrzvLydNllo1hqRyhtKWl6DE3F+J7Mm1c1pl3EDgCkkQTBglhqIgjhdaWKFJolabfUZgQx5paTbG0FBFGOg1fjqRWqTF19Gmq50+wvJIQxZYkStDaEEeKMFSEQYJKdKr6AsRqGmfB8yRzsyENeQffkxgNVaOYmQnp7cqmxVatIpTWOI7T19raM8BqS6y3t3ddLpt3g1rVVJYWpAc0ZAWX9LcyuKGVaCliYbZGHCuCmqaUdZEIZN0OpQAtII4NtUCRJJYw0mhtiCKNUhYrLEGgCYIE6VisBaUNtVqC6/lsu3yIz37hMLf/ah9Xbm+kUlVEkUGrdCw/UCglSGKDK9MgLkjNTwKOhEpNY60ll3WIteGWa9Zw+vQyW7eXcIAoDIRWiXEc12tqalg3P89xFyCbzfW7nsdyedkE1YrMCoEjDJ3tBS7va+Rze4+xpivH4lwNY2zax68vQIj0ryMhSQxBoEmSlHGtLGGoUdoiPEEQaoJAIx2BteC6gjjWJBqu3dVFZzHgi18/RRJ3ceWOEmGkUXUQA1ehlCSua4ArBEYItLB1cxBgDHGoKeQkN1/by+b1TZwbbGB2qUJGSII4QqnEZP2sdBy//4IGeJ7TJaUkDGokYUTOc2jMO8wvRgRqmaGBJipzFao1jazr3SrjqyQFxImmFmiUMoShQWlLFBvCUBGZmDDUBKHCcQTGgucIgkATxwlzs2W2rpXUbh7kK/efIgwTeruyKGUJQ4PraBJliWNzYW4uWkP6KihXErrbM4ydKbPn3pNcsq6RS3c0kPEcKonCaIV0JI4juy4AYK0sxYkhjiK0UmRyLtbCR+45iue4tOc9LttUuGDL4geknwIi0MoS1JILtm9M+l4qFfA7+6hWFwgDg3QUFoilQCWadRv6yeYLTE+Pc0lfA+E1a5g1bazxYlS8RBRpHAmOI1DakPb57PcxvyqUJDb4Wcl3D8zQ25Dh+MkyWzbnyPgSG2jiKKYqI4SgdCETdF2Z3TRQwKgAYyyuIzDG0OB6+BmHhXJMECiMvcjx/GAVZ2G5nBDGmlpNE0YGrS0r5ZiN65rY0FFjbnqRKIEg1IRh6gyNsVx/RSPx4lmCSDA/V2OoW3DNFo/l+UWMlYRRfcxYs1JWiB8oIYVISzsjIFEWx4GcdLDW4rkSa1OeYqPpam/illdfgVIqe0EDjFYsLq1gjL1QJxpr01Y1Fk9KpBRY+9L3qea8VMd7QnB2f4BwoacjSxgolDJEsWV5oYKZWUR63oVFW8sFPa5MnEFKiZAOkPqR5cUxwgSUtoSBwnUEE6dDTu6v4dbL6ovXcbE52vrekBQCIQS2zpdAECUJKyuVuhbVAVDahOfmDMLJIKVInVYdhDg2YHQd2dR2AQypM1xdiJXgVQVnHgtIdhlKjS5WWGKtEQqsdSDS9X6UxeUlNUZIQm0RJIi6YQspSYwGYdFYxidrnN4fIioCpL3AZDq/ZRVPIdOQmFhDuZaQGJOamzJ4UrKwWOWhx48ihAgvAKATteRIi+O6SNclTgyxsrQ2+0jfYagzT1wL8V3xktQtWJH+NavvLviBYP5gxHx3QgZBRcap9ohUIr4USAlzCoznoI2FOKY7I1AGQmOR1mJMGioTY5khIJo0uDWBcsAk9TmxGPv9TRVrLR1tWd7464McOTLPJesacWVEnBiEI3E9l1zWIwzM0gUAYpVMJUmM52fwMj5RpUa1mvCG3xjkNTevxfMcHvzOGPv2TSBkqn66bvemjr4y6WIdKfBrguUxQ8Fz8FzwXUHipilriyfJepInZ2PCJh/PEeSXA65u8agkhvORwlOWWAmMMpQTQ6IsWSEJHYtRFoOomykYBAaLAYSFQt6hFhpu/JUuhn9jiD17jlKupbmJzLkI6aC1Rik9dQGASqUyEYURrufLTD7PUrmCtgKdJHzxG6eZO19hcbpKU9EDEdcnri/ApM5ntb8lbOparQAtLVIIlLBoILGWxFiE0uQ9QYBhoarRsSLREmUs2qamZbAYAUaCdQTa2HQum5KuS9/YtKNsrEVK8DOCcs3wFx88QGdjht27Whg7Z4itwfN9pONIrRVaJxMXAJienjrZ37dW5RqKbq5YsrPTM6ISWvY9Mcn9Y1W6EfhIbrqqCT8jibUhNhIrLbEVJBikFRcWghEYAbFOlVPWmZcWEgvSCCJlKGZcmrIuJk6IYkOkLYmyCG3RdVIatKlTffNE21Tiq610XdfAhqzEdSXffWoO7UkWl2Ma8wYn56Cw5DJZ60hHxlGYVCrLJ+trExw//vx4HEdnXOlQbG6zEjg3G9Pfk6NZupQafFwpKVcNbc0uiapLhzT+6DqpunPQBhKTemOzuniVklEWnRiEhYVqwtmliHI9XU4SS6wsSluSOvPK2LpmrILw/aTqYMTKUCq5LFVUuhfhCTwh6erwmZyN03Q5m7NCCIzWZ+bn58cB5J49X3SAMIyCg9Zamto6jO9IJmcjMr4g4wpqkUE4glPnAkpNLqvBUFmLAowRGFvP723qnLSp+4U6Myml2WGS/oiORp/eUoaslOjEYLUlUYZYmfT3xqLq42hjUfXxta1/TvpuSM2js81jbiGhnCSEsSWTkWR8weRsjOO5ONmCEYDS6iAQDg8PO/KjHz0sAMrl8gNRFNJYahWFUomlWLFc1XS1e1hrsdbQUMzS1uaTzUkinS4oqUvhAhmRSs2mEkz0SyDEKmU+VpZIGc4vR5xbjghVGnVWv0/q/6f0SwAo8xLziblobiBWlmLRQUp49av6eeMt68CFzjaX5ZqhHCucQh4/mxdaK6Io/C7AzMyMcPfte78BmJiYuL+ttSP0MvlsQ3uPXZxfEC+ei+lvd3njLRsp5QRTMyHPHDrP0JoMU2MRhYwgtpAgkAYSYXEkCCNQGBJhsUYggFiAMOkGiQF8R9JbyhApS3UpIklSICNtETY1ISzEJo35CnHBHJQVJCIFQANhYukfyjA+FfPvz47ykb+6lhtvGuBb33iBJ16oIAUoL2+Vto5RUVirLd8PsG/fPiMBMzIyIsfGjoyulFceG+xrsWs3DBnPkYxOhpRykmLBIYwNn/jcUQ4cqeDkBQ1Fh1Clko6tTaVhuCD9pK4JiTUkJtWAyBhibYmUZSXWnF2KmK3EKGMJlCHUqfRj/VJYjXXKaGJsndL32KSONVSGUpNDMSM5O5OglOFr3xnnS/eNUg4U52YTjBCs37zRbNnQayvV2qOzs7OjIyMjEjAuwEMPPSQBMz09+08NGX1jd1cHhbYuytOTHJ9WzN13jAPHQ1ryGYLYcPx0xCvW5jj0fI2cK4hNmhSEVuDo1CYTIDEyTVNl+m6tIAQcaynkXDqbM1Qjw5KpoYAEiEyqAdoAVpBYC9bi1LUisYLYGuLV3F/DpnVZDpwM0MbQkPP4wgPjXLelgVokCLRGFQoM9K+hVMyK+2Zm/8/FPL9USSJsS0tz4+WXX/dCW3tn77mJUTv6xEMyQfLGXynx8MEKQU3juhJiuG5THq0tk6dikoxAWkvJSXt1HrCIpcOROPXaPcaScQRtUuBY2O+Cbc/jOgKma+xIDJGAycSQtekOsrWWZWMwFrJWEFiBspZZnc5VCy1rB3yWY8XhyYSiL6gklqaiw65LC3z1e8tIx5Lp32D8fFFUq+Wzy0sz2xYWFlZWM5fVnSE7PHy7s7CwsBJFtY9Zo0VLxxrb0NFNrDVPHQ94xdY8gbJYa5EePHu0Qi4vae1wqUYGK1IJRTaVZGIh0JbI2FRVjSXS6W9CYyn6DmuaM+Q8h0DZesSA0EBoDKE2RNoQaoiMILKC2FqieuJViy3FJkFnl093d4myTtAWQmW4cnOO/cdqKKMRxRJ+oWhdRwqB+djCwsLK8PDw6n7sS3uDe/fuNdZa8dxzT31yaWnhnO+6snv9FuN7DifOh1Qiw46hHLORJpd3eOc7t9G5ppn2DofGZodKZFAiZTg0EF1kq1E9pMXGEhuItWAxMsyUEyyQdeVFdm8usndBbAWRhdCm42phqUaGQoNg544ipyYThgaL/OlbtzEbKrYP5ahGhhNTEW7GJdPaZVwpZRDUzs3PT38SEPWzhPAD5wPsHXfcIZeXlxcXFmbuTpJYlFo6bfvAehwM+56vsW6NT1ejw/p1TbS1Zrnv/rM8fyJiba9Pe6tLOTAoIKpLqmYgMKlUA50CEWpLbAwZAZ4xLC6HzFVjYpt+F10k8dBSl3oKnBaWcmjpbHPp78/w+AsVXv/aQQYGmxC+w/CN3fS0OXzvhRq+tIiWDjL5gjXGiCCo3L28vLxY3xi1PwoA9u7da0ZGRuRTTz32D4uLcw9LgdO7brPOtrQQJgkPHKrymiuLDPYWePDR8ymz2nLgcI2Wdpf+gQzVuO7NSVU/tqlZxFZQNRBamA81heYCf/7nr+F//s2vsrm/haVAEwGhFYTWEpiUQvOSc6xGlsEBn852l2ePBcwtJnzsnw4zNRvwwPfOoMMKT56ICCKF11CkobVTS3BqterDExOn/mFkZEReLH1+zBkhKYQwQ0NDWwYGNu/P5fK5xcU5cerAIyIJYwY7s2ztdnj0UI2i71FwoazTynBDl0up0eHsOcWZFU2bL/FkWnBEpO3zVkcQhooPfOgajsyn55a2tLrc/d7H8XIuZxJNtp7fC2C5nkB1NDgM9HkslDWHzyU0OmmLrBJplLXc8fo2vr1/mdOzMW7Oo9i/wWYyeRvHUTAzM71rYWHqSF3gP/GIDIC5/fbbndHR0SMzM1PvVUrJplKL7tmyE9eTjE6HjM4bfv26JoywVBMLEubiiK41JRpLDTS3CDau83F9qMaGqkrVWNULGOs4qMo0+x85yv5HjqIq0ySOJDSWmNRJhspSSwy+L9g4mKGtTZIt5OjsbKKsYhxXUIkM0pXcfHWRbz29zPhsjOdL8t0D+JmctkbLSmXlvQsLU0fqju+HDk3+2GNyq0fLrrrq+o90tHe+O9FanT9z0p0+/ixWC7Z1ZdmxzufA4ZDZwHDdFW3ctKuLD3/6MDqxNLS49DU7WAMry5rpFY1jBM1CEsSGjeuzvOZ1TQjgm99a4sXRENcXTGlDKSPJZKCl0YGMZHZJMzUds7Y3z9/+1Sv54ldOcM+9p+gs+Vy9OcvTpyKOTEUUPIHT0UdjS5uSQrgrK0sfPX36xff81MfkVr8bHh6We/fuZcel13xp97U7f7O7vSH5p8/f55XHj+LGlo5mnyvW+UjP4x3vegUPfXeCD//j83Q2ZJkNNI1S0FiQdLW4FBpdgpomoyBKLEloWTIGH8hISTYrcDxBzUmbDJ1teabnEw6MVfAch4ILRli2bm7lkk3NPLBvjC39eR49GjC9nGB8Sa69l3e+7c7k0See9w48d+yrk+dO/qfh4WF+0gnyl3tUNvu6V7/uK22tra+dmq+ohdnz7tzxZyGIyWc8NvW7bFyTpRx4fOfJOZoyDpGErAFPCt7xls14DS4f/fhzdBU8XF+ANRRbM+R9ydRUgEUQxpbzoWG5HHHNpR1sHGzkE/e+SEs+g00MlcRQ8OG6nQ2sVDRPnohIEgVZn0zPALl8oxrs73DPn5/+9tPPHLjNWhv+R0dlX9ZhaSGEsdbmd+585T0d7e23amt1eWVRzpx4XtilRULr0NPisqXbJVFwcjJhqmpxjebqzc1sHSqifY/Pf/kkXTmPWFnA8I63bydJDB/65HMUMx7awhKGDJDNSv7gtzfxt585QmKgoyAZ7PFoanA4MB4xO69wpYGGRvLdfdbP5IwAZ25+/t7Jcydf9mHpl3MdzVhrpRCi9swzj94+vzDzEaO1UyyWxJrtu3R2YAjhC84vRDx2PGKmYtgymOHqTRk6Wh2UFNxw0yDPHl8iqNcISlgaGjxmZss8/sRZWhszaYtLpNVgoOHsSszY+Arb1uXZOeSxbSjDbMXwnUNVzsxHOL7E6eyh2D+kM9m8sMY4KysrH5k8d/L2l8v8y9WAC79dvTCxffvldzU1tXwwm80XldF6ZWleLJ45KZPFOayyeI5Dc8lhsM1FWM1Qb5Ej4zVmFxQySev6xWrMm2/bQH9Png9/9gjGgO8JlAct+dR3eA5UFZxb0MwuamKjcVyBLJYotHWZTL7BSnDiOCpXq5U/npgY+/RPe2Hip74yU3eMurd33fbu7t4PFQqFG6V0iJVS5YUZOTN+UopamUBrfASNGZe8B63NLk15ScFNj8BaYxGexJPp/qDrpj3FcmIIQstCxbBY1iwmKt3/FwKbK9Dc02sy+aJxpHSN1gRh7cHl5bn3zszM/MKvzFx4LjptKbZvv/yuQqHxfdlsbq21sGNrv37uuaNMnBqXprIkkmoVqxQx4CIoSonjCnwnLY291aZpPeFZNBpndevbdXHyOWymYC/ZvMn0D/Tw9KFRx3UkYRicDsPgf5w+/eKnUoaHHfjFX5q6+Fl1jgAtO3Zc9TbP89/2uhsuGzx2corJ6RWMSXRQLRNXyyKqlYUJAyGSGKM0whoqscIVgozrpNvLrot2PbxM1jrZvPVyBetn8yhtnS0beuntKvG17zx5SgjzqdHRY58CFi6qan951+Yufn7w4mR7+9rburs73pTJZK7z/UxOOukmZboZkRilEmu0snEU09XeRJwkzC9WcT0XIR3hOK6QUkoh0laaVookiYNKNXhkfn7unnJ59t7Vi5M/q9R/rgCsjrPqG1Y/6Onp2djU1Haj52VvdKS8XDqy33Fcz5EO0pFUayG33HwlK+UKDz1+lFzWQ2uN1ookUYnRakJp9YxS8XdXVhYemJub+//z6uwPjvfjLk/39PQM5HINg1L6A44ju4SgpJTKinQHN7SWJaWSKa2TiUolPDk/P/lLuTz9i3zk7t273XoR8jM9w8PDv/Dr8/8XXc0q6P4jAxQAAAAASUVORK5CYII=" alt="LR" style="width:38px;height:38px;display:block"></div>
      ${SECOES.map(([k, n]) => `<button class="rb" data-s="${k}">${svg(k)}<span class="tip">${n}</span></button>`).join('')}
      <div class="esp"></div>
      <button class="rb" data-acao="dividir">${svg('dividir')}<span class="tip">Tela dividida (F3)</span></button>
      <button class="rb" data-acao="castelo">${svg('castelo')}<span class="tip">Todas ao castelo</span></button>
      <button class="rb" data-acao="parar" style="color:#ff8a8f">${svg('stop')}<span class="tip">Parar tudo</span></button>
    </div>
    <div class="toast"></div>`;
  document.body.appendChild(el);
  setTimeout(() => dispatchEvent(new Event('resize')), 300);   // a moldura recalcula o tamanho das abas
  let secao = 'diarias';
  const $ = s => el.querySelector(s);
  const corpo = $('.corpo');

  function toast(msg) { const t = $('.toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3500); }
  function abrir(s) { secao = s; el.classList.remove('fechado'); renderizar(); if (s === 'minas') atualizarMinas(); if (s === 'visual') listarImagens(); }
  function alternar() { el.classList.toggle('fechado'); if (!el.classList.contains('fechado')) renderizar(); }
  function fecharPainelSeCelular() { if (APP && APP.android) el.classList.add('fechado'); }
  window.__lrBolsaSaiu = () => toast('Modo bolsa desligado.');

  el.querySelector('.rail').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.acao === 'parar') { parar(); toast('Tudo parado.'); return; }
    if (b.dataset.acao === 'recarregarAtu') { aplicarAtualizacao(); return; }
    if (b.dataset.acao === 'baixarLauncher') { APP && APP.baixarLauncher && APP.baixarLauncher(); return; }
    if (b.dataset.acao === 'modoBolsa') { if (APP && APP.modoBolsa) { fecharPainelSeCelular(); APP.modoBolsa(true); } return; }
    if (b.dataset.acao === 'dividir') { alternarGrade(); return; }
    if (b.dataset.acao === 'castelo') { castelo(); toast('Mandando todas as contas para o castelo…'); return; }
    if (b.dataset.s) { if (!el.classList.contains('fechado') && secao === b.dataset.s) alternar(); else abrir(b.dataset.s); }
  });
  $('.logo').onclick = alternar;
  $('.x').onclick = () => el.classList.add('fechado');
  addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); alternar(); } }, true);
  // as teclas também chegam pelas abas do jogo
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { const w = f.contentWindow; if (!w.__lrF2) { w.__lrF2 = 1; w.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); alternar(); } }, true); } } catch (_) {} } }, 3000);

  // =====================================================================
  // Tela dividida: todas as contas logadas aparecem ao mesmo tempo.
  // A conta principal fica grande em cima; as outras dividem a parte de baixo.
  // F3 liga/desliga. Clique no nome de uma conta para trazê-la para cima.
  // =====================================================================
  const grade = { on: false, principal: null, timer: 0 };
  const cssGrade = `
  html.lrgrade #lr-conteudo{display:grid !important;gap:3px !important;background:#05060a !important;overflow:hidden !important;padding:0 !important}
  html.lrgrade #lr-conteudo > :not(.lrg-item){display:none !important}
  html.lrgrade .lrg-item{display:block !important;position:relative !important;inset:auto !important;left:auto !important;top:auto !important;right:auto !important;bottom:auto !important;
    width:auto !important;height:auto !important;min-width:0 !important;min-height:0 !important;visibility:visible !important;opacity:1 !important;transform:none !important;overflow:hidden !important;margin:0 !important;z-index:auto !important}
  html.lrgrade .lrg-item iframe{position:absolute !important;inset:0 !important;width:100% !important;height:100% !important;display:block !important;visibility:visible !important}
  html.lrgrade .lrg-item.lrg-principal{outline:2px solid rgba(246,199,94,.55);outline-offset:-2px}
  .lrg-rot{position:absolute;z-index:5;left:50%;top:2px;transform:translateX(-50%);display:flex;gap:6px;align-items:center;background:rgba(10,10,14,.78);border:1px solid rgba(246,199,94,.35);
    color:#f3e6c4;font:600 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:999px;cursor:pointer;user-select:none;white-space:nowrap}
  .lrg-rot:hover{background:rgba(40,30,12,.92)} .lrg-rot b{color:#f6c75e;font-weight:700} .lrg-rot i{font-style:normal;opacity:.75}
  html:not(.lrgrade) .lrg-rot{display:none}`;
  const stG = document.createElement('style'); stG.textContent = cssGrade; document.head.appendChild(stG);

  // cada conta = o bloco da aba que contém o iframe (filho direto da área de conteúdo)
  function blocosDasContas() {
    const cont = document.getElementById('lr-conteudo'); if (!cont) return { cont: null, itens: [] };
    const itens = [];
    for (const f of cont.querySelectorAll('iframe')) {
      let b = f; while (b.parentElement && b.parentElement !== cont) b = b.parentElement;
      if (b.parentElement === cont && !itens.includes(b)) itens.push(b);
    }
    return { cont, itens };
  }
  const visivel = b => { const r = b.getBoundingClientRect(); return r.width > 50 && r.height > 50 && getComputedStyle(b).visibility !== 'hidden'; };
  function nomeDaConta(b) {
    const f = b.querySelector('iframe'); const j = f && jogoSync(f);
    return (j && j.jogador && (j.jogador.apelido || ('#' + j.jogador.id))) || 'carregando…';
  }
  function montarGrade() {
    const { cont, itens } = blocosDasContas();
    if (!cont || itens.length < 2) { if (grade.on) desligarGrade(true); return; }
    if (!grade.principal || !itens.includes(grade.principal)) grade.principal = itens.find(visivel) || itens[0];
    const outros = itens.filter(b => b !== grade.principal); const n = itens.length;
    // 4 contas, ou 6 ou mais: quadrados iguais (2×2, 3×2, 3×3…). 2, 3 ou 5: a principal em cima, as outras embaixo.
    const iguais = n === 4 || n >= 6;
    if (iguais) {
      const cols = Math.ceil(Math.sqrt(n)), linhas = Math.ceil(n / cols);
      cont.style.setProperty('grid-template-columns', `repeat(${cols},minmax(0,1fr))`, 'important');
      cont.style.setProperty('grid-template-rows', `repeat(${linhas},minmax(0,1fr))`, 'important');
    } else {
      const colsBaixo = n <= 3 ? n - 1 : 2;
      const linhasBaixo = Math.ceil(outros.length / colsBaixo);
      cont.style.setProperty('grid-template-columns', `repeat(${colsBaixo},minmax(0,1fr))`, 'important');
      cont.style.setProperty('grid-template-rows', `${linhasBaixo > 1 ? 1.2 : 1}fr repeat(${linhasBaixo},minmax(0,1fr))`, 'important');
    }
    for (const b of itens) {
      b.classList.add('lrg-item'); b.classList.toggle('lrg-principal', b === grade.principal);
      // nos quadrados iguais cada conta fica no lugar da sua aba; a principal só ganha o contorno dourado
      b.style.setProperty('order', iguais ? String(itens.indexOf(b)) : b === grade.principal ? '0' : String(1 + outros.indexOf(b)), 'important');
      b.style.setProperty('grid-column', !iguais && b === grade.principal ? '1 / -1' : 'auto', 'important');
      let r = b.querySelector(':scope > .lrg-rot');
      if (!r) { r = document.createElement('div'); r.className = 'lrg-rot'; r.title = 'Trazer esta conta para cima'; r.onclick = ev => { ev.stopPropagation(); grade.principal = b; montarGrade(); avisarTamanho(); }; b.appendChild(r); }
      const nome = nomeDaConta(b);
      const html = b === grade.principal ? `<b>★ ${esc(nome)}</b>` : iguais ? `${esc(nome)}` : `${esc(nome)} <i>↑ trazer</i>`;
      if (r.innerHTML !== html) r.innerHTML = html;
    }
  }
  // O site manda "frente:false" para as abas que não estão selecionadas e o jogo delas cai para um
  // ritmo de segundo plano (quase parado). Na tela dividida todas ficam "na frente", no FPS escolhido.
  const fpsGrade = () => { const n = fpsAtual(); return n >= 25 ? n : 60; };
  function manterTodasNaFrente() {
    if (!grade.on) return;
    for (const f of document.querySelectorAll('iframe')) {
      try {
        const w = f.contentWindow;
        if (!w.__lrFrenteGuard) {
          w.__lrFrenteGuard = 1;
          // se o site mandar "fundo" enquanto a tela está dividida, desfaz na hora
          w.addEventListener('message', ev => {
            const m = ev.data;
            if (grade.on && m && m.lr === 1 && m.tipo === 'frente' && m.frente !== true) setTimeout(() => frente(w, true), 0);
          });
        }
        frente(w, true);
      } catch (_) {}
    }
  }
  function frente(w, sim) { try { w.postMessage({ lr: 1, tipo: 'frente', frente: !!sim, fps: sim ? fpsGrade() : 25 }, location.origin); } catch (_) {} }
  function avisarTamanho() {
    dispatchEvent(new Event('resize'));
    for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.dispatchEvent(new Event('resize')); } catch (_) {} }
  }
  function ligarGrade(silencioso) {
    const { itens } = blocosDasContas();
    if (itens.length < 2) { if (!silencioso) toast('Tela dividida precisa de 2 ou mais contas abertas.'); return false; }
    grade.on = true; document.documentElement.classList.add('lrgrade'); montarGrade();
    clearInterval(grade.timer); grade.timer = setInterval(() => { montarGrade(); manterTodasNaFrente(); }, 1500); manterTodasNaFrente();
    setTimeout(avisarTamanho, 50); setTimeout(avisarTamanho, 600);
    if (!silencioso) toast(`Tela dividida: ${itens.length} contas. F3 volta ao normal.`);
    marcarRail(); return true;
  }
  function desligarGrade(silencioso) {
    grade.on = false; clearInterval(grade.timer); document.documentElement.classList.remove('lrgrade');
    const { cont, itens } = blocosDasContas();
    if (cont) { cont.style.removeProperty('grid-template-columns'); cont.style.removeProperty('grid-template-rows'); }
    for (const b of itens) { b.classList.remove('lrg-item', 'lrg-principal'); b.style.removeProperty('order'); b.style.removeProperty('grid-column'); }
    // devolve o ritmo normal: só a aba visível fica na frente
    for (const b of itens) { const f = b.querySelector('iframe'); if (f) frente(f.contentWindow, !b.hidden && b.getBoundingClientRect().width > 50); }
    // volta mostrando a conta que estava em cima: clica na aba dela na barra do site, se existir
    setTimeout(avisarTamanho, 50);
    if (!silencioso) toast('Tela normal.');
    marcarRail();
  }
  const alternarGrade = () => grade.on ? desligarGrade() : ligarGrade();
  function marcarRail() { const b = el.querySelector('[data-acao="dividir"]'); if (b) b.classList.toggle('on', grade.on); }
  addEventListener('keydown', e => { if (e.key === 'F3') { e.preventDefault(); alternarGrade(); } }, true);
  setInterval(() => { for (const f of document.querySelectorAll('iframe')) { try { const w = f.contentWindow; if (!w.__lrF3) { w.__lrF3 = 1; w.addEventListener('keydown', e => { if (e.key === 'F3') { e.preventDefault(); alternarGrade(); } }, true); } } catch (_) {} } }, 3000);

  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function blocoContas(modo) {
    const lista = [...estado.placar.values()].filter(p => !modo || p.modo === modo);
    if (!lista.length) return '';
    const fmt = p => ({ ilha: p.v + ' coletado(s)', ilhaEvento: p.v + ' vencido(s)', ciclo: p.v + ' missão(ões)', arredores: p.v + ' explorações', campanha: p.v + ' rodadas', planos: p.v + ' plano(s)', multi: p.v + ' mapa(s)', diarias: '', fazenda: '', campo: '', lojaguilda: '', ceu: '', mimos: '' }[p.modo] ?? (p.v + 'V · ' + p.d + 'D'));
    return `<div class="rot">Contas</div><div class="contas">${lista.map(p => `<div class="conta"><div class="av">${esc((p.nome || '?')[0].toUpperCase())}</div>
      <div><b>${esc(p.nome)}</b><span title="${esc(p.status)}">${esc(p.status || '—')}</span></div>${fmt(p) ? `<div class="badge">${esc(fmt(p))}</div>` : ''}</div>`).join('')}</div>`;
  }
  const ICO_EST = { ok: ['✓', 'var(--ok)', 'Feito'], hoje: ['✓', '#8fbf9a', 'Já feito hoje'], na: ['—', 'var(--mut)', 'Indisponível'], erro: ['✕', '#ff8a8f', 'Erro'], rodando: ['●', 'var(--ouro1)', 'Fazendo agora'], espera: ['○', 'var(--mut)', 'Na fila'], parado: ['■', 'var(--mut)', 'Parado'], off: ['–', 'var(--mut)', 'Desmarcada'] };
  function blocoResumoDiarias() {
    const res = estado.resumo || {}; const ids = Object.keys(res); if (!ids.length) return '';
    return ids.map(id => {
      const p = estado.placar.get(+id) || {}; const lista = res[id];
      const feitos = lista.filter(r => r.est === 'ok' || r.est === 'hoje').length;
      const pct = Math.round(lista.filter(r => !['espera', 'rodando'].includes(r.est)).length / lista.length * 100);
      return `<div class="card"><div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><div class="av">${esc((p.nome || '?')[0].toUpperCase())}</div>
        <div style="flex:1"><b>${esc(p.nome || id)}</b><div class="barra" style="margin-top:6px"><div style="width:${pct}%"></div></div></div><span class="badge">${feitos}/${lista.length}</span></div>
        ${lista.map(r => { const [ic, cor, rot] = ICO_EST[r.est] || ICO_EST.espera; return `<div style="display:grid;grid-template-columns:18px 1fr auto;gap:8px;align-items:center;padding:5px 2px;border-top:1px solid var(--ln)">
          <span style="color:${cor};font-weight:700;text-align:center">${ic}</span><span>${esc(r.nome)}${r.est === 'erro' ? `<br><small style="color:#ff8a8f">${esc(r.msg)}</small>` : ''}</span>
          <small style="color:${cor}">${r.est === 'ok' ? esc(r.msg) : rot}</small></div>`; }).join('')}</div>`;
    }).join('');
  }
  // contas abertas agora (para escolher onde cada automação roda)
  function contasAbertas() {
    const l = new Map(vistas);
    for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.jogador && j.jogador.id) l.set(j.jogador.id, j.jogador.apelido || ('#' + j.jogador.id)); }
    return [...l].map(([id, nome]) => ({ id, nome }));
  }
  const excluidas = modo => new Set(((cfg.excluidas || {})[modo]) || []);
  function blocoEscolhaContas(modo) {
    const l = contasAbertas(); if (!l.length) return '';
    const ex = excluidas(modo); const marcadas = l.filter(x => !ex.has(x.id)).length;
    return `<div class="rot" style="margin-top:10px">Rodar em (${marcadas}/${l.length})</div><div class="chips">${l.map(x => `<label class="chip" style="cursor:pointer;display:inline-flex;gap:6px;align-items:center;${ex.has(x.id) ? 'opacity:.5' : 'box-shadow:inset 0 0 0 1px rgba(246,199,94,.5)'}"><input type="checkbox" data-conta="${x.id}" data-modo="${modo}" ${ex.has(x.id) ? '' : 'checked'} style="accent-color:#f6c75e">${esc(x.nome)}${(() => { const r = porConta.get(x.id); return r && r.modo !== modo ? ` <small style="color:var(--ouro1)">· em ${esc(((AUTOMACOES[r.modo] || {}).titulo || r.modo).split(' (')[0])}</small>` : ''; })()}</label>`).join('')}</div>${l.some(x => !ex.has(x.id) && porConta.has(x.id) && porConta.get(x.id).modo !== modo) ? '<p style="margin:4px 0 0"><small style="color:var(--mut)">Contas marcadas que já estão em outra automação passam para esta. As desmarcadas continuam no que estão fazendo.</small></p>' : ''}`;
  }
  function renderAutomacao(k) {
    const a = AUTOMACOES[k]; const rodando = rodandoModo(a.modo);
    return `<div class="card"><h3>${a.titulo}</h3><p>${a.desc}</p>${rodando ? '' : blocoEscolhaContas(a.modo)}<div class="linha">
      ${rodando ? `<button class="btn stop" data-parar="${a.modo}">${svg('stop', 15)} Parar</button>` : `<button class="btn pri" data-iniciar="${a.modo}">${svg('play', 15)} Iniciar nas contas marcadas</button>`}
      </div></div>${[...estado.placar.values()].some(p => p.modo === a.modo) ? (a.modo === 'diarias' && estado.resumo && Object.keys(estado.resumo).length ? blocoResumoDiarias() : blocoContas(a.modo)) : ''}${estado.msg ? `<p style="color:#e0a060">${esc(estado.msg)}</p>` : ''}`;
  }
  // valor mostrado no painel: o da conta em edição (se tiver próprio) ou o padrão
  const vc = k => editConta != null && POR_CONTA.has(k) ? cc(editConta, k) : cfg[k];
  const proprio = k => editConta != null && cfg.porConta[editConta] && Object.prototype.hasOwnProperty.call(cfg.porConta[editConta], k);
  const marca = k => proprio(k) ? ' <small style="color:#f6c75e">● desta conta</small>' : '';
  const sw = (k, txt, sub) => { const so = editConta != null && !POR_CONTA.has(k);
    return `<div class="campo"${so ? ' style="opacity:.55"' : ''}><div>${txt}${marca(k)}${sub || so ? `<br><small style="color:var(--mut)">${sub || ''}${so ? (sub ? ' · ' : '') + 'vale para todas as contas' : ''}</small>` : ''}</div><label class="sw"><input type="checkbox" data-c="${k}" ${vc(k) ? 'checked' : ''} ${so ? 'disabled' : ''}><span></span></label></div>`; };
  // seletor "configurar para": padrão (todas) ou uma conta específica
  function barraConta() {
    const l = contasAbertas();
    const nome = id => (l.find(x => x.id === id) || {}).nome || ('#' + id);
    const temProprio = id => cfg.porConta[id] && Object.keys(cfg.porConta[id]).length;
    const ids = [...new Set([...l.map(x => x.id), ...Object.keys(cfg.porConta).map(Number).filter(temProprio)])];
    const opts = `<option value="" ${editConta == null ? 'selected' : ''}>Padrão (todas as contas)</option>` + ids.map(id => `<option value="${id}" ${editConta === id ? 'selected' : ''}>${esc(nome(id))}${temProprio(id) ? ' ●' : ''}</option>`).join('');
    const n = editConta != null && temProprio(editConta) ? Object.keys(cfg.porConta[editConta]).length : 0;
    return `<div class="card" style="border-color:rgba(246,199,94,.35)"><div class="campo"><div>Configurar para<br><small style="color:var(--mut)">${editConta == null ? 'vale para todas as contas que não tiverem configuração própria' : 'só esta conta — o que não mudar aqui segue o padrão'}</small></div><select data-editconta>${opts}</select></div>${n ? `<div class="linha"><button class="btn sec" data-resetconta="${editConta}">Voltar esta conta ao padrão (${n} ajuste${n > 1 ? 's' : ''})</button></div>` : ''}</div>`;
  }
  function renderMinas() {
    const partes = [];
    for (const { nome, lista } of minasEstado.contas.values()) {
      const e = lista.filter(m => m.elite).length, cm = lista.length - e, col = lista.reduce((a, m) => a + m.coletar, 0);
      partes.push(`<div class="rot">${esc(nome)}</div><div class="chips"><span class="chip el">◆ ${e} elite</span><span class="chip">◇ ${cm} comum</span><span class="chip">${col} para coletar</span></div>` +
        lista.sort((a, b) => b.elite - a.elite || a.prox - b.prox).map(m => {
          const ciclo = 3600e3; const pct = Math.max(0, Math.min(100, 100 - (m.prox - Date.now()) / ciclo * 100));
          return `<div class="mina"><i class="${m.elite ? 'el' : ''}">${m.elite ? '◆' : '◇'}</i><div><b>${m.elite ? 'Mina Elite' : 'Mina Comum'}</b> <small>${m.andar === 3 ? '1º piso' : m.andar === 9 ? '5º piso' : m.andar === 16 ? 'último piso (grande)' : 'andar ' + m.andar}</small><br><small>${esc(m.nomePlano)} · ${m.posPlano}º no transmissor</small>
            <div class="barra"><div style="width:${pct}%"></div></div><small>próximo em ${mmss(m.prox - Date.now())} · acaba em ${mmss(m.fim - Date.now())}</small></div><span class="badge">${m.coletar}×</span></div>`;
        }).join(''));
    }
    return `<div class="card"><h3>Minas dos planos</h3><p>Atualiza sozinho a cada 2 minutos — sem abrir a janela do jogo.</p><div class="linha"><button class="btn" data-coletar>${coletando ? 'Coletando…' : 'Coletar tudo'}</button><button class="btn sec" data-minas>Atualizar agora</button></div>${sw('minasAuto', 'Coletar sozinho', 'a cada 10 minutos, em todas as contas abertas')}${sw('minasAviso', 'Avisar quando a mina acabar', 'quando o tempo chega a zero; a mensagem fica na tela até você confirmar')}</div>` +
      (partes.join('') || '<div class="vazio">Carregando minas…</div>');
  }
  function renderConfig() {
    const opcoesCamp = (window.__lrCampanhas || []).map(t => `<option value="${t.CampaignId}" ${+vc('campanha') === +t.CampaignId ? 'selected' : ''}>Nv ${t.MinLevel}-${t.MaxLevel} · ${esc(t.CampaignName)}</option>`).join('') || `<option>${vc('campanha')}</option>`;
    return barraConta() + `<div class="card"><h3>Jogo</h3>
      <div class="campo"${editConta != null ? ' style="opacity:.55"' : ''}><div data-fpstit>Velocidade (FPS)<br><small style="color:var(--mut)">25 = 1×, 60 = 2,4×${fpsLivre ? ', 120 = 4,8×' : ''}${editConta != null ? ' · vale para todas as contas' : ''}</small></div><select data-c="fps" ${editConta != null ? 'disabled' : ''}>${opcoesFps().map(n => `<option ${fpsAtual() === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div>${fpsPedir ? '<div class="campo"><input data-fpscod placeholder="Código" autocomplete="off" spellcheck="false" style="flex:1;min-width:0;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"><button class="btn" data-fpsok>Liberar</button></div>' : ''}
      ${sw('autoLuta', 'Ligar o Auto nas lutas', 'clica no botão Auto no começo da luta, também quando você joga à mão; se desligar o Auto durante a luta, ele respeita')}${sw('coletarOnline', 'Coletar pacotes online', 'pega o Pacote Online e o baú ao lado do personagem assim que a contagem acaba, em todas as contas abertas')}${sw('reconectar', 'Reconexão automática', 'se a conexão cair, recarrega a aba e retoma a automação')}${sw('pvpUmaPorVez', 'Coliseu: uma conta procura por vez', 'com várias contas no Coliseu, cada uma só procura depois que a anterior entrou em combate — assim elas não se enfrentam (o servidor não conta essas lutas)')}${sw('dividirPvp', 'Dividir a tela na Arena/Coliseu', 'ao iniciar, mostra todas as contas ao mesmo tempo (F3 alterna)')}${sw('aberturaPvp', 'Abertura na Arena/Coliseu', 'usa as teclas abaixo, uma por vez, antes de ligar o Auto')}<div class="campo"><div>Sequência de abertura${marca('aberturaTeclas')}<br><small style="color:var(--mut)">teclas do atalho, separadas por vírgula (1-5, Q, E, R, F, Z, X)</small></div><input data-c="aberturaTeclas" value="${esc(vc('aberturaTeclas'))}" style="width:90px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>${sw('lutaRapida', 'Lutas aceleradas', 'experimental — tira a trava de 60 nas lutas')}</div>
      <div class="card"><h3>Campanha</h3><div class="campo"><div>Campanha da varredura${marca('campanha')}</div><select data-c="campanha">${opcoesCamp}</select></div></div>
      <div class="card"><h3>Guilda (Diárias)</h3><div class="campo"><div>Contribuição diária de ouro${marca('contribuicaoOuro')}<br><small style="color:var(--mut)">0 = não contribui. Ex.: 50000000 = 50 milhões</small></div><input data-c="contribuicaoOuro" inputmode="numeric" value="${esc(vc('contribuicaoOuro') || 0)}" style="width:110px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div></div>
      <div class="card"><h3>Planos</h3>${sw('protetor', 'Conquistar protetores', 'em cada piso que passar, procura o Protetor (do lado do castelo ou um pouco abaixo) e luta com ele antes de seguir')}${sw('planosVoltaRapida', 'Voltar rápido das lutas', 'assim que o resultado da luta chega, volta ao mapa sem esperar a tela final (uns 5 s a menos por luta)')}
        <div class="campo"><div>Skills nas lutas dos Planos${marca('planosTeclas')}<br><small style="color:var(--mut)">teclas do atalho na ordem (1-5, Q, E, R, F, Z, X). Usa a próxima que não está em recarga; com todas em recarga, o Auto faz o turno. Vazio = só Auto</small></div><input data-c="planosTeclas" value="${esc(vc('planosTeclas') || '')}" placeholder="ex.: q, 2" style="width:90px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div></div>
      <div class="card"><h3>Atalhos</h3><p>F2 abre e fecha este painel. F3 liga a tela dividida (todas as contas ao mesmo tempo). O botão vermelho do trilho para tudo.</p></div>
      ${blocoCelular()}${blocoAtualizacao()}
      <p style="text-align:center;margin:6px 0"><button class="btn sec" data-acao="verNovidades">Ver novidades desta versão</button></p>${APP ? `<p style="color:var(--mut);font-size:11px;text-align:center">Legend Remake Plus · launcher ${esc(vCurta(APP.versao))}${infoAtu() && vCurta(infoAtu().painel) !== vCurta(infoAtu().app) ? ' · painel v' + esc(vCurta(infoAtu().painel)) : ''}</p>` : ''}`;
  }
  // ---------- atualização automática (o launcher baixa o painel novo do GitHub; vale ao recarregar) ----------
  const infoAtu = () => { try {
    const a = APP && APP.atualizacao ? APP.atualizacao() : null;
    if (a && a.baixouAgora && a.baixouAgora.versao === a.painel) a.baixouAgora = null;   // esse painel já é o que está em uso: não oferece de novo
    return a; } catch (_) { return null; } };
  function aplicarAtualizacao() {
    if (!APP) return;
    const verbo = APP.reiniciar ? 'Fechar e abrir o launcher' : 'Recarregar';
    if (modosRodando().length && !confirm(verbo + ' agora para usar o painel novo? As automações rodando vão parar.')) return;
    if (APP.reiniciar) { toast('Reiniciando o launcher… ele abre de novo em alguns segundos.'); APP.reiniciar(); } else if (APP.recarregar) APP.recarregar();
  }
  // ---------- celular (app Android) ----------
  function blocoCelular() {
    if (!(APP && APP.android)) return '';
    return `<div class="card"><h3>Modo bolsa</h3>
      <p style="margin:0 0 8px"><small>Deixa a tela preta com brilho mínimo e trava os toques, para guardar o celular no bolso ou na bolsa. O jogo e as automações continuam rodando. Para sair, segure o dedo na tela por 2 segundos.</small></p>
      <button class="btn" data-acao="modoBolsa">Ligar modo bolsa</button>
      <p style="margin:8px 0 0"><small style="color:var(--mut)">Dica: deixe o celular carregando nas sessões longas; a tela continua ligada (preta) para o jogo não pausar.</small></p></div>`;
  }
  function blocoAtualizacao() {
    const a = infoAtu(); if (!a) return '';
    const pronto = a.launcherBaixado, novo = pronto ? null : a.launcherNovo, baixando = !pronto && typeof a.launcherBaixando === 'number';
    const btReinicia = '<button class="btn" data-acao="recarregarAtu" style="margin-top:6px">Reiniciar o launcher</button>';
    return `<div class="card"><h3>Atualização</h3>
      <div class="campo"><div>Atualizar sozinho<br><small style="color:var(--mut)">ao abrir (e de 3 em 3 horas) o launcher baixa o painel novo do GitHub; vale na próxima vez que a página carregar</small></div><label class="sw"><input type="checkbox" data-atu ${a.ligada ? 'checked' : ''}><span></span></label></div>
      <p style="margin:4px 0 0"><small>Painel em uso: <b>v${esc(vCurta(a.painel))}</b> · ${APP.android ? 'app Android' : 'launcher'} v${esc(vCurta(a.app))}${a.erro ? ` · <span style="color:#e88">não conseguiu verificar (${esc(a.erro)})</span>` : ''}</small></p>
      ${pronto ? `<p style="margin:8px 0 0">Launcher novo baixado${pronto.novidades ? ': ' + esc(pronto.novidades) : '.'} Ao reiniciar, ele fecha, se atualiza e abre de novo.</p>${btReinicia}` : ''}
      ${a.baixouAgora && !pronto ? `<p style="margin:8px 0 0">Painel <b>v${esc(vCurta(a.baixouAgora.versao))}</b> baixado.${a.baixouAgora.novidades ? ' ' + esc(a.baixouAgora.novidades) : ''}</p><button class="btn" data-acao="recarregarAtu" style="margin-top:6px">${APP.reiniciar ? 'Reiniciar o launcher' : 'Recarregar agora'}</button>` : ''}
      ${baixando ? `<p style="margin:8px 0 0">Baixando o launcher novo… ${a.launcherBaixando | 0}%</p>` : novo ? `<p style="margin:8px 0 0">Saiu ${APP.android ? 'um <b>app' : 'um <b>launcher'} novo</b>${novo.novidades ? ': ' + esc(novo.novidades) : ''}. Esta versão do painel já é a mais nova que funciona no seu ${APP.android ? 'app' : 'launcher'}.</p><button class="btn" data-acao="baixarLauncher" style="margin-top:6px">Baixar o ${APP.android ? 'app' : 'launcher'} novo</button>` : ''}</div>`;
  }
  // aviso único por sessão: painel novo baixado / launcher novo
  setTimeout(function avisoAtualizacao() {
    const a = infoAtu(); if (!a) return;
    if (a.baixouAgora && !window.__lrAvisouAtu) { window.__lrAvisouAtu = true; toast(`Painel v${vCurta(a.baixouAgora.versao)} baixado — vale ao recarregar (Configurações › Atualização).`); }
    else if (a.launcherNovo && typeof a.launcherBaixando === 'number') setTimeout(avisoAtualizacao, 15000);
    else if (a.launcherNovo && !window.__lrAvisouLauncher) { window.__lrAvisouLauncher = true; toast(a.launcherBaixado ? 'Launcher novo baixado — clique em Reiniciar o launcher (Configurações › Atualização).' : 'Saiu um launcher novo — veja em Configurações › Atualização.'); }
    else if (!a.baixouAgora && !a.launcherNovo) setTimeout(avisoAtualizacao, 60000);
  }, 15000);

  // ---------- Visual: trocar imagens do jogo (só no app) ----------
  let imagens = [];
  function listarImagens() {
    const vistos = new Map();
    for (const f of document.querySelectorAll('iframe')) {
      try {
        for (const e of f.contentWindow.performance.getEntriesByType('resource')) {
          const u = e.name; if (!/\/h5\/(assets|r)\/.*\.(webp|png|jpe?g)/i.test(u)) continue;
          const chave = u.replace(/\?.*$/, '').replace(/^https?:\/\/[^/]+/, '');
          if (!vistos.has(chave)) vistos.set(chave, { url: u, chave, tam: e.encodedBodySize || 0 });
        }
      } catch (_) {}
    }
    imagens = [...vistos.values()].sort((a, b) => b.tam - a.tam).slice(0, 60);
    if (secao === 'visual') renderizar();
  }
  const miniCache = new Map();
  function preencherMinis() {
    for (const im of corpo.querySelectorAll('img[data-mini]')) {
      const t = im.dataset.mini; if (im.src) continue;
      if (miniCache.has(t)) { im.src = miniCache.get(t); continue; }
      fonteCastelo(t, 0.22).then(c => { const u = c.toDataURL('image/jpeg', 0.82); miniCache.set(t, u); im.src = u; }).catch(() => { im.alt = 'sem imagem'; });
    }
  }
  function renderVisual() {
    const temas = APP ? (APP.temas() || {}) : {};
    const ativos = Object.keys(temas).filter(k => k.startsWith('/'));
    const vc = VIS;
    const temProprio = !!temas['castelo:proprio'];
    const cards = TEMAS_CASTELO.filter(([id]) => id !== 'proprio' || APP).map(([id, titulo]) => {
      const vazio = id === 'proprio' && !temProprio;
      return `<div class="img ${vc.castelo === id ? 'ativo' : ''}" data-fcastelo="${id}" style="aspect-ratio:1.58">${vazio ? `<div style="display:grid;place-items:center;height:100%;color:var(--mut);text-align:center;padding:8px">+ escolher imagem<br><small>1596×1009</small></div>` : `<img data-mini="${id}">`}<small>${titulo}</small></div>`;
    }).join('');
    const blocoCastelo = `<div class="card"><h3>Tema do castelo (tela inicial)</h3><p>Troca na hora, em todas as contas — sem recarregar e sem relogar. Os temas recolorem as árvores, a grama e o céu; os prédios ficam no lugar. Também dá para usar uma imagem sua de 1596×1009.</p>
        <div class="linha"><a class="btn sec" href="${CAST_URL(0)}" download="castelo-original.webp" style="text-decoration:none">Baixar original</a>${temProprio && vc.castelo !== 'proprio' ? '' : ''}</div></div>
      <div class="card">${sw('particulas', 'Efeitos animados', 'pétalas na Cerejeira, neve no Inverno, folhas no Outono, vaga-lumes na Noite')}</div>
      <div class="grade" style="grid-template-columns:1fr 1fr">${cards}</div>`;
    const opcCrit = [['vermelho', 'Clássico vermelho forte'], ['flash', 'Clássico dourado (original do Flash)'], ['novo', 'Atual do jogo']];
    const blocoNumeros = `<div class="card"><h3>Números de dano</h3><p>Volta o visual antigo do crítico: números estilizados, "Crítico" desenhado e a mancha de sangue atrás (imagens originais da época do Flash). Vale a partir da próxima luta.</p>
      <div class="campo"><div>Crítico</div><select data-c="estiloCritico">${opcCrit.map(([v, n]) => `<option value="${v}" ${(cfg.estiloCritico || 'vermelho') === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      ${sw('danoNormalClassico', 'Dano normal com números clássicos', 'usa os mesmos números antigos no dano comum')}</div>`;
    const fundos = Array.from({ length: 17 }, (_, i) => i + 1);
    const podeProprio = APP && !APP.android, batPropria = !!temas['batalha:proprio'];
    const blocoBatalha = `<div class="card"><h3>Fundo das batalhas</h3><p>17 cenários de luta do servidor. O escolhido vale para todas as lutas e entra na próxima luta, sem recarregar.${podeProprio ? ' Também dá para usar uma imagem sua: o ideal é 1500×900, com o chão na metade de baixo.' : ''}</p></div>
      <div class="grade"><div class="img ${!vc.batalha ? 'ativo' : ''}" data-fbatalha="0" style="display:grid;place-items:center;color:var(--mut)">Original</div>${podeProprio ? `<div class="img ${vc.batalha === -1 ? 'ativo' : ''}" data-fbatalha="-1" title="${batPropria ? 'Clique de novo para trocar a imagem' : ''}">${batPropria ? `<img src="lrtema://img/${encodeURIComponent(temas['batalha:proprio'])}?t=${batVersao}"><small>Sua imagem</small>` : '<div style="display:grid;place-items:center;height:100%;color:var(--mut);text-align:center;padding:8px">+ sua imagem</div>'}</div>` : ''}${fundos.map(n => `<div class="img ${vc.batalha === n ? 'ativo' : ''}" data-fbatalha="${n}"><img loading="lazy" src="${BAT_URL(n)}"><small>Cenário ${n}</small></div>`).join('')}</div>`;
    if (!APP) return blocoCastelo + blocoNumeros + blocoBatalha;
    return blocoCastelo + blocoNumeros + blocoBatalha + `<div class="card"><h3>Trocar qualquer imagem</h3><p>Clique numa imagem que o jogo acabou de carregar e escolha uma sua para colocar no lugar. Use o mesmo tamanho da original (aparece embaixo) — folhas de sprites com tamanho diferente ficam desalinhadas.</p>
      <div class="linha"><button class="btn sec" data-listar>Ler imagens de novo</button><button class="btn sec" data-recarregar>Recarregar abas</button><button class="btn sec" data-pasta>Abrir pasta de temas</button></div></div>
      ${ativos.length ? `<div class="rot">Trocas ativas (${ativos.length})</div>` + ativos.map(k => `<div class="mina"><i>🖼</i><div><b>${esc(k.split('/').pop())}</b><small>${esc(k)}</small></div><button class="btn stop" data-remover="${esc(k)}" style="padding:6px 10px">Remover</button></div>`).join('') : ''}
      <div class="rot">Imagens carregadas agora</div>
      ${imagens.length ? `<div class="grade">${imagens.map(i => `<div class="img ${temas[i.chave] ? 'ativo' : ''}" data-trocar="${esc(i.chave)}" title="${esc(i.chave)}"><img loading="lazy" src="${esc(i.url)}"><small data-dim="${esc(i.url)}">${Math.round(i.tam / 1024)} KB</small></div>`).join('')}</div>` : '<div class="vazio">Ande pelo jogo (castelo, arredores…) e clique em "Ler imagens de novo".</div>'}`;
  }
  async function trocarImagem(chave) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const buf = new Uint8Array(await f.arrayBuffer());
      await APP.salvarTema(chave, f.name, buf);
      toast('Imagem trocada. Clique em "Recarregar abas" para ver.'); renderizar();
    };
    inp.click();
  }

  // ---------- Contas (painel geral) e histórico de PvP ----------
  const fmtN = n => { n = +n || 0; const a = Math.abs(n); return a >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' bi' : a >= 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' mi' : a >= 1e4 ? Math.round(n / 1e3) + ' mil' : n.toLocaleString('pt-BR'); };
  const NOME_CENA = { castelo: 'No castelo', batalha: 'Em batalha', sala: 'Na sala PvP', cidade: 'Nos arredores', planos: 'Nos planos', campanha: 'Na campanha', ceu: 'No céu' };
  function linhaTaxa(est) { return est.n ? `<b style="color:${est.taxa >= 50 ? 'var(--ok)' : '#ff8a8f'}">${est.taxa}%</b> <small>(${est.v}V · ${est.d}D)</small>` : '<small style="color:var(--mut)">sem lutas</small>'; }
  // por que a conta ainda não apareceu: jogo abrindo, painel baixando os arquivos (só na primeira vez), sem internet ou falta logar
  function esperaConta(f) {
    try {
      const w = f.contentWindow; if (!w || !w.__baseJs) return 'A aba ainda está abrindo o jogo.';
      if (!f.__jogoMod) { const a = window.__lrModAndamento(w); if (f.__lrErro && a && a.completo) return 'O painel não conseguiu entrar no jogo, tentando de novo. Erro: ' + esc(f.__lrErro); return a && a.erro && !a.lidos ? 'Sem conseguir ler o jogo, tentando de novo. Confira a internet.' : `Preparando o painel${a && a.total ? ` (${a.lidos} de ${a.total})` : ''}. Só demora na primeira vez.`; }
    } catch (_) { return 'O painel não conseguiu ler esta aba.'; }
    return 'Esperando a conta entrar no jogo.';
  }
  function renderContas() {
    const cards = [];
    for (const f of document.querySelectorAll('iframe')) {
      const j = jogoSync(f);
      if (!j || !j.jogador || !j.jogador.id) { cards.push(`<div class="card"><h3>Carregando…</h3><p>${f.__retomar ? 'Reconectando esta conta.' : esperaConta(f)}</p></div>`); continue; }
      const g = j.jogador; const cn = j.cena && j.cena.raiz && j.cena.raiz.name;
      const queda = j._quedaAvisada ? '<span class="chip" style="color:#ff8a8f">conexão caiu</span>' : j.sessaoTomada ? '<span class="chip" style="color:#ff8a8f">aberta em outro lugar</span>' : '<span class="chip" style="color:var(--ok)">● online</span>';
      const hoje = estatisticas(x => x.contaId === g.id && x.t >= hojeIni());
      const it = (rot, val) => `<div style="background:var(--bg2);border-radius:8px;padding:6px 8px"><small style="color:var(--mut)">${rot}</small><br><b>${val}</b></div>`;
      cards.push(`<div class="card"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><h3 style="margin:0;flex:1">${esc(g.apelido)} <small style="color:var(--mut);font-weight:400">nv ${g.nivel} · ${classeDe(g.job | 0)}</small></h3>${queda}</div>
        <p style="margin:0 0 8px">${esc(NOME_CENA[cn] || cn || '—')} · ${esc((estado.placar.get(g.id) || {}).status || 'sem automação')}</p>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">
          ${it('Poder', fmtN(g.poder))}${it('Ouro', fmtN(g.ouro))}${it('Cristais', fmtN(g.cristais))}
          ${it('Diamantes', fmtN(g.diamantes))}${it('Vinculados', fmtN(g.diamantesVinculados))}${it('Energia', (j.mapaMundi && j.mapaMundi.energia) ?? '—')}
          ${it('Essência', (j.castelo && j.castelo.energiaPlanos) ?? (j.planos && j.planos.energyLeft) ?? '—')}${it('PvP hoje', linhaTaxa(hoje))}${it('Minas', (() => { const m = minasEstado.contas.get(g.id); return m ? m.lista.length + ' (' + m.lista.reduce((a, x) => a + x.coletar, 0) + ' p/ coletar)' : '—'; })())}
        </div></div>`);
    }
    return `<div class="card"><h3>Todas as contas</h3><p>Atualiza sozinho. A reconexão automática está ${cfg.reconectar === false ? '<b>desligada</b>' : '<b style="color:var(--ok)">ligada</b>'} (Configurações).</p>${reconexao.log.length ? `<p><small>Últimas reconexões: ${reconexao.log.slice(-3).map(r => esc(r.nome) + ' às ' + new Date(r.t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })).join(' · ')}</small></p>` : ''}</div>` +
      (cards.join('') || '<div class="vazio">Nenhuma conta aberta.</div>');
  }
  function blocoHistorico() {
    const ini = hojeIni(); const sem = Date.now() - 7 * 864e5;
    const contasH = [...new Map(historico.map(x => [x.contaId, x.conta])).entries()];
    // por conta: Arena e Coliseu separados, hoje (o dia do jogo vira às 5h) e nos últimos 7 dias. O tipo vem do horário da luta.
    const tipoDe = x => tipoPvp(x.t);
    const celula = (est, n) => `<div style="text-align:center"><div style="font-size:18px;font-weight:800">${n}</div>${linhaTaxa(est)}</div>`;
    const resumo = contasH.map(([id, nome]) => {
      const de = (tipo, desde) => estatisticas(x => x.contaId === id && x.t >= desde && tipoDe(x) === tipo);
      const aH = de('Arena', ini), cH = de('Coliseu', ini), a7 = de('Arena', sem), c7 = de('Coliseu', sem);
      return `<div class="card"><b>${esc(nome)}</b>
        <div style="display:grid;grid-template-columns:70px 1fr 1fr;gap:6px 10px;align-items:center;margin-top:8px">
          <span></span><small style="text-align:center;color:var(--mut)">Arena</small><small style="text-align:center;color:var(--mut)">Coliseu</small>
          <small style="color:var(--mut)">Hoje</small>${celula(aH, aH.n + ' luta' + (aH.n === 1 ? '' : 's'))}${celula(cH, cH.n + ' luta' + (cH.n === 1 ? '' : 's'))}
          <small style="color:var(--mut)">7 dias</small>${celula(a7, a7.n)}${celula(c7, c7.n)}
        </div></div>`;
    }).join('');
    const ult = [...historico].sort((a, b) => b.t - a.t).slice(0, 40).map(x => {
      const op = x.oponentes.map(o => `${esc(o.nick)} <small style="color:var(--mut)">nv ${o.nivel} · ${o.classe}${o.poder ? ' · ' + fmtN(o.poder) : ''}${o.servidor ? ' · ' + esc(o.servidor) : ''}</small>`).join('<br>') || '<small>—</small>';
      const cor = x.r === 'v' ? 'var(--ok)' : x.r === 'd' ? '#ff8a8f' : 'var(--mut)';
      return `<div class="mina"><i style="color:${cor};font-style:normal;font-weight:800">${x.r === 'v' ? 'V' : x.r === 'd' ? 'D' : '?'}</i><div><small style="color:var(--mut)">${new Date(x.t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${tipoDe(x)} · ${esc(x.conta)}${x.aliados && x.aliados.length ? ' + ' + x.aliados.map(esc).join(', ') : ''}</small><br>${op}</div></div>`;
    }).join('');
    return `<div class="rot">Taxa de vitória</div>${resumo || '<div class="vazio">Nenhuma luta registrada ainda — o histórico começa na próxima Arena/Coliseu.</div>'}
      ${ult ? `<div class="rot">Últimas lutas</div>${ult}<div class="linha" style="margin-top:8px"><button class="btn sec" data-limparhist>Apagar histórico</button></div>` : ''}`;
  }
  function blocoDiarias() {
    const v = String(vc('multiMapa') || 'auto');
    const op = (val, t) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
    const nomes = { bar: 'Bar da Fantasia', arredores: 'Arredores', campanha: 'Campanha (energia)', recompensa: 'Missões de recompensa', ciclo: 'Missões de ciclo', labirinto: 'Labirinto', abismo: 'Abismo', guilda: 'Guilda (contribuição e bênção)', campGuilda: 'Campanha da guilda', lojaGuilda: 'Loja da guilda (itens escolhidos)', arenaEin: 'Arena dos Einherjars', expedicao: 'Expedição de Einherjar', caminhoCeu: 'Caminho do Céu', mimos: 'Reino dos Mimos', multi: 'Multiplayer (Portal dos Heróis)', gloria: 'Caminho da Glória', planos: 'Planos: 1 julgamento', fazenda: 'Fazenda', chefao: 'Chefão Global' };
    const marcas = DIARIAS_IDS.map(id => { const on = vc('diaria_' + id) !== false; return `<label class="chip" style="cursor:pointer"><input type="checkbox" data-c="diaria_${id}" ${on ? 'checked' : ''} style="accent-color:#f6c75e">${esc(nomes[id] || id)}${marca('diaria_' + id)}</label>`; }).join('');
    return barraConta() + `<div class="card"><h3>O que rodar nas Diárias</h3>
      <p style="margin:0 0 8px"><small style="color:var(--mut)">Desmarque o que não quer que a automação faça. Vale por conta, como as outras opções.</small></p>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${marcas}</div></div>
      <div class="card"><h3>Multiplayer (Portal dos Heróis)</h3>
      <div class="campo"><div>Mapa${marca('multiMapa')}<br><small style="color:var(--mut)">a missão diária pede passar 1 vez; o automático pega o mais fácil liberado no seu nível</small></div><select data-c="multiMapa">${op('auto', 'Automático (mais fácil)')}${MAPAS_MULTI.map(([id, n, nv]) => op(id, n + ' · nv ' + nv + '+')).join('')}</select></div>
      <p style="margin:6px 0 0"><small>Entra sozinho, anda até cada monstro na ordem do jogo, luta no Auto, passa os portais, derrota o chefão final, pega o baú e volta ao castelo.</small></p></div>`;
  }
  function blocoMulti() {
    try { for (const f of document.querySelectorAll('iframe')) { const j = jogoSync(f); if (j && j.salas) { lerMapasDoJogo(j); break; } } } catch (_) {}
    const v = String(vc('multiRepetirMapa') || 'auto');
    const op = (val, t) => `<option value="${val}" ${v === String(val) ? 'selected' : ''}>${esc(t)}</option>`;
    return barraConta() + `<div class="card"><h3>O que fazer</h3>
      <div class="campo"><div>Mapa${marca('multiRepetirMapa')}<br><small style="color:var(--mut)">escolha o mapa do drop que você quer; mapas novos aparecem marcados como "novo"</small></div><select data-c="multiRepetirMapa">${op('auto', 'Automático (mais fácil)')}${listaMapasMulti().map(([id, n, nv]) => op(id, n + ' · nv ' + nv + '+')).join('')}</select></div>
      <div class="campo"><div>Quantas vezes${marca('multiVezes')}<br><small style="color:var(--mut)">0 = até acabarem as entradas do dia</small></div><input data-c="multiVezes" type="number" min="0" max="50" value="${+vc('multiVezes') || 0}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>
      <p style="margin:6px 0 0"><small>Cada mapa gasta 1 entrada. A missão diária (Diárias) usa o mapa configurado lá; este botão é separado.</small></p></div>`;
  }
  function blocoFazenda() {
    return barraConta() + `<div class="card"><h3>Amigos</h3>
      ${sw('fazendaAjudar', 'Ajudar nas terras dos amigos', 'reviver plantas mortas, tirar insetos e ervas (dá experiência; o servidor limita por dia)')}
      <p style="margin:6px 0 0"><small style="color:var(--mut)">Vale também para a etapa Fazenda das Diárias.</small></p></div>`;
  }
  function blocoArredores() {
    const v = String(vc('arredoresModo') || 'jogo');
    const op = (val, t) => `<option value="${val}" ${v === val ? 'selected' : ''}>${t}</option>`;
    return barraConta() + `<div class="card"><h3>Exploração</h3>
      <div class="campo"><div>Usar${marca('arredoresModo')}<br><small style="color:var(--mut)">o astrolábio só aparece depois de liberado na conta</small></div><select data-c="arredoresModo">${op('jogo', 'O que estiver no jogo')}${op('arqueologia', 'Arqueologia')}${op('astrolabio', 'Astrolábio')}</select></div>
      ${sw('arredoresMobs', 'Caçar os monstros do dia', 'depois da exploração: 1 chefão, 3 elite e 5 normais; sem chefão, completa com quaisquer até a meta')}
      <div class="campo"><div>Meta de monstros por dia${marca('arredoresMobsMeta')}<br><small style="color:var(--mut)">10 fecha o passe de batalha</small></div><input data-c="arredoresMobsMeta" type="number" min="0" max="30" value="${+vc('arredoresMobsMeta') || 10}" style="width:80px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div></div>`;
  }
  function blocoChefe() {
    const campo = (k, rot, sub, ph) => `<div class="campo"><div>${rot}${marca(k)}<br><small style="color:var(--mut)">${sub}</small></div><input data-c="${k}" value="${esc(vc(k) || '')}" placeholder="${ph}" style="width:120px;background:#15171e;color:var(--tx);border:1px solid var(--ln);border-radius:8px;padding:6px 8px;font-family:inherit"></div>`;
    return barraConta() + `<div class="card"><h3>Como lutar no chefão</h3>
      <div class="campo"><div>Modo de luta${marca('chefeModo')}</div><select data-c="chefeModo"><option value="auto" ${vc('chefeModo') !== 'rotacao' ? 'selected' : ''}>Auto do jogo</option><option value="rotacao" ${vc('chefeModo') === 'rotacao' ? 'selected' : ''}>Sequência de skills (sem Auto)</option></select></div>
      ${campo('chefeTeclas', 'Sequência no modo personagem', 'teclas do atalho na ordem: 1-5, Q, E, R, F, Z, X', 'z, 4, 1, 2, 3')}
      ${campo('chefeAntesDespertar', 'Antes de despertar', 'com o despertar cheio, usa estas teclas e depois desperta (espaço) para virar pet; vazio = desperta direto', '4')}
      ${campo('chefeTeclasPet', 'Sequência no modo pet', 'quando você vira o pet, usa esta (troca sozinho)', '1, 2, 3')}
      <p style="margin:6px 0 0"><small>A cada vez sua, usa a próxima tecla pronta da sequência e volta ao início no fim. Tecla em recarga é pulada.</small></p>
      ${sw('chefeRenascer', 'Ressuscitar na hora (diamantes vinculados)', 'igual a "Batalhar" + "não alertar mais" + OK: paga a ressurreição e volta direto para o chefão')}</div>`;
  }
  function blocoNatal() {
    const feitas = contasAbertas().map(k => `${esc(k.nome)}: ${idasHoje(k.id)}`).join(' · ');
    return barraConta() + `<div class="card"><h3>Idas por dia</h3>
      <div class="campo"><div>Quantas idas fazer hoje${marca('natalIdas')}<br><small style="color:var(--mut)">o prêmio vale em 2 idas por dia; depois disso a líder para de iniciar</small></div><input data-c="natalIdas" type="number" min="1" max="20" value="${esc(vc('natalIdas') || 2)}" style="width:70px"></div>
      <p style="margin:4px 0 0"><small>Feitas hoje (o dia vira às 5h): ${feitas || '—'}</small></p></div>`;
  }
  function blocoPlanos() {
    const op = (v, t) => `<option value="${v}" ${(vc('planosTipo') || 'medio') === v ? 'selected' : ''}>${t}</option>`;
    return barraConta() + `<div class="card"><h3>Tipo de plano</h3>
      <div class="campo"><div>Qual plano abrir${marca('planosTipo')}</div><select data-c="planosTipo">${op('atual', 'Atual (secundário)')}${op('baixo', 'Baixo')}${op('medio', 'Médio')}${op('grande', 'Grande')}</select></div>
      <p style="margin:4px 0 8px"><small>Atual: 1 olho, no 1º piso — sem transmissor nem chave.<br>Baixo e médio: 2 olhos (1º e 5º piso), 1 chave de ouro.<br>Grande: 3 olhos, 2 chaves de ouro pegas no transmissor secundário.</small></p>
      ${sw('planosElite', 'Exigir Mina Elite no 1º piso', 'se a mina do olho do 1º piso for comum, exclui o plano e abre outro')}</div>`;
  }
  function desenharSecao() { if (!el.classList.contains('fechado')) renderizar(); }
  setInterval(() => { if (secao === 'contas' && !el.classList.contains('fechado')) renderizar(); }, 2000);

  function renderizar(soTopo = false) {
    const nomes = Object.fromEntries(SECOES);
    $('.tit').textContent = nomes[secao] || '';
    $('.sub').textContent = modosRodando().length ? 'Rodando: ' + modosRodando().map(m => (AUTOMACOES[m] || {}).titulo || m).join(' · ') : 'Nenhuma automação rodando';
    el.querySelectorAll('.rb[data-s]').forEach(b => { b.classList.toggle('sel', b.dataset.s === secao && !el.classList.contains('fechado')); b.classList.toggle('run', !!(AUTOMACOES[b.dataset.s] && rodandoModo(AUTOMACOES[b.dataset.s].modo))); });
    if (el.classList.contains('fechado') || soTopo) return;
    corpo.innerHTML = AUTOMACOES[secao] ? renderAutomacao(secao) + (secao === 'pvp' ? barraConta() + blocoLuta() + blocoFama() + blocoHistorico() : secao === 'chefao' ? blocoChefe() : secao === 'planos' ? blocoPlanos() : secao === 'natal' ? blocoNatal() : secao === 'diarias' ? blocoDiarias() : secao === 'multi' ? blocoMulti() : secao === 'arredores' ? blocoArredores() : secao === 'fazenda' ? blocoFazenda() : secao === 'lojaguilda' ? blocoLojaGuilda() : secao === 'ceu' ? blocoCeu() : secao === 'ciclo' ? blocoCiclo() : secao === 'ilha' ? blocoIlha() : secao === 'mimos' ? blocoMimos() : secao === 'campo' ? blocoCampo() + blocoLuta() : '') : secao === 'contas' ? renderContas() : secao === 'agenda' ? blocoAgenda() : secao === 'ganhos' ? blocoGanhos() : secao === 'apoio' ? blocoApoio() : secao === 'minas' ? renderMinas() : secao === 'visual' ? renderVisual() : renderConfig();
    if (secao === 'visual') preencherMinis();
    // dimensões reais das imagens (para o editor de visual)
    corpo.querySelectorAll('.img img').forEach(im => im.onload = () => { const s = im.parentElement.querySelector('small'); if (s && !s.dataset.ok) { s.dataset.ok = 1; s.textContent = im.naturalWidth + '×' + im.naturalHeight + ' · ' + s.textContent; } });
  }
  function desenhar() { renderizar(secao === 'config' || secao === 'visual'); }
  function desenharMinas() { if (secao === 'minas' && !el.classList.contains('fechado')) renderizar(); }
  setInterval(desenharMinas, 1000);
  setInterval(() => { if (secao === 'minas') atualizarMinas(); }, 120000);

  // botões de ação dentro das abas (a faixa lateral tem o tratamento dela)
  // 7 cliques seguidos em "Velocidade (FPS)" abrem o campo do código (ou travam de novo em 60, se já estiver liberado)
  corpo.addEventListener('click', async e => {
    if (e.target.closest('[data-fpsok]')) {
      const c = (corpo.querySelector('[data-fpscod]') || {}).value || '';
      if (!await liberarFps(c)) { toast('Código inválido.'); return; }
      localStorage.setItem('lr_fps_codigo', c.trim().toUpperCase()); fpsLivre = true; fpsPedir = false; toast('FPS acima de 60 liberado neste aparelho.'); aplicarVelocidade(); renderizar(); return;
    }
    if (!e.target.closest('[data-fpstit]')) return;
    const t = Date.now(); fpsCliques = fpsCliques.filter(x => t - x < 4000); fpsCliques.push(t); if (fpsCliques.length < 7) return;
    fpsCliques = [];
    if (fpsLivre) { localStorage.removeItem('lr_fps_codigo'); fpsLivre = false; toast('FPS travado em 60.'); aplicarVelocidade(); } else fpsPedir = !fpsPedir;
    renderizar();
  });
  corpo.addEventListener('click', e => {
    const b = e.target.closest('[data-acao]'); if (!b) return;
    const ac = b.dataset.acao;
    if (ac === 'copiarPix') {
      const ok = () => toast('Código Pix copiado. Obrigado pelo apoio!');
      const manual = () => { const t = corpo.querySelector('textarea'); if (!t) return; t.focus(); t.select(); if (document.execCommand('copy')) ok(); else toast('Não deu para copiar sozinho: o código está selecionado, use Ctrl+C.'); };
      if (navigator.clipboard) navigator.clipboard.writeText(PIX.copiaECola).then(ok, manual); else manual();
    } else if (ac === 'verNovidades') mostrarNovidades(true);
    else if (ac === 'recarregarAtu') aplicarAtualizacao();
    else if (ac === 'baixarLauncher') { if (APP && APP.baixarLauncher) APP.baixarLauncher(); }
    else if (ac === 'modoBolsa') { if (APP && APP.modoBolsa) { fecharPainelSeCelular(); APP.modoBolsa(true); } }
  });
  corpo.addEventListener('click', e => {
    if (!e.target.closest('[data-ciclotudo]')) return;
    const alvo = editConta != null ? (cfg.porConta[editConta] = cfg.porConta[editConta] || {}) : cfg;
    for (const [t, , , sabe] of TIPOS_CICLO) if (sabe) alvo['ciclo_' + t] = 'fazer';
    alvo.cicloPocao = true; alvo.cicloDispensar = true; salvarCfg(); renderizar(); toast('Marcadas como Fazer. Para não parar na carta do Homem Misterioso (bug do jogo), deixe ela em Pular.');
  });
  corpo.addEventListener('click', async e => {
    const b = e.target.closest('[data-iniciar],[data-parar],[data-minas],[data-coletar],[data-limparhist],[data-limparcampo],[data-listar],[data-recarregar],[data-remover],[data-trocar],[data-pasta],[data-fcastelo],[data-fbatalha],[data-resetconta]'); if (!b) return;
    const recarregar = () => { for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.location.reload(); } catch (_) {} } };
    if (b.dataset.fcastelo) {
      const v = b.dataset.fcastelo;
      const nomes = Object.fromEntries(TEMAS_CASTELO);
      if (v === 'proprio' && (!(APP.temas() || {})['castelo:proprio'] || VIS.castelo === 'proprio')) {
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
          const bmp = await createImageBitmap(f); if (bmp.width !== 1596 || bmp.height !== 1009) toast(`Atenção: sua imagem tem ${bmp.width}×${bmp.height}; o ideal é 1596×1009 (ela foi esticada).`);
          await APP.salvarTema('castelo:proprio', f.name, new Uint8Array(await f.arrayBuffer()));
          for (const k of [...cacheCastelo.keys()]) if (k.startsWith('proprio')) cacheCastelo.delete(k); miniCache.delete('proprio'); versaoProprio++;
          await definirVisual('castelo', 'proprio'); toast('Castelo com a sua imagem.'); renderizar(); };
        inp.click(); return;
      }
      await definirVisual('castelo', v); toast('Castelo: ' + nomes[v] + '.'); renderizar(); return;
    }
    if (b.dataset.fbatalha !== undefined) { const n = +b.dataset.fbatalha;
      if (n < 0 && (!(APP.temas() || {})['batalha:proprio'] || VIS.batalha === -1)) {   // sem imagem ainda, ou clicou de novo: escolhe o arquivo
        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/png,image/jpeg,image/webp';
        inp.onchange = async () => { const f = inp.files[0]; if (!f) return;
          try { const im = await createImageBitmap(f); im.close(); } catch (_) { toast('Não consegui abrir essa imagem. Use PNG, JPG ou WEBP.'); return; }
          await APP.salvarTema('batalha:proprio', f.name, new Uint8Array(await f.arrayBuffer()));
          cacheBatalha.delete(-1); batVersao = Date.now(); await definirVisual('batalha', -1); toast('Batalhas com a sua imagem, a partir da próxima luta.'); renderizar(); };
        inp.click(); return;
      }
      await definirVisual('batalha', n); toast(n < 0 ? 'Batalhas com a sua imagem.' : n ? 'Cenário ' + n + ' nas batalhas.' : 'Batalhas com o fundo original.'); renderizar(); return; }
    if ('pasta' in b.dataset) { APP && APP.abrirPastaTemas(); return; }
    if (b.dataset.iniciar) { await iniciar(b.dataset.iniciar); toast('Iniciado: ' + (AUTOMACOES[b.dataset.iniciar] || AUTOMACOES[secao]).titulo); }
    else if ('parar' in b.dataset) { const m = b.dataset.parar || null; parar(m); toast(m ? 'Parado: ' + ((AUTOMACOES[m] || {}).titulo || m) : 'Parado.'); }
    else if ('minas' in b.dataset) atualizarMinas();
    else if ('limparcampo' in b.dataset) { if (b.dataset.conf) { histCampo = []; salvarCampo(); toast('Histórico do Campo apagado.'); renderizar(); } else { b.dataset.conf = 1; b.textContent = 'Clique de novo para confirmar'; } }
    else if ('limparhist' in b.dataset) { if (b.dataset.conf) { historico = []; salvarHist(); toast('Histórico apagado.'); renderizar(); } else { b.dataset.conf = 1; b.textContent = 'Clique de novo para confirmar'; } }
    else if ('coletar' in b.dataset) { b.textContent = 'Coletando…'; coletarMinas(false); }
    else if ('listar' in b.dataset) listarImagens();
    else if ('recarregar' in b.dataset) { for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow.location.reload(); } catch (_) {} } }
    else if (b.dataset.remover) { await APP.removerTema(b.dataset.remover); renderizar(); toast('Troca removida. Recarregue as abas.'); }
    else if (b.dataset.trocar) trocarImagem(b.dataset.trocar);
    else if (b.dataset.resetconta) { delete cfg.porConta[+b.dataset.resetconta]; salvarCfg(); toast('Conta voltou ao padrão.'); renderizar(); }
  });
  corpo.addEventListener('change', e => {
    if (e.target.dataset && e.target.dataset.conta) {
      const modo = e.target.dataset.modo, id = +e.target.dataset.conta;
      cfg.excluidas = cfg.excluidas || {}; const ex = new Set(cfg.excluidas[modo] || []);
      if (e.target.checked) ex.delete(id); else ex.add(id);
      cfg.excluidas[modo] = [...ex]; salvarCfg(); renderizar(); return;
    }
    if (e.target.dataset && 'atu' in e.target.dataset) { APP && APP.autoAtualizar && APP.autoAtualizar(e.target.checked); toast(e.target.checked ? 'Atualização automática ligada.' : 'Atualização automática desligada.'); return; }
    if (e.target.dataset && 'editconta' in e.target.dataset) { editConta = e.target.value === '' ? null : +e.target.value; renderizar(); return; }
    if (e.target.dataset && e.target.dataset.cicloequip) { (cfg.cicloEquip = cfg.cicloEquip || {})[e.target.dataset.cicloequip] = e.target.value; salvarCfg(); toast('Equipamento salvo para esta conta.'); return; }
    const k = e.target.dataset.c; if (!k) return;
    const v = e.target.value; const val = e.target.type === 'checkbox' ? e.target.checked : e.target.tagName === 'INPUT' ? v : (v !== '' && !isNaN(+v) ? +v : v);
    if (editConta != null && POR_CONTA.has(k)) {
      const p = cfg.porConta[editConta] = cfg.porConta[editConta] || {}; p[k] = val;
      salvarCfg(); toast('Salvo só para esta conta.'); renderizar(); return;
    }
    cfg[k] = val;
    if (/^lojaG|^ciclo|^ag_campo/.test(k)) renderizar();
    salvarCfg(); aplicarVelocidade(); toast(POR_CONTA.has(k) ? 'Padrão salvo (contas com ajuste próprio não mudam).' : 'Configuração salva.');
  });

  // lista de campanhas para a configuração
  (async () => {
    for (let i = 0; i < 40 && !window.__lrCampanhas; i++) {
      const cs = await contas(); const j = cs[0] && cs[0].jogo;
      if (j) window.__lrCampanhas = [...j.salas.campanhas.porId.values()].filter(t => +t.Types === 0 && +t.SonTypes === 0 && +t.Capacity === 1 && +t.CampaignId < 2000);
      else await dorme(3000);
    }
  })();

  window.__painelLR = { iniciar, parar, castelo, contas, estado, abrir, mostrar: () => abrir(secao) };
  renderizar();

  // ---------- abas dos dois servidores na mesma barra ----------
  // Cada servidor continua na sua página (o launcher guarda uma por cima da outra). Aqui a barra mostra as contas de todos, com S1/S2 ao lado do nome.
  // APP.abas(json) conta ao launcher as abas desta página; ele devolve as dos outros servidores em __lrAbas e repassa os cliques em __lrAbaAcao.
  if (APP && APP.abas) (async () => {
    let barra; while (!(barra = document.getElementById('lr-barra')) || !barra.querySelector('[data-b="inicio"]')) await dorme(200);   // o site monta a barra um pouco depois
    const est = document.createElement('style'); est.textContent = `
      #lr-abas{position:fixed;top:0;height:43px;z-index:60;display:flex;align-items:center;gap:4px;padding:0 2px;background:#0a0b0b;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;font:13px 'Segoe UI',system-ui,Roboto,Arial,sans-serif;user-select:none}
      #lr-abas::-webkit-scrollbar{display:none}
      #lr-abas .ab{position:relative;display:flex;align-items:center;gap:7px;height:30px;padding:0 9px;border-radius:7px;color:#a3a3a3;cursor:pointer;flex:0 1 auto;min-width:88px;max-width:230px;box-sizing:border-box;border:1px solid transparent}
      #lr-abas .ab:hover{background:rgba(255,255,255,.06)}
      #lr-abas .ab.on{background:#1a1b1d;border-color:#333;color:#fff;font-weight:600;min-width:112px}
      #lr-abas .ab.on::after{content:"";position:absolute;left:12px;right:12px;bottom:-1px;height:2px;background:#e11d2a}
      #lr-abas .pt{width:7px;height:7px;border-radius:50%;flex:none}
      #lr-abas .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
      #lr-abas .sv{flex:none;font-size:10px;font-weight:700;line-height:15px;padding:0 5px;border-radius:4px;background:rgba(246,199,94,.16);color:#f6c75e}
      #lr-abas .sv.s2{background:rgba(94,176,246,.18);color:#7cc8ff}
      #lr-abas .fx,#lr-abas .ms{flex:none;display:grid;place-items:center;border-radius:5px;color:#9a9a9a;cursor:pointer}
      #lr-abas .fx{width:18px;height:18px;margin-right:-3px}#lr-abas .ms{width:30px;height:30px}
      #lr-abas .fx:hover,#lr-abas .ms:hover{background:rgba(255,255,255,.12);color:#fff}`;
    document.head.appendChild(est);
    const cx = document.createElement('div'); cx.id = 'lr-abas'; document.body.appendChild(cx);
    const numero = h => +((/^s(\d+)\./.exec(h) || [])[1] || 1), MEU = numero(location.hostname);
    let outras = [], ultima = '', desenho = '', naFrente = true;
    // o nome vem do desenho do site, que escreve letra por letra (e perde os espaços); a conta salva tem o nome certo
    const semEspaco = t => String(t || '').replace(/\s+/g, '');
    function nomes() { try { return (JSON.parse(localStorage.getItem('lr_launcher') || '{}').accounts || []).flatMap(c => [c.charName, c.user]).filter(Boolean); } catch (_) { return []; } }
    function minhas() {
      const lista = nomes();
      return [...barra.querySelectorAll('[data-t]')].map(e => {
        const p = e.querySelector('.ponto'), txt = [...e.children].filter(c => !/^(ponto|sub|x|mudo)\b/.test(c.className)).map(c => c.textContent).join('').trim();
        const inteiro = lista.find(n => semEspaco(n) === semEspaco(txt)) || (/…$/.test(txt) && lista.filter(n => semEspaco(n).startsWith(semEspaco(txt).slice(0, -1))).length === 1 && lista.find(n => semEspaco(n).startsWith(semEspaco(txt).slice(0, -1)))) || txt;
        return { i: +e.dataset.t, nome: inteiro === 'Novaconta' ? 'Nova conta' : inteiro, on: e.classList.contains('on'), cor: p ? p.style.background : '#777' };
      });
    }
    function age(acao, i) {
      const pega = sel => barra.querySelector(sel);
      if (acao === 'mais') { const b = pega('[data-b="mais"]'); if (b) b.click(); else toast('Este servidor já está com o máximo de contas abertas.'); return; }
      const t = pega(`[data-t="${i | 0}"]`); if (!t) return;
      if (acao === 'fechar') { t.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })); return; }
      if (acao === 'menu') { t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); return; }
      t.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      const n = pega(`[data-t="${i | 0}"]`); if (n) n.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
    }
    function desenhar() {
      const eu = minhas(), j = JSON.stringify(eu); if (j !== ultima) { ultima = j; APP.abas(j); }
      // espaço livre: depois da casinha até o primeiro botão da direita (no celular passa por cima do ping quando falta lugar)
      const caixa = q => { const e = barra.querySelector(q); return e ? e.getBoundingClientRect() : null; };
      const casa = caixa('[data-b="inicio"]'); if (!casa) { cx.style.display = 'none'; return; }
      const todas = [...eu.map(a => ({ ...a, sv: MEU })), ...outras.map(a => ({ ...a, on: false }))].sort((a, b) => a.sv - b.sv || a.i - b.i);
      let fim = innerWidth - 8; const falta = todas.length * 118 + 44;
      const aperta = casa.right + falta > ((caixa('[data-b="contagem"]') || caixa('[data-b="status"]') || {}).left || fim);
      for (const e of barra.querySelectorAll('[data-b]')) { const k = e.dataset.b; if (['lado', 'inicio', 'mais'].includes(k) || aperta && (k === 'status' || k === 'contagem')) continue; fim = Math.min(fim, e.getBoundingClientRect().left); }
      cx.style.display = 'flex'; cx.style.left = casa.right + 4 + 'px'; cx.style.width = Math.max(60, fim - casa.right - 12) + 'px';
      if (!aperta) cx.style.width = Math.min(parseFloat(cx.style.width), todas.length * 234 + 40) + 'px';
      const d = JSON.stringify(todas); if (d === desenho) return; desenho = d;
      cx.textContent = '';
      const cria = (cls, txt) => { const e = document.createElement('div'); e.className = cls; if (txt) e.textContent = txt; return e; };
      for (const a of todas) {
        const e = cria('ab' + (a.on ? ' on' : '')), pt = cria('pt'); pt.style.background = a.cor; e.title = `${a.nome} · Servidor ${a.sv}`;
        const sv = cria('sv' + (a.sv === 2 ? ' s2' : ''), 'S' + a.sv), fx = cria('fx', '×'); fx.dataset.fx = 1; fx.title = 'Fechar o jogo';
        e.append(pt, cria('nm', a.nome), sv); if (a.on) e.append(fx);
        const vai = ac => a.sv === MEU ? age(ac, a.i) : APP.irPara(a.origem, ac, a.i);
        e.onclick = v => vai(v.target.dataset.fx ? 'fechar' : 'abrir');
        e.onauxclick = v => { if (v.button === 1) vai('fechar'); };
        e.oncontextmenu = v => { v.preventDefault(); if (a.sv === MEU) vai('menu'); };
        cx.append(e);
      }
      const m = cria('ms', '+'); m.style.fontSize = '20px'; m.title = 'Entrar com outra conta (S1 ou S2)'; m.onclick = () => age('mais'); cx.append(m);
      const on = cx.querySelector('.on'); if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }
    window.__lrAbas = l => { outras = (Array.isArray(l) ? l : []).flatMap(o => (o.abas || []).map(a => ({ i: a.i | 0, nome: String(a.nome || ''), cor: /^[#\w(),.\s%-]{1,40}$/.test(a.cor) ? a.cor : '#777', origem: String(o.origem), sv: numero(new URL(o.origem).hostname) }))); desenhar(); };
    window.__lrContas = () => minhas().filter(a => a.nome !== 'Nova conta').length || document.querySelectorAll('iframe').length;   // contas abertas aqui, mesmo desconectadas
    window.__lrAbaAcao = (ac, i) => { if (['abrir', 'fechar', 'menu', 'mais'].includes(ac)) age(ac, i); };
    // página por baixo da outra: o jogo segue rodando, com menos quadros. Na volta, a conta da frente retoma o normal
    window.__lrFrente = sim => {
      naFrente = !!sim;
      for (const f of document.querySelectorAll('iframe')) { const dona = f.closest('.lr-aba'); if (f.contentWindow && (!sim || dona && !dona.hidden)) frente(f.contentWindow, sim); }
      // saiu daqui pela tela de login de uma conta nova: essa aba vazia não precisa ficar
      if (!sim) { const v = [...document.querySelectorAll('.lr-aba')].find(a => !a.hidden); const on = barra.querySelector('[data-t].on'); if (v && on && !v.querySelector('iframe') && /^Nova\s*conta$/.test(minhas().find(a => a.on)?.nome || '')) age('fechar', +on.dataset.t); }
    };
    new MutationObserver(desenhar).observe(barra, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    addEventListener('resize', () => { desenho = ''; setTimeout(desenhar, 50); });
    desenhar();
  })();
})();
