<p align="center">
  <img src="build/icon.png" width="160" alt="Legend Remake Plus">
</p>

<h1 align="center">Legend Remake Plus</h1>

<p align="center">
  Launcher gratuito e de código aberto para o <b>Legend Remake</b>, com automações, tela dividida para várias contas e visual personalizado.<br>
  Feito por jogadores, para jogadores.
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇️ Baixar a versão mais recente (Windows)</b></a>
</p>

---

## O que ele faz

| | |
|---|---|
| **Diárias** | Bar da Fantasia, Arredores, Campanha, missões de recompensa e de ciclo, Labirinto, Abismo, guilda (bênção, eremitério e contribuição opcional), campanha da guilda, Caminho da Glória, 1 julgamento nos planos, fazenda e Chefão Global. Faz só o que estiver disponível e mostra um resumo por conta. |
| **Arena e Coliseu** | Cria a sala, entra na fila, luta e repete. Abertura configurável (ex.: runa **Z** e depois habilidade **4**) antes de ligar o Auto. |
| **Histórico de PvP** | Adversários (nome, nível, classe), resultado e taxa de vitória do dia e dos últimos 7 dias por conta. |
| **Bot de Planos** | Planos médios: garante Mina Elite no 1º piso, pega a chave dourada, sobe até o 5º piso e ocupa a mina do olho. |
| **Minas** | Contador de todas as minas sem abrir o jogo e botão **Coletar tudo** (ou coleta automática). |
| **Chefão Global, Arredores, Campanha** | Automações separadas, cada uma no seu botão. |
| **Tela dividida (F3)** | Todas as contas ao mesmo tempo, todas rodando e clicáveis. |
| **Painel das contas** | Ouro, diamantes, vinculados, cristais, poder, energia, essência e PvP de cada conta. |
| **Reconexão automática** | Se a conexão cair, recarrega a aba e retoma a automação. |
| **Visual** | Temas do castelo (Cerejeira, Inverno, Outono, Noite, Místico ou imagem sua) com efeitos animados, 17 cenários de batalha e troca de qualquer imagem do jogo. |
| **Velocidade** | FPS até 240 e Auto ligado em todas as lutas. |

Em cada automação você escolhe **em quais contas** ela roda.

## Como usar

1. Baixe o `.zip` em [Releases](../../releases/latest) e extraia.
2. Abra `LegendRemakePlus-x.x.x-portable.exe` (não precisa instalar).
   O Windows pode mostrar "O Windows protegeu o computador" porque o app não é assinado: clique em **Mais informações → Executar assim mesmo**.
3. Entre nas suas contas normalmente pelo site oficial que abre no app.
4. O painel fica no trilho de ícones à direita. **F2** abre e fecha, **F3** divide a tela.

## O que as automações gastam

- **Campanha:** a aceleração é grátis com o contrato dos elfos; sem ele, usa diamantes vinculados.
- **Missões de ciclo:** "concluir agora" custa 10 diamantes vinculados cada (5 por dia).
- **Guilda:** só contribui com ouro se você definir um valor em *Configurações → Guilda* (padrão: 0).
- **Bot de Planos:** usa a essência do dia e as bolsas de plano médio da mochila.

## Segurança e privacidade

- O app abre **apenas o site oficial** do jogo e não envia seus dados para nenhum outro lugar.
- **Nunca digita senhas.** Se o jogo pedir a senha secundária, o bot para e avisa.
- Histórico, configurações e temas ficam só no seu computador.
- O código está todo aqui para quem quiser conferir.

## ⚠️ Aviso

Ferramenta não oficial, sem ligação com a equipe do Legend Remake. Automação pode ir contra as regras do jogo: **use por sua conta e risco**.

## Para desenvolvedores

```bash
npm install
npm start       # abre o app
npm run dist    # gera o .exe portátil em dist/
```

Estrutura:
- `src/main.js` — janela Electron, troca de imagens e ponte com o painel
- `src/preload.js` — injeta o painel no site
- `src/painel.js` — painel e todas as automações
- `build/` — ícone e script que grava o ícone no executável

## Licença

[MIT](LICENSE) — livre para usar, copiar e modificar.
