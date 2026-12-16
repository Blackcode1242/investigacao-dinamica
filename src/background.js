import OBR from "@owlbear-rodeo/sdk";
import {
  NS, KEY, KEY_PEDIDOS, KEY_ACAO_PEDIDOS, KEY_CADERNO, KEY_CADERNO_REMOVIDAS,
  POPOVER_ID, CHANNEL, CHANNEL_RESULT, CHANNEL_ACTION, BASE,
  abrirPopover, pedidosValidos, obterPistas,
} from "./shared.js";

let rodando = false;
let refazer = false;

async function manter() {
  if (rodando) { refazer = true; return; }
  rodando = true;
  try {
    do {
      refazer = false;
      if (!(await OBR.scene.isReady())) break;

      const pontos = await OBR.scene.items.getItems((i) => KEY in i.metadata);
      const pendentes = pontos.reduce((s, i) => s + pedidosValidos(i).length, 0);
      try { await OBR.action.setBadgeText(pendentes ? String(pendentes) : undefined); } catch {}

      const meta = await OBR.room.getMetadata();
      const removidas = new Set(meta[KEY_CADERNO_REMOVIDAS] ?? []);
      const antigas = new Map((meta[KEY_CADERNO] ?? []).map((p) => [p.id, p]));
      const caderno = [];

      for (const item of pontos) {
        const dados = item.metadata[KEY];
        for (const pericia of dados.pericias ?? []) {
          for (const pista of obterPistas(pericia)) {
            const legado = !Array.isArray(pericia.pistas) || pista.id === pericia.id;
            const id = legado
              ? `${item.id}:${pericia.id}`
              : `${item.id}:${pericia.id}:${pista.id}`;
            if (!pista.descoberta || removidas.has(id)) continue;

            const descricao = pista.descricao ?? pista.pista ?? "";
            caderno.push({
              id,
              ponto: dados.titulo || "Ponto sem título",
              pericia: pericia.nome || "Perícia sem nome",
              titulo: pista.titulo || `${pericia.nome || "Pista"} — ${dados.titulo || "Ponto"}`,
              descricao,
              pista: descricao,
              categoria: pista.categoria || "Objeto",
              ts: pista.ts || antigas.get(id)?.ts || Date.now(),
            });
          }
        }
      }

      caderno.sort((a, b) => a.ts - b.ts);
      const atual = meta[KEY_CADERNO] ?? [];
      if (JSON.stringify(caderno) !== JSON.stringify(atual)) {
        await OBR.room.setMetadata({ [KEY_CADERNO]: caderno });
      }
    } while (refazer);
  } finally {
    rodando = false;
  }
}

OBR.onReady(async () => {
  let role = await OBR.player.getRole();

  OBR.contextMenu.create({
    id: `${NS}/abrir`,
    icons: [{
      icon: `${BASE}open.svg`,
      label: "Abrir ponto de interesse",
      filter: {
        every: [{ key: ["metadata", KEY], value: undefined, operator: "!=" }],
        max: 1,
        roles: ["GM"],
      },
    }],
    async onClick(context) {
      const selecionado = context.items?.[0];
      if (selecionado) await abrirPopover(selecionado.id);
    },
  });

  // Jogadores precisam clicar duas vezes no mesmo ponto para abrir o painel.
  let cliquePendente = null;
  async function observarSelecao(player) {
    if (player.role === "GM") { cliquePendente = null; return; }
    const selecao = player.selection ?? [];
    if (selecao.length !== 1) return;

    const [item] = await OBR.scene.items.getItems(selecao);
    if (!item?.metadata?.[KEY]) { cliquePendente = null; return; }

    const agora = Date.now();
    if (cliquePendente?.id === item.id && agora - cliquePendente.ts <= 550) {
      cliquePendente = null;
      await OBR.player.deselect([item.id]).catch(() => {});
      await abrirPopover(item.id).catch(() => {});
      return;
    }

    cliquePendente = { id: item.id, ts: agora };
    await OBR.player.deselect([item.id]).catch(() => {});
    setTimeout(() => {
      if (cliquePendente?.id === item.id && cliquePendente.ts === agora) cliquePendente = null;
    }, 600);
  }

  OBR.player.onChange((player) => {
    if (player.role !== role) {
      role = player.role;
      cliquePendente = null;
    }
    observarSelecao(player);
  });

  // Pedidos de perícia enviados pelos jogadores.
  OBR.broadcast.onMessage(CHANNEL, async (evento) => {
    if ((await OBR.player.getRole()) !== "GM") return;
    const { itemId, periciaId, jogador, jogadorId } = evento.data ?? {};
    if (!itemId || !periciaId || !jogador) return;

    const [item] = await OBR.scene.items.getItems([itemId]);
    const dados = item?.metadata?.[KEY];
    const pericia = dados?.pericias?.find((p) => p.id === periciaId);
    if (!pericia || pericia.visivel === false || pericia.tentativaConcluida || pericia.bloqueada) return;
    if (!obterPistas(pericia).some((p) => !p.descoberta)) return;

    await OBR.scene.items.updateItems([itemId], (its) => {
      const atual = its[0].metadata[KEY_PEDIDOS] ?? [];
      if (atual.some((r) => r.periciaId === periciaId && r.jogadorId === jogadorId)) return;
      its[0].metadata[KEY_PEDIDOS] = [
        ...atual,
        { id: crypto.randomUUID(), jogador, jogadorId, periciaId, ts: Date.now() },
      ];
    });
    OBR.notification.show(`${jogador} solicitou um teste de ${pericia.nome || "perícia"} em "${dados.titulo}".`, "INFO");
  });

  // Interagir e Examinar são pedidos independentes das solicitações de perícia.
  OBR.broadcast.onMessage(CHANNEL_ACTION, async (evento) => {
    if ((await OBR.player.getRole()) !== "GM") return;
    const { itemId, tipo, jogador, jogadorId } = evento.data ?? {};
    if (!itemId || !tipo || !jogador) return;

    const [item] = await OBR.scene.items.getItems([itemId]);
    const dados = item?.metadata?.[KEY];
    if (!dados) return;

    if (tipo === "interagir") {
      if (!dados.acoes?.ativadas || !dados.acoes?.interagir) return;
      OBR.notification.show(`${jogador} deseja interagir com "${dados.titulo || "o objeto"}".`, "INFO");
      return;
    }

    if (tipo === "examinar") {
      if (!dados.acoes?.ativadas || !dados.acoes?.examinar) return;
      const pedido = { id: crypto.randomUUID(), jogador, jogadorId, tipo, status: "pendente", ts: Date.now() };
      await OBR.scene.items.updateItems([itemId], (its) => {
        const pedidos = its[0].metadata[KEY_ACAO_PEDIDOS] ?? [];
        const existentes = pedidos.filter((p) => !(p.tipo === "examinar" && p.jogadorId === jogadorId));
        its[0].metadata[KEY_ACAO_PEDIDOS] = [...existentes, pedido];
      });
      OBR.notification.show(`${jogador} deseja examinar "${dados.titulo || "o objeto"}". Autorize pelo painel do ponto.`, "INFO");
    }
  });

  OBR.broadcast.onMessage(CHANNEL_RESULT, (evento) => {
    const { jogador, titulo, pericia, encontradas } = evento.data ?? {};
    if (encontradas > 0) {
      OBR.notification.show(`${jogador} concluiu ${pericia} em "${titulo}": novas informações foram registradas no caderno.`, "SUCCESS");
    } else {
      OBR.notification.show(`${jogador} não alcançou a DT de nenhuma pista em ${pericia}.`, "WARNING");
    }
  });

  if (role === "GM") {
    OBR.scene.items.onChange(() => manter());
    OBR.scene.onReadyChange((pronta) => pronta && manter());
    if (await OBR.scene.isReady()) manter();
  }
});
