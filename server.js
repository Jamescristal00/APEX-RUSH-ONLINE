// Servidor do APEX RUSH (Colyseus 0.18): salas "corrida" e "placar"
const fs = require('fs');
const { defineServer, defineRoom, Room } = require('colyseus');

const limpa = n => String(n || '').replace(/[<>&]/g, '').trim().slice(0, 14) || 'Piloto';
const VALIDOS = { modo: [0, 1, 2], voltas: [1, 3, 5, 10], noite: [true, false], pista: [0, 1, 2, 3] };
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class Corrida extends Room {
  onCreate() {
    this.roomId = Array.from({ length: 6 }, () => LETRAS[Math.random() * LETRAS.length | 0]).join('');
    this.maxClients = 6;
    this.setPrivate(true);
    this.config = { modo: 0, voltas: 3, noite: false, pista: 0 };
    this.jogadores = new Map();
    this.dono = null;

    this.onMessage('pronto', () => this.avisa());
    this.onMessage('config', (c, m) => {
      if (c.sessionId !== this.dono || !m) return;
      for (const k in VALIDOS) if (VALIDOS[k].includes(m[k])) this.config[k] = m[k];
      if ('modo' in m) this.config.pista = 0;
      this.avisa();
    });
    this.onMessage('carro', (c, i) => {
      const j = this.jogadores.get(c.sessionId);
      if (j && Number.isInteger(i) && i >= 0 && i < 10) { j.carro = i; this.avisa(); }
    });
    this.onMessage('comecar', c => {
      if (c.sessionId !== this.dono) return;
      this.broadcast('largada', {
        config: this.config,
        jogadores: [...this.jogadores.values()],
        semente: 1 + (Math.random() * 2147483640 | 0),
      });
    });
    this.onMessage('pos', (c, p) => {
      if (Array.isArray(p) && p.length <= 8 && p.every(Number.isFinite))
        this.broadcast('pos', [c.sessionId, ...p], { except: c });
    });
  }

  avisa() {
    this.broadcast('sala', {
      versao: 2, codigo: this.roomId, dono: this.dono,
      config: this.config, jogadores: [...this.jogadores.values()],
    });
  }

  onJoin(c, o) {
    this.jogadores.set(c.sessionId, { id: c.sessionId, nome: limpa(o?.nome), carro: 0, conectado: true });
    this.dono ??= c.sessionId;
    this.avisa();
  }

  onDrop(c) {
    const j = this.jogadores.get(c.sessionId);
    if (j) j.conectado = false;
    this.avisa();
    this.allowReconnection(c, 30);
  }

  onReconnect(c) {
    const j = this.jogadores.get(c.sessionId);
    if (j) j.conectado = true;
    this.avisa();
  }

  onLeave(c) {
    this.jogadores.delete(c.sessionId);
    if (this.dono === c.sessionId) this.dono = this.jogadores.keys().next().value ?? null;
    this.avisa();
  }
}

// Placar: chave "tipo:pista" -> { idDoJogador: [nome, valor] }
let placar = {};
try { placar = JSON.parse(fs.readFileSync('placar.json', 'utf8')); } catch {}
const chaveOk = (t, p) => ['drift', 'f1', 'kart'].includes(t) && Number.isInteger(p) && p >= 0 && p < 20;

class Placar extends Room {
  onCreate() {
    this.onMessage('pontos', (c, m) => {
      const id = String(m?.id || '').slice(0, 40);
      if (!/^[a-z0-9]{6,}$/.test(id) || !Array.isArray(m.itens)) return c.send('erro', 'Dados inválidos.');
      for (const [t, p, v] of m.itens.slice(0, 40)) {
        if (!chaveOk(t, p) || !Number.isFinite(v) || v <= 0) continue;
        const tabela = (placar[t + ':' + p] ??= {}), antigo = tabela[id]?.[1];
        const melhor = antigo === undefined || (t === 'drift' ? v > antigo : v < antigo);
        tabela[id] = [limpa(m.nome), melhor ? v : antigo];
      }
      fs.writeFile('placar.json', JSON.stringify(placar), () => {});
      c.send('ok', true);
    });
    this.onMessage('top', (c, m) => {
      if (!chaveOk(m?.tipo, m?.pista)) return c.send('erro', 'Pedido inválido.');
      const lista = Object.entries(placar[m.tipo + ':' + m.pista] || {})
        .map(([id, [nome, v]]) => [nome, v, id])
        .sort((a, b) => m.tipo === 'drift' ? b[1] - a[1] : a[1] - b[1]);
      c.send('top', lista.slice(0, 20));
    });
  }
}

const servidor = defineServer({
  rooms: { corrida: defineRoom(Corrida), placar: defineRoom(Placar) },
});
const porta = Number(process.env.PORT) || 2567;
servidor.listen(porta).then(() => console.log('APEX RUSH no ar na porta ' + porta));
