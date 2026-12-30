import { defineServer, defineRoom, Room } from "colyseus";

class Corrida extends Room {
  onCreate() {
    const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    this.roomId = Array.from({ length: 6 }, () => A[Math.random() * A.length | 0]).join("");
    this.setPrivate(true);
    this.maxClients = 6;
    this.config = { modo: 0, voltas: 3, noite: false, pista: 0 };
    this.jogadores = new Map();
    this.dono = null;

    this.onMessage("pronto", () => this.enviar());
    this.onMessage("config", (c, m) => {
      if (c.sessionId !== this.dono || !m) return;
      const ok = { modo: [0, 1, 2], voltas: [1, 3, 5, 10], noite: [true, false], pista: [0, 1, 2] };
      for (const k in ok) if (ok[k].includes(m[k])) this.config[k] = m[k];
      if ("modo" in m) { this.config.pista = 0; this.jogadores.forEach(j => j.carro = 0); }
      this.enviar();
    });
    this.onMessage("carro", (c, n) => {
      const j = this.jogadores.get(c.sessionId);
      if (j && Number.isInteger(n) && n >= 0 && n < (this.config.modo ? 3 : 6)) { j.carro = n; this.enviar(); }
    });
    this.onMessage("comecar", c => {
      if (c.sessionId !== this.dono) return;
      this.broadcast("largada", { ...this.estado(), semente: Math.random() * 1e9 | 0 });
    });
    this.onMessage("pos", (c, p) => {
      if (Array.isArray(p) && p.length === 6 && p.every(Number.isFinite))
        this.broadcast("pos", [c.sessionId, ...p], { except: c });
    });
  }
  estado() {
    return { versao: 2, codigo: this.roomId, dono: this.dono, config: this.config, jogadores: [...this.jogadores.values()] };
  }
  enviar() { this.broadcast("sala", this.estado()); }
  onJoin(c, op) {
    this.dono ??= c.sessionId;
    this.jogadores.set(c.sessionId, { id: c.sessionId, nome: String(op?.nome || "Piloto").slice(0, 14), carro: 0, conectado: true });
    this.enviar();
  }
  onDrop(c) {
    const j = this.jogadores.get(c.sessionId);
    if (j) j.conectado = false;
    this.allowReconnection(c, 60);
    this.enviar();
  }
  onReconnect(c) {
    const j = this.jogadores.get(c.sessionId);
    if (j) j.conectado = true;
    this.enviar();
  }
  onLeave(c) {
    this.jogadores.delete(c.sessionId);
    if (this.dono === c.sessionId) this.dono = this.jogadores.keys().next().value ?? null;
    this.enviar();
  }
}

const server = defineServer({ rooms: { corrida: defineRoom(Corrida) } });
server.listen(Number(process.env.PORT) || 2567);
