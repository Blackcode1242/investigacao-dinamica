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

function alternarZoom() {
  const zoom = moldura.classList.toggle("zoom");
  moldura.setAttribute("aria-pressed", String(zoom));
  moldura.setAttribute("aria-label", zoom ? "Reduzir imagem" : "Ampliar imagem");
}

moldura.addEventListener("click", alternarZoom);
moldura.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    alternarZoom();
  }
});
