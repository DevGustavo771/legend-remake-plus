// Ponte entre o painel (página do jogo) e o app. Só roda na janela principal (a moldura com as abas de contas).
const { contextBridge, ipcRenderer, webFrame } = require('electron');
const { version } = require('../package.json');

contextBridge.exposeInMainWorld('lrApp', {
  versao: 'v' + version,
  atualizacao: () => ipcRenderer.sendSync('lr:atualizacao'),
  autoAtualizar: on => ipcRenderer.invoke('lr:autoAtualizar', on),
  baixarLauncher: () => ipcRenderer.invoke('lr:baixarLauncher'),
  recarregar: () => ipcRenderer.invoke('lr:recarregar'),
  reiniciar: () => ipcRenderer.invoke('lr:reiniciar'),
  temas: () => ipcRenderer.sendSync('lr:temas'),
  salvarTema: (chave, nome, bytes) => ipcRenderer.invoke('lr:salvarTema', chave, nome, bytes),
  removerTema: chave => ipcRenderer.invoke('lr:removerTema', chave),
  abrirPastaTemas: () => ipcRenderer.invoke('lr:abrirPastaTemas'),
  visualCfg: () => ipcRenderer.sendSync('lr:visualCfg'),
  definirVisual: (chave, valor) => ipcRenderer.invoke('lr:definirVisual', chave, valor),
  registrarStatus: (agora, linhas) => ipcRenderer.send('lr:status', agora, linhas),
  abrirPastaStatus: () => ipcRenderer.invoke('lr:abrirPastaStatus'),
  abas: json => ipcRenderer.send('lr:abas', json),
  irPara: (origem, acao, i) => ipcRenderer.send('lr:irPara', origem, acao, i),
});

// Injeta o painel no mundo da página quando a moldura do launcher oficial estiver pronta
// (a página com iframes de contas: <html class="moldura">). Nas telas de "aba" ou celular não injeta.
const codigo = ipcRenderer.sendSync('lr:painel');
function injetar() {
  const modo = document.documentElement.className || '';
  if (!/moldura/.test(modo)) return;
  webFrame.executeJavaScript(codigo).catch(e => console.error('[Legend Remake Plus] painel', e));
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(injetar, 300));
else setTimeout(injetar, 300);
