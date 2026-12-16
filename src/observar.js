import OBR from "@owlbear-rodeo/sdk";
import { MODAL_OBSERVAR_ID } from "./shared.js";

const params = new URLSearchParams(location.search);
const imagemUrl = params.get("imagem") ?? "";
const titulo = document.getElementById("titulo");
const legenda = document.getElementById("legenda");
const imagem = document.getElementById("imagem");
const moldura = document.getElementById("moldura");
const erro = document.getElementById("erro");

// A apresentação usa sempre o foco cinematográfico.
document.body.dataset.efeito = "foco";
titulo.textContent = params.get("titulo") ?? "";
legenda.textContent = params.get("legenda") ?? "";

function fechar() {
  OBR.modal.close(MODAL_OBSERVAR_ID);
}

if (/^(https?:|blob:)/i.test(imagemUrl)) {
  imagem.addEventListener("error", () => {
    moldura.hidden = true;
    erro.style.display = "block";
  }, { once: true });
  imagem.src = imagemUrl;
} else {
  moldura.hidden = true;
  erro.style.display = "block";
}

document.getElementById("fechar").addEventListener("click", fechar);
document.getElementById("fundo").addEventListener("click", fechar);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") fechar();
});

const ESCALA_ZOOM = 1.55;
let deslocamentoX = 0;
let deslocamentoY = 0;
let ponteiroAtivo = null;
let ignorarProximoClique = false;

function aplicarDeslocamento() {
  imagem.style.setProperty("--pan-x", `${deslocamentoX}px`);
  imagem.style.setProperty("--pan-y", `${deslocamentoY}px`);
}

function limitarDeslocamento(valor, limite) {
  return Math.min(limite, Math.max(-limite, valor));
}

function alternarZoom() {
  const zoom = moldura.classList.toggle("zoom");
  deslocamentoX = 0;
  deslocamentoY = 0;
  aplicarDeslocamento();
  moldura.setAttribute("aria-pressed", String(zoom));
  moldura.setAttribute("aria-label", zoom ? "Imagem ampliada. Arraste para mover ou clique para reduzir." : "Ampliar imagem");
  moldura.title = zoom ? "Arraste para mover a imagem. Clique para reduzir." : "Clique para ampliar a imagem.";
}

moldura.addEventListener("click", (event) => {
  if (ignorarProximoClique) {
    ignorarProximoClique = false;
    event.preventDefault();
    return;
  }
  alternarZoom();
});

moldura.addEventListener("pointerdown", (event) => {
  if (!moldura.classList.contains("zoom") || event.button !== 0) return;

  ponteiroAtivo = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    inicioX: deslocamentoX,
    inicioY: deslocamentoY,
    moveu: false,
  };

  moldura.classList.add("arrastando");
  try { moldura.setPointerCapture(event.pointerId); } catch {}
  event.preventDefault();
});

moldura.addEventListener("pointermove", (event) => {
  if (!ponteiroAtivo || event.pointerId !== ponteiroAtivo.id) return;

  const deltaX = event.clientX - ponteiroAtivo.x;
  const deltaY = event.clientY - ponteiroAtivo.y;
  if (!ponteiroAtivo.moveu && Math.hypot(deltaX, deltaY) < 3) return;

  ponteiroAtivo.moveu = true;
  const limiteX = Math.max(0, (imagem.offsetWidth * ESCALA_ZOOM - moldura.clientWidth) / 2);
  const limiteY = Math.max(0, (imagem.offsetHeight * ESCALA_ZOOM - moldura.clientHeight) / 2);

  deslocamentoX = limitarDeslocamento(ponteiroAtivo.inicioX + deltaX, limiteX);
  deslocamentoY = limitarDeslocamento(ponteiroAtivo.inicioY + deltaY, limiteY);
  aplicarDeslocamento();
});

function finalizarArraste(event) {
  if (!ponteiroAtivo || (event && event.pointerId !== ponteiroAtivo.id)) return;

  if (ponteiroAtivo.moveu) {
    ignorarProximoClique = true;
    // O evento click correspondente ao pointerup é emitido antes deste timer.
    setTimeout(() => { ignorarProximoClique = false; }, 0);
  }

  ponteiroAtivo = null;
  moldura.classList.remove("arrastando");
}

moldura.addEventListener("pointerup", finalizarArraste);
moldura.addEventListener("pointercancel", finalizarArraste);
moldura.addEventListener("lostpointercapture", () => {
  if (ponteiroAtivo) finalizarArraste({ pointerId: ponteiroAtivo.id });
});
moldura.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    alternarZoom();
  }
});
