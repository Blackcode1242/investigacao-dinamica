import OBR, { buildImage } from "@owlbear-rodeo/sdk";

export const BASE = new URL("./", location.href).href;
export const NS = "com.coruja.pontos-de-interesse";
export const KEY = `${NS}/poi`;
export const KEY_PEDIDOS = `${NS}/pedidos`;
export const KEY_ACAO_PEDIDOS = `${NS}/pedidos-acoes`;
export const KEY_CADERNO = `${NS}/caderno`;
export const KEY_CADERNO_REMOVIDAS = `${NS}/caderno-removidas`;
export const POPOVER_ID = `${NS}/painel-ponto`;
export const MODAL_OBSERVAR_ID = `${NS}/observar`;
export const CHANNEL = `${NS}/pedido-pericia`;
export const CHANNEL_RESULT = `${NS}/resultado-pericia`;
export const CHANNEL_ACTION = `${NS}/pedido-acao`;

export const CATEGORIAS = ["Personagem", "Local", "Objeto", "Evento", "Documento"];

/* ---------- Modelo de dados ---------- */

export function novaPista(dt = 15) {
  return {
    id: crypto.randomUUID(),
    dt,
    titulo: "",
    descricao: "",
    categoria: "Objeto",
    descoberta: false,
  };
}

export function obterPistas(pericia) {
  if (Array.isArray(pericia?.pistas)) return pericia.pistas;
  // Compatibilidade com pontos criados antes da versão 1.3.
  return [{
    id: pericia?.id ?? crypto.randomUUID(),
    dt: Number(pericia?.dt) || 15,
    titulo: "",
    descricao: pericia?.pista ?? "",
    categoria: "Objeto",
    descoberta: Boolean(pericia?.descoberta),
  }];
}

export function prepararPericiaParaEdicao(pericia) {
  if (!Array.isArray(pericia.pistas)) {
    pericia.pistas = obterPistas(pericia).map((p) => ({ ...p }));
    delete pericia.pista;
    delete pericia.dt;
    delete pericia.descoberta;
    delete pericia.bloqueada;
  }
  pericia.visivel ??= true;
  pericia.tentativaConcluida ??= Boolean(pericia.descoberta || pericia.bloqueada);
  pericia.revela ??= [];
  return pericia;
}

export function novaPericia() {
  return {
    id: crypto.randomUUID(),
    nome: "",
    visivel: true,
    tentativaConcluida: false,
    revela: [],
    pistas: [novaPista(15)],
  };
}

export function novoPonto() {
  return {
    titulo: "Novo ponto de interesse",
    descricao: "",
    notaMestre: "",
    pericias: [],
    acoes: {
      ativadas: false,
      interagir: true,
      examinar: true,
      observar: false,
    },
    observacao: {
      imagem: "",
      titulo: "",
      legenda: "",
      efeito: "foco",
    },
  };
}

/* ---------- Tema do Owlbear ---------- */

function pintar(t) {
  const dark = t.mode === "DARK";
  const r = document.documentElement.style;
  r.setProperty("--bg", t.background.paper);
  r.setProperty("--fg", t.text.primary);
  r.setProperty("--fg2", t.text.secondary);
  r.setProperty("--pri", t.primary.main);
  r.setProperty("--line", dark ? "rgba(255,255,255,.14)" : "rgba(0,0,0,.16)");
  r.setProperty("--card", dark ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.04)");
  r.setProperty("--card2", dark ? "rgba(255,255,255,.09)" : "rgba(0,0,0,.07)");
  r.setProperty("--acc", dark ? "#e8b04a" : "#a86a00");
  r.setProperty("--acc-soft", dark ? "rgba(232,176,74,.14)" : "rgba(168,106,0,.12)");
  r.setProperty("--acc-fg", dark ? "#1b1405" : "#ffffff");
  r.setProperty("--ok", dark ? "#5fd48a" : "#15803d");
  r.setProperty("--ok-soft", dark ? "rgba(95,212,138,.14)" : "rgba(21,128,61,.12)");
  r.setProperty("--bad", dark ? "#f48a8a" : "#b91c1c");
  r.setProperty("--bad-soft", dark ? "rgba(244,138,138,.14)" : "rgba(185,28,28,.10)");
  r.setProperty("color-scheme", dark ? "dark" : "light");
}

export async function aplicarTema() {
  pintar(await OBR.theme.getTheme());
  OBR.theme.onChange(pintar);
}

/* ---------- Janelas centrais ---------- */

export async function abrirPopover(itemId) {
  await OBR.modal.close(POPOVER_ID).catch(() => {});
  await OBR.modal.open({
    id: POPOVER_ID,
    url: `${BASE}ponto.html?id=${encodeURIComponent(itemId)}`,
    width: 470,
    height: 690,
    hideBackdrop: true,
  });
}

export function fecharPonto() {
  return OBR.modal.close(POPOVER_ID);
}

export async function abrirObservacao(config = {}) {
  const imagem = String(config.imagem ?? "").trim();
  if (!imagem || !/^(https?:|blob:)/i.test(imagem)) {
    throw new Error("Configure uma imagem válida para a ação Observar.");
  }
  const params = new URLSearchParams({
    imagem,
    titulo: config.titulo ?? "",
    legenda: config.legenda ?? "",
    efeito: config.efeito ?? "foco",
  });
  await OBR.modal.close(MODAL_OBSERVAR_ID).catch(() => {});
  await OBR.modal.open({
    id: MODAL_OBSERVAR_ID,
    url: `${BASE}observar.html?${params.toString()}`,
    fullScreen: true,
    hidePaper: true,
    hideBackdrop: true,
  });
}

/* ---------- Criação e navegação ---------- */

const SPARKLE = { width: 256, height: 256, dpi: 256 };

export async function centroDaTela() {
  const [w, h] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
  return OBR.viewport.inverseTransformPoint({ x: w / 2, y: h / 2 });
}

export async function criarPonto() {
  if (!(await OBR.scene.isReady())) throw new Error("Abra uma cena para criar pontos.");
  const centro = await centroDaTela();
  const item = buildImage(
    { url: `${BASE}sparkle.webp`, mime: "image/webp", width: SPARKLE.width, height: SPARKLE.height },
    { dpi: SPARKLE.dpi, offset: { x: SPARKLE.width / 2, y: SPARKLE.height / 2 } }
  )
    .name("Ponto de interesse")
    .position(centro)
    .layer("ATTACHMENT")
    .visible(false)
    .metadata({ [KEY]: novoPonto() })
    .build();

  await OBR.scene.items.addItems([item]);
  return item;
}

export async function focar(id) {
  const [it] = await OBR.scene.items.getItems([id]);
  if (!it) return;
  const [w, h, scale, pos, tela] = await Promise.all([
    OBR.viewport.getWidth(),
    OBR.viewport.getHeight(),
    OBR.viewport.getScale(),
    OBR.viewport.getPosition(),
    OBR.viewport.transformPoint(it.position),
  ]);
  await OBR.viewport.animateTo({
    scale,
    position: { x: pos.x + (w / 2 - tela.x), y: pos.y + (h / 2 - tela.y) },
  });
}

export async function irParaPonto(id) {
  await OBR.player.select([id]);
  try { await focar(id); } catch {}
  await abrirPopover(id);
}

/* ---------- Solicitações e resultados ---------- */

export function pedidosValidos(item) {
  const d = item?.metadata?.[KEY];
  if (!d) return [];
  return (item.metadata[KEY_PEDIDOS] ?? []).filter((r) => {
    const p = d.pericias?.find((x) => x.id === r.periciaId);
    return p && p.visivel !== false && !p.tentativaConcluida && !p.bloqueada && obterPistas(p).some((pista) => !pista.descoberta);
  });
}

export async function revelarLigados(ids = []) {
  if (!ids.length) return 0;
  const alvos = await OBR.scene.items.getItems(ids);
  const ocultos = alvos.filter((a) => !a.visible).map((a) => a.id);
  if (ocultos.length) {
    await OBR.scene.items.updateItems(ocultos, (its) => {
      for (const x of its) x.visible = true;
    });
  }
  return ocultos.length;
}

export async function resolver(itemId, periciaId, pedidoId, resultado) {
  const valor = Number(resultado);
  if (!Number.isFinite(valor)) throw new Error("Informe o resultado numérico do teste.");
  const [it] = await OBR.scene.items.getItems([itemId]);
  if (!it) return 0;
  const dados = it.metadata[KEY];
  const periciaAtual = dados?.pericias?.find((x) => x.id === periciaId);
  if (!periciaAtual) return 0;

  let encontradas = 0;
  const ligados = periciaAtual.revela ?? [];
  await OBR.scene.items.updateItems([itemId], (its) => {
    const x = its[0];
    const p = x.metadata[KEY].pericias.find((y) => y.id === periciaId);
    if (!p) return;
    prepararPericiaParaEdicao(p);
    p.tentativaConcluida = true;
    for (const pista of p.pistas) {
      const dt = Number(pista.dt) || 15;
      if (!pista.descoberta && valor >= dt) {
        pista.descoberta = true;
        encontradas += 1;
      }
    }
    x.metadata[KEY_PEDIDOS] = (x.metadata[KEY_PEDIDOS] ?? []).filter((r) => r.id !== pedidoId);
  });

  const novosPontos = encontradas ? await revelarLigados(ligados.filter((v) => v !== itemId)) : 0;
  OBR.broadcast.sendMessage(
    CHANNEL_RESULT,
    {
      jogador: (it.metadata[KEY_PEDIDOS] ?? []).find((r) => r.id === pedidoId)?.jogador ?? "Jogador",
      titulo: dados.titulo,
      pericia: periciaAtual.nome,
      resultado: valor,
      encontradas,
      novosPontos,
    },
    { destination: "ALL" }
  );
  return encontradas;
}

export async function decidirExaminar(itemId, pedidoId, permitir) {
  await OBR.scene.items.updateItems([itemId], (its) => {
    const pedidos = its[0]?.metadata?.[KEY_ACAO_PEDIDOS] ?? [];
    const pedido = pedidos.find((r) => r.id === pedidoId);
    if (pedido) pedido.status = permitir ? "aprovado" : "recusado";
  });
}
