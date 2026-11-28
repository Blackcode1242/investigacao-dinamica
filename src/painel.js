import OBR from "@owlbear-rodeo/sdk";
import "./style.css";
import {
  NS, KEY, KEY_CADERNO, KEY_CADERNO_REMOVIDAS,
  aplicarTema, criarPonto, focar, irParaPonto, abrirPopover, pedidosValidos,
} from "./shared.js";
import { h, icon, cabecalho, pill } from "./ui.js";

const app = document.getElementById("app");

let role = "PLAYER";
let aba = "pontos";
let pontos = []; // só o mestre enxerga todos
let caderno = [];
let pronta = false;
let criando = false;
let buscaCaderno = "";
let notasPessoais = "";
let chaveNotasPessoais = "";

const aviso = (msg, tipo = "ERROR") => OBR.notification.show(msg, tipo);

/* ---------- Ferramentas do caderno ---------- */

async function copiarPista(e) {
  const texto = [e.titulo || e.pericia || e.ponto, e.pista].filter(Boolean).join("\n\n");
  try {
    let copiado = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(texto);
        copiado = true;
      } catch {
        // O iframe pode negar a API moderna; tenta o método de compatibilidade.
      }
    }
    if (!copiado) {
      const area = document.createElement("textarea");
      area.value = texto;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      copiado = document.execCommand("copy");
      area.remove();
    }
    if (!copiado) throw new Error("A cópia não foi autorizada pelo navegador.");
    aviso("Texto da pista copiado.", "SUCCESS");
  } catch {
    aviso("Não foi possível copiar. Verifique a permissão de área de transferência do navegador.");
  }
}

async function editarPista(id, alteracoes) {
  const meta = await OBR.room.getMetadata();
  const atual = meta[KEY_CADERNO] ?? [];
  const novo = atual.map((e) => e.id === id ? { ...e, ...alteracoes } : e);
  await OBR.room.setMetadata({ [KEY_CADERNO]: novo });
}

async function removerPista(id, botao) {
  if (!botao.dataset.confirma) {
    botao.dataset.confirma = "1";
    botao.classList.add("armed");
    botao.textContent = "Confirmar remoção";
    setTimeout(() => {
      if (!botao.isConnected) return;
      delete botao.dataset.confirma;
      botao.classList.remove("armed");
      botao.textContent = "Remover";
    }, 3500);
    return;
  }
  try {
    const meta = await OBR.room.getMetadata();
    const removidas = new Set(meta[KEY_CADERNO_REMOVIDAS] ?? []);
    removidas.add(id);
    const atual = meta[KEY_CADERNO] ?? [];
    await OBR.room.setMetadata({
      [KEY_CADERNO_REMOVIDAS]: [...removidas],
      [KEY_CADERNO]: atual.filter((e) => e.id !== id),
    });
    caderno = caderno.filter((e) => e.id !== id);
    render();
    aviso("Pista removida do caderno compartilhado. A pista original continua no ponto.", "SUCCESS");
  } catch (e) {
    aviso(`Não foi possível remover a pista: ${e?.message ?? e}`);
  }
}

/* ---------- Mestre: lista de pontos ---------- */

async function criarClick() {
  criando = true;
  render();
  try {
    const it = await criarPonto();
    await OBR.player.select([it.id]);
    await new Promise((r) => setTimeout(r, 150)); // dá tempo do item aparecer para ancorar o painel
    await abrirPopover(it.id);
    OBR.action.close();
  } catch (e) {
    aviso(`Não foi possível criar o ponto: ${e?.message ?? e}`);
  } finally {
    criando = false;
    render();
  }
}

function linhaPonto(i) {
  const d = i.metadata[KEY];
  const total = d.pericias.length;
  const feitas = d.pericias.filter((p) => p.descoberta).length;
  const pend = pedidosValidos(i).length;

  return h("div", { class: `poi-row ${i.visible ? "" : "oculto"}` },
    h("button", {
      class: `btn-icon ${i.visible ? "vis-on" : ""}`,
      title: i.visible ? "Visível: clique para ocultar" : "Oculto: clique para revelar",
      onClick: () => OBR.scene.items.updateItems([i.id], (its) => { its[0].visible = !its[0].visible; }),
    }, icon(i.visible ? "eye" : "eyeOff", 16)),
    h("button", {
      class: "poi-main",
      onClick: async () => {
        try { await irParaPonto(i.id); OBR.action.close(); } catch (e) { aviso(`Erro ao abrir: ${e?.message ?? e}`); }
      },
    },
      h("div", { class: "poi-name" }, d.titulo || "Sem título"),
      h("div", { class: "poi-meta" },
        `${feitas}/${total} pista${total === 1 ? "" : "s"}`,
        pend ? pill("acc", `${pend} pedido${pend > 1 ? "s" : ""}`, "clock") : null
      )
    ),
    h("button", { class: "btn-icon", title: "Mostrar no mapa", onClick: () => focar(i.id).catch(() => {}) }, icon("target", 16))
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
      : h("p", { class: "hint" }, "O ponto nasce oculto. Arraste-o até o local certo e revele quando quiser."),
    lista.length
      ? h("div", { class: "lista" }, lista.map(linhaPonto))
      : h("div", { class: "empty" }, icon("sparkle", 28), h("p", {}, "Nenhum ponto de interesse ainda."))
  ];
}

/* ---------- Caderno de pistas (mestre e jogadores) ---------- */

function campoBusca() {
  return h("label", { class: "field caderno-busca" },
    h("span", { class: "lbl" }, icon("search", 13), "Pesquisar no caderno"),
    h("input", {
      type: "text",
      value: buscaCaderno,
      placeholder: "Buscar por título ou descrição…",
      "data-preserve-focus": "busca-caderno",
      onInput: (e) => { buscaCaderno = e.target.value; render(); },
    })
  );
}

function cardPista(e) {
  const titulo = e.titulo || e.pericia || e.ponto || "Pista sem título";
  const categoria = (e.categoria || "Geral").trim() || "Geral";
  const cabeca = role === "GM"
    ? h("input", {
        class: "nota-titulo-edit",
        type: "text",
        maxlength: 100,
        value: titulo,
        placeholder: "Título da pista",
        onChange: (ev) => editarPista(e.id, { titulo: ev.target.value.trim() || "Pista sem título" }).catch(() => aviso("Não foi possível salvar o título.")),
      })
    : h("strong", { class: "nota-titulo" }, titulo);

  const categoriaUI = role === "GM"
    ? h("label", { class: "nota-categoria-editor" },
        h("span", { class: "lbl" }, "Categoria"),
        h("input", {
          type: "text",
          list: "categorias-pistas",
          value: categoria,
          placeholder: "Ex.: Pessoas",
          maxlength: 40,
          onChange: (ev) => editarPista(e.id, { categoria: ev.target.value.trim() || "Geral" }).catch(() => aviso("Não foi possível salvar a categoria.")),
        })
      )
    : h("span", { class: "nota-categoria" }, categoria);

  return h("article", { class: "nota" },
    h("div", { class: "nota-top" },
      cabeca,
      h("div", { class: "nota-acoes" },
        h("button", { class: "btn btn-sm btn-ghost", title: "Copiar texto da pista", onClick: () => copiarPista(e) }, "Copiar"),
        role === "GM"
          ? h("button", { class: "btn btn-sm btn-ghost btn-danger", title: "Clique duas vezes para remover do caderno compartilhado", onClick: (ev) => removerPista(e.id, ev.currentTarget) }, "Remover")
          : null
      )
    ),
    h("div", { class: "nota-meta" }, e.pericia || "Perícia", " · ", e.ponto || "Ponto sem título"),
    categoriaUI,
    h("p", { class: "texto" }, e.pista || "—")
  );
}

function viewCaderno() {
  const consulta = buscaCaderno.trim().toLocaleLowerCase("pt-BR");
  const filtradas = [...caderno]
    .filter((e) => {
      const texto = [e.titulo, e.pista, e.pericia, e.ponto, e.categoria].filter(Boolean).join(" ").toLocaleLowerCase("pt-BR");
      return !consulta || texto.includes(consulta);
    })
    .sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));

  if (!filtradas.length) {
    return [
      campoBusca(),
      role === "GM" ? h("datalist", { id: "categorias-pistas" },
        ["Pessoas", "Locais", "Objetos", "Documentos", "Eventos", "Geral"].map((v) => h("option", { value: v }))
      ) : null,
      h("div", { class: "empty" },
        icon("book", 28),
        h("p", {}, consulta ? "Nenhuma pista corresponde à pesquisa." : "Nenhuma pista descoberta ainda."),
        h("p", { class: "muted small" },
          role === "GM" ? "As pistas descobertas aparecem aqui. Você pode copiá-las, categorizá-las ou removê-las deste caderno." : "As pistas compartilhadas pelo grupo aparecem aqui.")
      )
    ];
  }

  const grupos = new Map();
  for (const e of filtradas) {
    const categoria = (e.categoria || "Geral").trim() || "Geral";
    if (!grupos.has(categoria)) grupos.set(categoria, []);
    grupos.get(categoria).push(e);
  }

  return [
    campoBusca(),
    role === "GM" ? h("datalist", { id: "categorias-pistas" },
      ["Pessoas", "Locais", "Objetos", "Documentos", "Eventos", "Geral"].map((v) => h("option", { value: v }))
    ) : null,
    h("p", { class: "hint" }, `${filtradas.length} pista${filtradas.length === 1 ? "" : "s"} no resultado${consulta ? " da pesquisa" : ""}.`),
    h("div", { class: "grupos" }, [...grupos].map(([categoria, es]) =>
      h("section", { class: "grupo" },
        h("div", { class: "grupo-titulo" }, icon("pin", 13), categoria),
        es.map(cardPista)
      )
    ))
  ];
}

/* ---------- Anotações particulares ---------- */

function viewAnotacoes() {
  const texto = h("textarea", {
    class: "anotacoes-privadas",
    rows: 14,
    value: notasPessoais,
    placeholder: "Registre teorias, suspeitas, lembretes e informações importantes. Estas notas não aparecem para o mestre nem para os outros jogadores.",
    "data-preserve-focus": "anotacoes-privadas",
    onInput: (e) => {
      notasPessoais = e.target.value;
      try {
        localStorage.setItem(chaveNotasPessoais, notasPessoais);
        const status = app.querySelector(".status-anotacoes");
        if (status) status.textContent = "Salvo automaticamente neste dispositivo.";
      } catch {
        const status = app.querySelector(".status-anotacoes");
        if (status) status.textContent = "Não foi possível salvar neste navegador.";
      }
    },
  });
  return [
    h("div", { class: "private-notes-intro" },
      h("strong", {}, "Seu caderno particular"),
      h("p", { class: "hint" }, "Somente você vê estas anotações. Elas ficam salvas neste navegador e neste dispositivo, separadas por sala e jogador.")
    ),
    texto,
    h("p", { class: "hint status-anotacoes" }, "Salvo automaticamente neste dispositivo.")
  ];
}

/* ---------- Montagem ---------- */

function render() {
  const gm = role === "GM";
  const atual = gm ? aba : (aba === "anotacoes" ? "anotacoes" : "caderno");
  const pend = pontos.reduce((s, i) => s + pedidosValidos(i).length, 0);

  // Preserva foco e posição do cursor em pesquisa e anotações quando o caderno sincroniza.
  const ativo = app.contains(document.activeElement) ? document.activeElement : null;
  const focoKey = ativo?.getAttribute("data-preserve-focus");
  const inicio = ativo && typeof ativo.selectionStart === "number" ? ativo.selectionStart : null;
  const fim = ativo && typeof ativo.selectionEnd === "number" ? ativo.selectionEnd : null;

  let sub = "Seu caderno de pistas";
  if (gm) sub = pend ? h("span", { class: "acc" }, `${pend} pedido${pend > 1 ? "s" : ""} aguardando`) : "Painel do mestre";
  else if (atual === "anotacoes") sub = "Anotações privadas";

  const tab = (id, rotulo, n) =>
    h("button", { class: `tab ${aba === id ? "on" : ""}`, onClick: () => { aba = id; render(); } },
      rotulo, n != null ? h("span", { class: "count" }, n) : null);

  const tabs = gm
    ? h("nav", { class: "tabs" }, tab("pontos", "Pontos", pontos.length), tab("caderno", "Caderno", caderno.length))
    : h("nav", { class: "tabs" }, tab("caderno", "Caderno", caderno.length), tab("anotacoes", "Minhas notas"));

  app.replaceChildren(
    h("div", { class: "shell" },
      cabecalho("Investigação", sub,
        h("button", { class: "btn-icon", title: "Fechar", onClick: () => OBR.action.close() }, icon("x", 16))),
      tabs,
      h("main", { class: "scroll" },
        atual === "pontos" ? viewPontos() : atual === "anotacoes" ? viewAnotacoes() : viewCaderno()
      )
    )
  );

  if (focoKey) {
    const proximo = [...app.querySelectorAll("[data-preserve-focus]")].find((el) => el.getAttribute("data-preserve-focus") === focoKey);
    if (proximo) {
      proximo.focus();
      if (inicio != null && typeof proximo.setSelectionRange === "function") {
        try { proximo.setSelectionRange(inicio, fim ?? inicio); } catch {}
      }
    }
  }
}

async function carregarPontos() {
  pontos = role === "GM" && pronta ? await OBR.scene.items.getItems((i) => KEY in i.metadata) : [];
}

OBR.onReady(async () => {
  await aplicarTema();
  const [papel, playerId] = await Promise.all([OBR.player.getRole(), OBR.player.getId()]);
  role = papel;
  aba = role === "GM" ? "pontos" : "caderno";

  const salaId = OBR.room.id || "sala";
  chaveNotasPessoais = `investigacao-dinamica:notas:${encodeURIComponent(salaId)}:${encodeURIComponent(playerId)}`;
  if (role !== "GM") {
    try { notasPessoais = localStorage.getItem(chaveNotasPessoais) ?? ""; } catch { notasPessoais = ""; }
  }

  pronta = await OBR.scene.isReady();
  caderno = (await OBR.room.getMetadata())[KEY_CADERNO] ?? [];
  await carregarPontos();
  render();

  OBR.room.onMetadataChange((m) => { caderno = m[KEY_CADERNO] ?? []; render(); });
  OBR.scene.onReadyChange(async (r) => { pronta = r; await carregarPontos(); render(); });
  OBR.scene.items.onChange((items) => {
    if (role !== "GM") return;
    pontos = items.filter((i) => KEY in i.metadata);
    render();
  });
  OBR.player.onChange((p) => {
    if (p.role !== role) {
      role = p.role;
      aba = role === "GM" ? "pontos" : "caderno";
      carregarPontos().then(render);
    }
  });
});
