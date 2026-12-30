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
      if (j && Number.isInteger(n) && n >= 0 && n < (this.config.modo ? 3 : 7)) { j.carro = n; this.enviar(); }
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

const URL_DB = process.env.UPSTASH_REDIS_REST_URL, TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
async function db(...cmd) {
  const r = await fetch(URL_DB, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw Error(j.error);
  return j.result;
}
const chave = (tipo, pista) =>
  ["drift", "f1", "kart"].includes(tipo) && Number.isInteger(pista) && pista >= 0 && pista < 10 ? `apex:${tipo}:${pista}` : null;

class Placar extends Room {
  onCreate() {
    this.onMessage("pontos", async (c, m) => {
      try {
        if (!URL_DB || !TOKEN) throw Error("Upstash não configurado no Render.");
        const id = String(m.id).slice(0, 40);
        await db("HSET", "apex:nomes", id, String(m.nome).replace(/[<>&]/g, "").slice(0, 14) || "Piloto");
        for (const [tipo, pista, v] of m.itens.slice(0, 30)) {
          const k = chave(tipo, pista), drift = tipo === "drift";
          if (k && Number.isFinite(v) && (drift ? v > 0 && v < 1e8 : v > 5 && v < 1000))
            await db("ZADD", k, drift ? "GT" : "LT", v, id);
        }
        c.send("ok");
      } catch (e) { console.error(e.message); c.send("erro", e.message); }
    });
    this.onMessage("top", async (c, m) => {
      try {
        if (!URL_DB || !TOKEN) throw Error("Upstash não configurado no Render.");
        const k = chave(m?.tipo, m?.pista);
        if (!k) return;
        const r = await db("ZRANGE", k, 0, 9, ...(m.tipo === "drift" ? ["REV"] : []), "WITHSCORES");
        const ids = r.filter((_, i) => i % 2 === 0);
        const nomes = ids.length ? await db("HMGET", "apex:nomes", ...ids) : [];
        c.send("top", ids.map((id, i) => [nomes[i] || "Piloto", Number(r[i * 2 + 1]), id]));
      } catch (e) { console.error(e.message); c.send("erro", e.message); }
    });
  }
}

const server = defineServer({ rooms: { corrida: defineRoom(Corrida), placar: defineRoom(Placar) } });
server.listen(Number(process.env.PORT) || 2567);
