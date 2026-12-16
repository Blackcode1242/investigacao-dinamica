import OBR from "@owlbear-rodeo/sdk";
import "./style.css";
import {
  KEY, KEY_CADERNO, KEY_CADERNO_REMOVIDAS, KEY_ACAO_PEDIDOS, CATEGORIAS,
  aplicarTema, criarPonto, focar, irParaPonto, pedidosValidos, obterPistas,
} from "./shared.js";
import { h, icon, cabecalho, pill } from "./ui.js";

const app = document.getElementById("app");
let role = "PLAYER";
let aba = "pontos";
let pontos = [];
let caderno = [];
let pronta = false;
let criando = false;
let termoBusca = "";
let categoriaFiltro = "Todas";

const aviso = (msg, tipo = "INFO") => OBR.notification.show(msg, tipo);

async function copiarTexto(texto) {
  try {
    let copiado = false;
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText(texto); copiado = true; } catch {}
    }
    if (!copiado) {
      const campo = document.createElement("textarea");
      campo.value = texto;
      campo.style.position = "fixed";
      campo.style.opacity = "0";
      document.body.append(campo);
      campo.select();
      copiado = document.execCommand("copy");
      campo.remove();
    }
    if (!copiado) throw new Error("O navegador não permitiu copiar.");
    aviso("Pista copiada para a área de transferência.", "SUCCESS");
  } catch (e) {
    aviso(`Não foi possível copiar: ${e?.message ?? e}`, "ERROR");
  }
}

async function removerDoCaderno(pistaId) {
  try {
    const meta = await OBR.room.getMetadata();
    const removidas = new Set(meta[KEY_CADERNO_REMOVIDAS] ?? []);
    removidas.add(pistaId);
    const notas = (meta[KEY_CADERNO] ?? []).filter((p) => p.id !== pistaId);
    await OBR.room.setMetadata({
      [KEY_CADERNO_REMOVIDAS]: [...removidas],
      [KEY_CADERNO]: notas,
    });
    aviso("Pista removida do caderno compartilhado.", "SUCCESS");
  } catch (e) {
    aviso(`Não foi possível remover a pista: ${e?.message ?? e}`, "ERROR");
  }
}

/* ---------- Lista de pontos (mestre) ---------- */

async function criarClick() {
  criando = true;
  render();
  try {
    const item = await criarPonto();
    await OBR.player.select([item.id]);
    await new Promise((r) => setTimeout(r, 120));
    await (await import("./shared.js")).abrirPopover(item.id);
    OBR.action.close();
  } catch (e) {
    aviso(`Não foi possível criar o ponto: ${e?.message ?? e}`, "ERROR");
  } finally {
    criando = false;
    render();
  }
}

function linhaPonto(item) {
  const dados = item.metadata[KEY];
  const pistas = (dados.pericias ?? []).flatMap((p) => obterPistas(p));
  const totalDescobertas = pistas.filter((p) => p.descoberta).length;
  const pendenciasPericia = pedidosValidos(item).length;
  const pendenciasAcao = (item.metadata[KEY_ACAO_PEDIDOS] ?? [])
    .filter((p) => p.status === "pendente").length;
  const pend = pendenciasPericia + pendenciasAcao;

  return h("div", { class: `poi-row ${item.visible ? "" : "oculto"}` },
    h("button", {
      class: `btn-icon ${item.visible ? "vis-on" : ""}`,
      title: item.visible ? "Visível: clique para ocultar" : "Oculto: clique para revelar",
      onClick: () => OBR.scene.items.updateItems([item.id], (its) => { its[0].visible = !its[0].visible; }),
    }, icon(item.visible ? "eye" : "eyeOff", 16)),
    h("button", {
      class: "poi-main",
      onClick: async () => {
        try { await irParaPonto(item.id); OBR.action.close(); }
        catch (e) { aviso(`Erro ao abrir: ${e?.message ?? e}`, "ERROR"); }
      },
    },
      h("div", { class: "poi-name" }, dados.titulo || "Sem título"),
      h("div", { class: "poi-meta" },
        `${totalDescobertas} descoberta(s)`,
        pend ? pill("acc", `${pend} pedido(s)`, "clock") : null
      )
    ),
    h("button", { class: "btn-icon", title: "Mostrar no mapa", onClick: () => focar(item.id).catch(() => {}) }, icon("target", 16))
  );
}

function viewPontos() {
  const lista = [...pontos].sort((a, b) =>
    (a.metadata[KEY].titulo || "").localeCompare(b.metadata[KEY].titulo || "", "pt-BR")
  );
  return [
    h("button", { class: "btn btn-pri btn-block", disabled: !pronta || criando, onClick: criarClick },
      icon("plus", 16), criando ? "Criando…" : "Criar ponto no centro da tela"),
    !pronta
      ? h("p", { class: "hint" }, "Abra uma cena para criar pontos de interesse.")
      : h("p", { class: "hint" }, "Os pontos nascem ocultos. Arraste-os até o local certo e revele quando quiser."),
    lista.length
      ? h("div", { class: "lista" }, lista.map(linhaPonto))
      : h("div", { class: "empty" }, icon("sparkle", 28), h("p", {}, "Nenhum ponto de interesse ainda."))
  ];
}

/* ---------- Caderno compartilhado ---------- */

function textoBusca(nota) {
  return [
    nota.titulo,
    nota.descricao ?? nota.pista,
    nota.ponto,
    nota.pericia,
  ].join(" ").toLocaleLowerCase("pt-BR");
}

function cartaoNota(nota) {
  const categoria = nota.categoria || "Objeto";
  const descricao = nota.descricao ?? nota.pista ?? "";
  const titulo = nota.titulo || nota.pericia || "Pista sem título";
  const textoCopiar = [titulo, descricao].filter(Boolean).join("\n\n");

  const remover = role === "GM"
    ? h("button", {
        class: "btn-icon danger-icon",
        title: "Remover do caderno compartilhado",
        onClick: (e) => {
          const b = e.currentTarget;
          if (b.dataset.confirma !== "1") {
            b.dataset.confirma = "1";
            b.title = "Clique novamente para confirmar";
            b.classList.add("armed");
            setTimeout(() => {
              if (!b.isConnected) return;
              delete b.dataset.confirma;
              b.title = "Remover do caderno compartilhado";
              b.classList.remove("armed");
            }, 3500);
            return;
          }
          removerDoCaderno(nota.id);
        },
      }, icon("trash", 14))
    : null;

  return h("article", { class: "nota" },
    h("div", { class: "nota-top" },
      pill("acc", categoria),
      h("span", { class: "nota-origem" }, `${nota.ponto || "Ponto"} · ${nota.pericia || "Investigação"}`),
      h("div", { class: "nota-actions" },
        h("button", {
          class: "btn-icon",
          title: "Copiar texto da pista",
          onClick: () => copiarTexto(textoCopiar),
        }, icon("copy", 14)),
        remover
      )
    ),
    h("strong", { class: "nota-titulo" }, titulo),
    h("p", {}, descricao || "Sem descrição.")
  );
}

function viewCaderno() {
  const busca = h("input", {
    type: "search",
    value: termoBusca,
    placeholder: "Pesquisar título ou descrição…",
    "data-search": "1",
    onInput: (e) => { termoBusca = e.target.value; render(); },
  });
  const categorias = h("select", {
    value: categoriaFiltro,
    onChange: (e) => { categoriaFiltro = e.target.value; render(); },
  },
    h("option", { value: "Todas" }, "Todas as categorias"),
    CATEGORIAS.map((c) => h("option", { value: c }, c))
  );

  const lista = [...caderno]
    .filter((n) => categoriaFiltro === "Todas" || (n.categoria || "Objeto") === categoriaFiltro)
    .filter((n) => !termoBusca || textoBusca(n).includes(termoBusca.toLocaleLowerCase("pt-BR")))
    .sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));

  const resultados = lista.length
    ? h("div", { class: "notas-lista" }, lista.map(cartaoNota))
    : h("div", { class: "empty" },
        icon("book", 28),
        h("p", {}, caderno.length ? "Nenhuma pista corresponde à pesquisa." : "Nenhuma pista descoberta ainda."),
        h("p", { class: "muted small" }, role === "GM"
          ? "As descobertas dos jogadores aparecem aqui e podem ser copiadas ou removidas."
          : "As pistas compartilhadas pelo mestre aparecerão aqui.")
      );

  return [
    h("div", { class: "caderno-filtros" },
      h("label", { class: "field grow" }, h("span", { class: "lbl" }, "Pesquisar"), busca),
      h("label", { class: "field filtro-categoria" }, h("span", { class: "lbl" }, "Categoria"), categorias)
    ),
    h("div", { class: "caderno-contagem" }, `${lista.length} de ${caderno.length} pista(s)`),
    resultados
  ];
}

/* ---------- Montagem ---------- */

function render() {
  const mestre = role === "GM";
  const atual = mestre ? aba : "caderno";
  const pendentes = pontos.reduce((s, item) =>
    s + pedidosValidos(item).length +
    (item.metadata[KEY_ACAO_PEDIDOS] ?? []).filter((p) => p.status === "pendente").length, 0);

  let sub = "Seu caderno de pistas";
  if (mestre) sub = pendentes
    ? h("span", { class: "acc" }, `${pendentes} solicitação(ões) aguardando`)
    : "Painel do mestre";

  const tab = (id, nome, quantidade) =>
    h("button", {
      class: `tab ${aba === id ? "on" : ""}`,
      onClick: () => { aba = id; render(); },
    }, nome, quantidade ? h("span", { class: "count" }, quantidade) : null);

  const scrollTop = app.querySelector(".scroll")?.scrollTop ?? 0;
  const search = app.querySelector("[data-search]");
  const searchValue = search?.value ?? termoBusca;
  const searchFocused = search && document.activeElement === search;
  app.replaceChildren(
    h("div", { class: "shell" },
      cabecalho("Investigação", sub,
        h("button", { class: "btn-icon", title: "Fechar", onClick: () => OBR.action.close() }, icon("x", 16))),
      mestre ? h("nav", { class: "tabs" },
        tab("pontos", "Pontos", pontos.length),
        tab("caderno", "Caderno", caderno.length)
      ) : null,
      h("main", { class: "scroll" }, atual === "pontos" ? viewPontos() : viewCaderno())
    )
  );
  const scroll = app.querySelector(".scroll");
  if (scroll) scroll.scrollTop = scrollTop;
  const novoCampo = app.querySelector("[data-search]");
  if (novoCampo) {
    novoCampo.value = searchValue;
    if (searchFocused) {
      novoCampo.focus();
      try { novoCampo.setSelectionRange(searchValue.length, searchValue.length); } catch {}
    }
  }
}

async function carregarPontos() {
  pontos = role === "GM" && pronta
    ? await OBR.scene.items.getItems((i) => KEY in i.metadata)
    : [];
}

OBR.onReady(async () => {
  await aplicarTema();
  role = await OBR.player.getRole();
  pronta = await OBR.scene.isReady();
  caderno = (await OBR.room.getMetadata())[KEY_CADERNO] ?? [];
  await carregarPontos();
  render();

  OBR.room.onMetadataChange((meta) => {
    caderno = meta[KEY_CADERNO] ?? [];
    render();
  });
  OBR.scene.onReadyChange(async (ready) => {
    pronta = ready;
    await carregarPontos();
    render();
  });
  OBR.scene.items.onChange((items) => {
    if (role !== "GM") return;
    pontos = items.filter((i) => KEY in i.metadata);
    render();
  });
  OBR.player.onChange((player) => {
    if (player.role !== role) {
      role = player.role;
      carregarPontos().then(render);
    }
  });
});
