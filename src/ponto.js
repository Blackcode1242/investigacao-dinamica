import OBR from "@owlbear-rodeo/sdk";
import "./style.css";
import {
  KEY, KEY_PEDIDOS, KEY_ACAO_PEDIDOS, POPOVER_ID, CHANNEL, CHANNEL_ACTION,
  CATEGORIAS, aplicarTema, novaPericia, novaPista, obterPistas,
  prepararPericiaParaEdicao, pedidosValidos, resolver, decidirExaminar,
  abrirObservacao, fecharPonto,
} from "./shared.js";
import { h, icon, debounce, cabecalho, pill } from "./ui.js";

const itemId = new URLSearchParams(location.search).get("id");
const app = document.getElementById("app");

let role = "PLAYER";
let meuNome = "Jogador";
let meuId = "";
let item = null;
let outros = [];
let previa = false;
let primeiraVez = true;
let renderPendente = false;
const abertos = new Set();
const enviados = new Set();
const pedidosObservados = new Set();

const fechar = () => fecharPonto().catch(() => {});
const aviso = (mensagem, tipo = "INFO") => OBR.notification.show(mensagem, tipo);

function editar(fn) {
  return OBR.scene.items.updateItems([itemId], (its) => {
    const dados = its[0]?.metadata?.[KEY];
    if (dados) fn(dados, its[0]);
  });
}

function editarPericia(periciaId, fn) {
  editar((dados) => {
    const p = dados.pericias?.find((x) => x.id === periciaId);
    if (!p) return;
    prepararPericiaParaEdicao(p);
    fn(p);
  });
}

function editarPista(periciaId, pistaId, fn) {
  editarPericia(periciaId, (p) => {
    const pista = p.pistas.find((x) => x.id === pistaId);
    if (pista) fn(pista);
  });
}

const campoFocado = () => {
  const el = document.activeElement;
  return Boolean(el && app.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

function ligarTexto(el, salvar) {
  const lento = debounce(() => salvar(el.value), 350);
  el.addEventListener("input", lento);
  el.addEventListener("change", () => salvar(el.value));
  return el;
}

function campoTexto(valor, placeholder, salvar, extra = {}) {
  return ligarTexto(h("input", { type: "text", value: valor ?? "", placeholder, ...extra }), salvar);
}

function campoArea(valor, placeholder, salvar, rows = 2) {
  const el = ligarTexto(h("textarea", { rows, placeholder }, ""), salvar);
  el.value = valor ?? "";
  return el;
}

/* ================= Configuração do MESTRE ================= */

function alternador(rotulo, marcado, aoMudar, descricao = "") {
  return h("label", { class: "switch-line" },
    h("span", { class: "switch-copy" },
      h("strong", {}, rotulo),
      descricao ? h("small", {}, descricao) : null
    ),
    h("input", { type: "checkbox", checked: Boolean(marcado), onChange: (e) => aoMudar(e.target.checked) }),
    h("span", { class: "switch-visual" })
  );
}

function salvarAcao(campo, valor) {
  editar((d) => {
    d.acoes ??= { ativadas: false, interagir: true, examinar: true, observar: false };
    d.acoes[campo] = valor;
  });
}

function configurarObservacao(d) {
  const obs = d.observacao ?? {};
  const imagem = campoTexto(obs.imagem, "https://… ou imagem da biblioteca", (v) =>
    editar((x) => { x.observacao ??= {}; x.observacao.imagem = v.trim(); }),
    { maxlength: 2000 }
  );
  const titulo = campoTexto(obs.titulo, "Ex.: O interior do mausoléu", (v) =>
    editar((x) => { x.observacao ??= {}; x.observacao.titulo = v; }),
    { maxlength: 100 }
  );
  const legenda = campoTexto(obs.legenda, "Texto opcional abaixo da imagem", (v) =>
    editar((x) => { x.observacao ??= {}; x.observacao.legenda = v; }),
    { maxlength: 180 }
  );
  const efeito = h("select", {
    value: obs.efeito ?? "foco",
    onChange: (e) => editar((x) => { x.observacao ??= {}; x.observacao.efeito = e.target.value; }),
  },
    h("option", { value: "foco" }, "Foco cinematográfico"),
    h("option", { value: "fade" }, "Aparecimento suave"),
    h("option", { value: "nenhum" }, "Sem animação")
  );

  const escolher = h("button", {
    class: "btn btn-sm",
    onClick: async () => {
      try {
        const imagens = await OBR.assets.downloadImages(false);
        const url = imagens?.[0]?.image?.url;
        if (!url) { aviso("Nenhuma imagem foi selecionada.", "WARNING"); return; }
        editar((x) => { x.observacao ??= {}; x.observacao.imagem = url; });
        aviso("Imagem da biblioteca adicionada à ação Observar.", "SUCCESS");
      } catch (e) {
        aviso(`Não foi possível abrir a biblioteca: ${e?.message ?? e}`, "ERROR");
      }
    },
  }, icon("image", 14), "Escolher da biblioteca");

  const previaCena = h("button", {
    class: "btn btn-sm btn-ghost",
    disabled: !obs.imagem,
    onClick: () => abrirObservacao(obs).catch((e) => aviso(e.message, "ERROR")),
  }, icon("eye", 14), "Pré-visualizar");

  return h("section", { class: "config-bloco" },
    h("div", { class: "config-heading" }, "Cena da ação Observar"),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Imagem"), imagem),
    h("div", { class: "row wrap" }, escolher, previaCena),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Título opcional"), titulo),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Legenda opcional"), legenda),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Efeito de entrada"), efeito),
    h("p", { class: "muted small" }, "A cena abre em uma janela central em tela cheia. A imagem escolhida não é copiada para a extensão; ela é exibida a partir do endereço salvo.")
  );
}

function cartaoPista(p, pista, indice, total) {
  const dt = ligarTexto(
    h("input", { type: "number", min: 0, max: 999, value: Number(pista.dt) || 15, class: "dt-input" }),
    (v) => {
      const n = Number.parseInt(v, 10);
      if (Number.isNaN(n)) return;
      editarPista(p.id, pista.id, (x) => { x.dt = Math.max(0, Math.min(999, n)); });
    }
  );
  const titulo = campoTexto(pista.titulo, "Título da descoberta (opcional)", (v) =>
    editarPista(p.id, pista.id, (x) => { x.titulo = v; }),
    { maxlength: 100 }
  );
  const descricao = campoArea(pista.descricao ?? pista.pista, "O que os personagens descobrem ao alcançar esta DT…", (v) =>
    editarPista(p.id, pista.id, (x) => { x.descricao = v; }),
    3
  );

  const categoria = h("select", {
    value: pista.categoria ?? "Objeto",
    onChange: (e) => editarPista(p.id, pista.id, (x) => { x.categoria = e.target.value; }),
  }, CATEGORIAS.map((c) => h("option", { value: c }, c)));

  return h("article", { class: "clue-editor" },
    h("div", { class: "clue-editor-top" },
      h("span", { class: "clue-order" }, `Descoberta ${indice + 1}`),
      pista.descoberta ? pill("ok", "Já descoberta", "check") : pill("acc", "Não descoberta", "lock"),
      h("button", {
        class: "btn-icon danger-icon",
        title: "Remover esta descoberta",
        disabled: total < 2,
        onClick: () => editarPericia(p.id, (x) => { x.pistas = x.pistas.filter((y) => y.id !== pista.id); }),
      }, icon("trash", 14))
    ),
    h("div", { class: "row clue-fields" },
      h("label", { class: "dt" }, h("span", { class: "dt-lbl" }, "DT"), dt),
      h("label", { class: "field grow" }, h("span", { class: "lbl" }, "Categoria"), categoria)
    ),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Título"), titulo),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Descrição da pista"), descricao)
  );
}

function cartaoPericia(p, reqs) {
  const nome = campoTexto(p.nome, "Nome livre da perícia ou abordagem", (v) =>
    editarPericia(p.id, (x) => { x.nome = v; }),
    { maxlength: 60 }
  );
  const visivel = alternador(
    "Disponível aos jogadores",
    p.visivel !== false,
    (v) => editarPericia(p.id, (x) => { x.visivel = v; }),
    "Desative para ocultar completamente esta abordagem na interface dos jogadores."
  );

  const ligados = new Set(p.revela ?? []);
  const revela = h("details", { class: "revela", open: abertos.has(p.id) },
    h("summary", {}, icon("pin", 13),
      ligados.size ? `Revela ${ligados.size} ponto(s) ao descobrir` : "Revelar outros pontos ao descobrir"),
    outros.length
      ? h("div", { class: "chips" }, outros.map((o) => {
          const ativo = ligados.has(o.id);
          return h("label", { class: `chip ${ativo ? "on" : ""}` },
            h("input", {
              type: "checkbox",
              checked: ativo,
              onChange: (e) => {
                const marcar = e.target.checked;
                editarPericia(p.id, (x) => {
                  const ids = new Set(x.revela ?? []);
                  if (marcar) ids.add(o.id); else ids.delete(o.id);
                  x.revela = [...ids];
                });
              },
            }),
            o.metadata[KEY].titulo || "Sem título"
          );
        }))
      : h("p", { class: "muted small" }, "Crie outros pontos para ligá-los a esta descoberta.")
  );
  revela.addEventListener("toggle", () => (revela.open ? abertos.add(p.id) : abertos.delete(p.id)));

  const pistas = [...obterPistas(p)].sort((a, b) => (Number(a.dt) || 15) - (Number(b.dt) || 15));
  const testada = p.tentativaConcluida ?? Boolean(p.descoberta || p.bloqueada);
  const liberarTentativa = testada && pistas.some((pi) => !pi.descoberta)
    ? h("button", {
        class: "btn btn-sm",
        onClick: () => editarPericia(p.id, (x) => { x.tentativaConcluida = false; x.bloqueada = false; }),
      }, icon("undo", 13), "Liberar nova tentativa")
    : null;
  const pedidosUI = reqs.map((r) => {
    const resultado = h("input", {
      type: "number", min: 0, max: 999, placeholder: "Resultado do teste", class: "resultado-input",
    });
    return h("div", { class: "pedido pedido-resultado" },
      icon("clock", 14),
      h("span", { class: "pedido-txt" }, h("strong", {}, r.jogador), " solicitou esta perícia"),
      resultado,
      h("button", {
        class: "btn btn-sm btn-ok",
        onClick: async () => {
          if (resultado.value === "") { aviso("Informe o resultado do teste.", "WARNING"); resultado.focus(); return; }
          try {
            const total = await resolver(itemId, p.id, r.id, Number(resultado.value));
            aviso(total ? `${total} nova(s) descoberta(s) liberada(s).` : "O resultado não alcançou a DT de nenhuma pista.", total ? "SUCCESS" : "WARNING");
          } catch (e) { aviso(e.message, "ERROR"); }
        },
      }, "Aplicar")
    );
  });

  return h("section", { class: "card pericia-editor" },
    h("div", { class: "pericia-editor-head" },
      h("div", { class: "grow" }, nome),
      h("button", {
        class: "btn-icon danger-icon",
        title: "Remover perícia",
        onClick: () => editar((x) => { x.pericias = x.pericias.filter((y) => y.id !== p.id); }),
      }, icon("trash", 15))
    ),
    visivel,
    testada ? h("div", { class: "row between" }, pill("ok", "Teste resolvido", "check"), liberarTentativa) : null,
    h("div", { class: "clues-heading" },
      h("div", {}, h("strong", {}, "Descobertas"), h("small", {}, "Cada informação pode exigir um resultado diferente.")),
      h("button", {
        class: "btn btn-sm",
        onClick: () => editarPericia(p.id, (x) => {
          const maior = Math.max(10, ...x.pistas.map((pi) => Number(pi.dt) || 15));
          x.pistas.push(novaPista(Math.min(999, maior + 5)));
        }),
      }, icon("plus", 13), "Adicionar pista")
    ),
    pistas.length
      ? pistas.map((pi, i) => cartaoPista(p, pi, i, pistas.length))
      : h("p", { class: "muted small" }, "Nenhuma descoberta cadastrada. Adicione uma pista para esta perícia."),
    h("div", { class: "sec" }, h("h3", {}, "Pontos relacionados")),
    revela,
    ...pedidosUI
  );
}

function pedidosDeExame() {
  const pedidos = (item.metadata[KEY_ACAO_PEDIDOS] ?? []).filter((p) => p.tipo === "examinar");
  if (!pedidos.length) return null;
  return h("section", { class: "config-bloco" },
    h("div", { class: "config-heading" }, "Solicitações de exame"),
    pedidos.map((p) => h("div", { class: "pedido-acao" },
      h("div", { class: "grow" },
        h("strong", {}, p.jogador),
        h("small", {}, p.status === "aprovado" ? "Autorização concedida" : p.status === "recusado" ? "Pedido recusado" : "Deseja examinar este ponto")
      ),
      p.status === "pendente"
        ? h("button", { class: "btn btn-sm btn-ok", onClick: () => decidirExaminar(itemId, p.id, true) }, "Permitir")
        : null,
      p.status !== "recusado"
        ? h("button", { class: "btn btn-sm btn-ghost", onClick: () => decidirExaminar(itemId, p.id, false) },
            p.status === "aprovado" ? "Revogar" : "Recusar")
        : null
    ))
  );
}

function corpoGM(d, pedidos) {
  const visivel = item.visible;
  const status = h("div", { class: `status ${visivel ? "on" : "off"}` },
    icon(visivel ? "eye" : "eyeOff", 18),
    h("div", { class: "status-txt" },
      h("strong", {}, visivel ? "Ponto visível no mapa" : "Ponto oculto dos jogadores"),
      h("span", {}, visivel ? "Os jogadores podem localizar este marcador." : "Somente o mestre pode ver este marcador.")
    ),
    h("button", {
      class: "btn btn-sm",
      onClick: () => OBR.scene.items.updateItems([itemId], (its) => { its[0].visible = !its[0].visible; }),
    }, visivel ? "Ocultar" : "Revelar")
  );

  const titulo = campoTexto(d.titulo, "Ex.: Estátua misteriosa", (v) =>
    editar((x, it) => { x.titulo = v; it.name = v || "Ponto de interesse"; }),
    { maxlength: 80, "data-foco": "1" }
  );
  const descricao = campoArea(d.descricao, "O que os jogadores percebem ao chegar ao local…", (v) =>
    editar((x) => { x.descricao = v; }), 3
  );
  const nota = campoArea(d.notaMestre, "Anotações privadas para conduzir a investigação…", (v) =>
    editar((x) => { x.notaMestre = v; }), 3
  );

  const acoes = d.acoes ?? { ativadas: false, interagir: true, examinar: true, observar: false };
  const acoesUI = h("section", { class: "config-bloco" },
    h("div", { class: "config-heading" }, "Ações disponíveis aos jogadores"),
    alternador(
      "Ativar ações neste ponto",
      acoes.ativadas,
      (v) => salvarAcao("ativadas", v),
      "Quando desativado, os jogadores acessam diretamente as perícias visíveis."
    ),
    acoes.ativadas
      ? [
          alternador("Interagir", acoes.interagir, (v) => salvarAcao("interagir", v), "Envia um aviso ao mestre, sem exigir perícia."),
          alternador("Examinar", acoes.examinar, (v) => salvarAcao("examinar", v), "O mestre precisa autorizar antes de mostrar as perícias."),
          alternador("Observar", acoes.observar, (v) => salvarAcao("observar", v), "Abre uma imagem ou handout em tela cheia."),
          acoes.observar ? configurarObservacao(d) : null,
        ]
      : h("p", { class: "muted small" }, "Ative para escolher quais ações ficam disponíveis neste ponto.")
  );

  return [
    status,
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Título"), titulo),
    h("label", { class: "field" }, h("span", { class: "lbl" }, "Descrição pública"), descricao),
    h("label", { class: "field" }, h("span", { class: "lbl" }, icon("lock", 12), "Notas privadas do mestre"), nota),
    acoesUI,
    pedidosDeExame(),
    h("div", { class: "sec" },
      h("h3", {}, "Perícias e descobertas"),
      h("button", { class: "btn btn-sm", onClick: () => editar((x) => { x.pericias.push(novaPericia()); }) },
        icon("plus", 13), "Adicionar perícia")
    ),
    d.pericias?.length
      ? d.pericias.map((p) => cartaoPericia(p, pedidos.filter((r) => r.periciaId === p.id)))
      : h("p", { class: "muted" }, "Nenhuma perícia cadastrada. Adicione uma abordagem e suas descobertas.")
  ];
}

function rodapeGM() {
  const excluir = h("button", {
    class: "btn btn-ghost btn-danger",
    onClick: async (e) => {
      const b = e.currentTarget;
      if (!b.dataset.confirma) {
        b.dataset.confirma = "1";
        b.classList.add("armed");
        b.replaceChildren(icon("trash", 14), "Confirmar exclusão");
        setTimeout(() => {
          if (!b.isConnected) return;
          delete b.dataset.confirma;
          b.classList.remove("armed");
          b.replaceChildren(icon("trash", 14), "Excluir ponto");
        }, 3500);
        return;
      }
      await OBR.scene.items.deleteItems([itemId]);
      fechar();
    },
  }, icon("trash", 14), "Excluir ponto");

  return h("footer", { class: "footer" },
    h("button", { class: "btn btn-ghost", onClick: () => { previa = true; render(); } }, icon("eye", 14), "Prévia do jogador"),
    excluir
  );
}

/* ================= Visão do JOGADOR ================= */

function meuPedidoDeExame(d) {
  const pedidos = item.metadata[KEY_ACAO_PEDIDOS] ?? [];
  return [...pedidos].reverse().find((p) =>
    p.tipo === "examinar" && (p.jogadorId === meuId || (!p.jogadorId && p.jogador === meuNome))
  );
}

async function pedirPericia(p) {
  enviados.add(p.id);
  render();
  try {
    await OBR.broadcast.sendMessage(CHANNEL, {
      itemId, periciaId: p.id, jogador: meuNome, jogadorId: meuId,
    }, { destination: "REMOTE" });
    aviso(`Pedido enviado: ${p.nome}. Aguarde o mestre.`, "INFO");
    setTimeout(() => {
      if (enviados.has(p.id) && !pedidosObservados.has(p.id)) { enviados.delete(p.id); render(); }
    }, 15000);
  } catch {
    enviados.delete(p.id);
    render();
    aviso("Não foi possível enviar o pedido.", "ERROR");
  }
}

async function pedirAcao(tipo) {
  try {
    await OBR.broadcast.sendMessage(CHANNEL_ACTION, {
      itemId, tipo, jogador: meuNome, jogadorId: meuId,
    }, { destination: "REMOTE" });
    if (tipo === "interagir") aviso("O mestre foi avisado de que você deseja interagir com o objeto.", "INFO");
    else aviso("Solicitação de exame enviada ao mestre.", "INFO");
  } catch {
    aviso("Não foi possível enviar a solicitação.", "ERROR");
  }
}

function acoesJogador(d, statusExame) {
  const config = d.acoes ?? {};
  if (!config.ativadas) return null;

  const botoes = [];
  if (config.interagir) {
    botoes.push(h("button", {
      class: "btn action-button",
      disabled: previa,
      onClick: () => pedirAcao("interagir"),
    }, icon("hand", 16), "Interagir"));
  }
  if (config.examinar && statusExame?.status !== "aprovado") {
    const pendente = statusExame?.status === "pendente";
    botoes.push(h("button", {
      class: "btn btn-pri action-button",
      disabled: previa || pendente,
      onClick: () => pedirAcao("examinar"),
    }, icon("search", 16), pendente ? "Aguardando autorização" : "Examinar"));
  }
  if (config.observar && d.observacao?.imagem) {
    botoes.push(h("button", {
      class: "btn action-button",
      onClick: () => abrirObservacao(d.observacao).catch((e) => aviso(e.message, "ERROR")),
    }, icon("image", 16), "Observar"));
  }
  if (!botoes.length) return null;
  return h("section", { class: "action-panel" },
    h("div", { class: "sec" }, h("h3", {}, "O que deseja fazer?")),
    h("div", { class: "action-buttons" }, botoes)
  );
}

function corpoJogador(d) {
  const statusExame = meuPedidoDeExame(d);
  const exigirAutorizacao = !previa && Boolean(d.acoes?.ativadas && d.acoes?.examinar);
  const autorizado = previa || !exigirAutorizacao || statusExame?.status === "aprovado";
  const pedidosAtivos = pedidosValidos(item)
    .filter((r) => r.jogadorId === meuId || (!r.jogadorId && r.jogador === meuNome))
    .map((r) => r.periciaId);

  const linhas = (d.pericias ?? [])
    .filter((p) => p.visivel !== false)
    .map((p) => {
      const pistas = obterPistas(p);
      const descobertas = pistas.filter((x) => x.descoberta);
      const testada = p.tentativaConcluida ?? Boolean(p.descoberta || p.bloqueada);
      const completa = testada || (pistas.length > 0 && descobertas.length === pistas.length);
      const aguardando = enviados.has(p.id) || pedidosAtivos.includes(p.id);

      return h("article", { class: "card player-skill" },
        h("div", { class: "pericia-top" },
          h("div", { class: "pericia-nome" }, icon("search", 15), h("strong", {}, p.nome || "Abordagem")),
          !completa
            ? h("button", {
                class: "btn btn-pri btn-sm",
                disabled: aguardando || previa,
                onClick: () => pedirPericia(p),
              }, aguardando ? [icon("clock", 13), "Aguardando"] : "Investigar")
            : pill("ok", "Investigação concluída", "check")
        ),
        descobertas.map((pista) => h("div", { class: "revealed-clue" },
          pista.titulo ? h("strong", {}, pista.titulo) : null,
          h("p", { class: "texto" }, pista.descricao ?? pista.pista ?? "Você notou algo, mas não encontrou mais detalhes.")
        )),
        testada && !descobertas.length
          ? h("p", { class: "muted small" }, "Nenhuma nova informação foi encontrada.")
          : null
      );
    });

  return [
    h("h2", { class: "poi-title" }, d.titulo || "Ponto de interesse"),
    d.descricao ? h("p", { class: "texto" }, d.descricao) : h("p", { class: "muted" }, "Nada de especial à primeira vista."),
    acoesJogador(d, statusExame),
    exigirAutorizacao && !autorizado
      ? h("div", { class: `exam-status ${statusExame?.status === "recusado" ? "denied" : ""}` },
          statusExame?.status === "pendente"
            ? "A solicitação foi enviada. Aguarde a autorização do mestre."
            : statusExame?.status === "recusado"
              ? "O mestre não autorizou o exame. Você pode solicitar novamente."
              : "Examine o objeto e aguarde a autorização do mestre para investigar."
        )
      : null,
    autorizado
      ? (linhas.length
          ? [h("div", { class: "sec" }, h("h3", {}, "Abordagens de investigação")), ...linhas]
          : h("p", { class: "muted small" }, "Não há abordagens disponíveis neste ponto."))
      : null
  ];
}

function rodapePrevia() {
  return h("footer", { class: "footer" },
    h("span", { class: "muted small" }, "Prévia da interface dos jogadores."),
    h("button", { class: "btn", onClick: () => { previa = false; render(); } }, "Voltar à edição")
  );
}

/* ================= Montagem e ciclo de vida ================= */

function montar() {
  const d = item.metadata[KEY];
  const gm = role === "GM" && !previa;
  const pedidos = pedidosValidos(item);
  let sub;
  if (previa) sub = "Prévia do jogador";
  else if (gm && pedidos.length) sub = h("span", { class: "acc" }, `${pedidos.length} pedido(s) de perícia aguardando`);
  else sub = gm ? "Painel do mestre" : "Ponto de interesse";

  return h("div", { class: "shell" },
    cabecalho(d.titulo || "Ponto de interesse", sub,
      h("button", { class: "btn-icon", title: "Fechar", onClick: fechar }, icon("x", 16))),
    h("main", { class: "scroll" },
      gm ? corpoGM(d, pedidos) : corpoJogador(d),
    ),
    gm ? rodapeGM() : previa ? rodapePrevia() : null
  );
}

function render() {
  if (!item) return;
  if (role === "GM" && !previa && campoFocado()) {
    renderPendente = true;
    return;
  }
  renderPendente = false;
  const scrollTop = app.querySelector(".scroll")?.scrollTop ?? 0;
  const busca = app.querySelector("[data-search]");
  const buscaValor = busca?.value;
  const buscaFocada = busca && document.activeElement === busca;
  app.replaceChildren(montar());
  const scroll = app.querySelector(".scroll");
  if (scroll) scroll.scrollTop = scrollTop;
  if (buscaValor !== undefined) {
    const novo = app.querySelector("[data-search]");
    if (novo) {
      novo.value = buscaValor;
      if (buscaFocada) novo.focus();
    }
  }

  if (primeiraVez) {
    primeiraVez = false;
    const titulo = app.querySelector("input[data-foco]");
    if (titulo && titulo.value === "Novo ponto de interesse") { titulo.focus(); titulo.select(); }
  }
}

OBR.onReady(async () => {
  await aplicarTema();
  [role, meuNome, meuId] = await Promise.all([
    OBR.player.getRole(),
    OBR.player.getName(),
    Promise.resolve(OBR.player.id ?? ""),
  ]);

  if (!itemId) {
    app.replaceChildren(h("div", { class: "empty" }, h("p", {}, "Identificador do ponto ausente.")));
    return;
  }

  const [atual] = await OBR.scene.items.getItems([itemId]);
  if (!atual || !atual.metadata?.[KEY]) {
    app.replaceChildren(h("div", { class: "empty" }, icon("search", 28), h("p", {}, "Este ponto não existe mais.")));
    return;
  }
  item = atual;
  if (role === "GM") outros = await OBR.scene.items.getItems((i) => KEY in i.metadata && i.id !== itemId);
  render();

  OBR.scene.items.onChange((items) => {
    const atualizado = items.find((i) => i.id === itemId);
    if (!atualizado || !atualizado.metadata?.[KEY]) { fechar(); return; }
    item = atualizado;
    if (role === "GM") {
      outros = items.filter((i) => KEY in i.metadata && i.id !== itemId);
    } else {
      const ativos = new Set(pedidosValidos(atualizado)
        .filter((r) => r.jogadorId === meuId || (!r.jogadorId && r.jogador === meuNome))
        .map((r) => r.periciaId));
      for (const id of ativos) pedidosObservados.add(id);
      for (const id of [...pedidosObservados]) {
        if (!ativos.has(id)) {
          pedidosObservados.delete(id);
          enviados.delete(id);
        }
      }
    }
    render();
  });

  OBR.player.onChange(async (player) => {
    if (player.role !== role) {
      role = player.role;
      previa = false;
      outros = role === "GM" ? await OBR.scene.items.getItems((i) => KEY in i.metadata && i.id !== itemId) : [];
      render();
    }
  });

  document.addEventListener("focusout", () => {
    setTimeout(() => { if (renderPendente && !campoFocado()) render(); }, 180);
  });
});
