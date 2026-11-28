// Panel : EDP chargeait Chart.js et les confettis depuis cdn.jsdelivr.net (balise <script>).
// Ici, ils viennent des paquets npm, servis par notre propre origine (aucune requête externe).
// Les composants d'EDP utilisent toujours les globales `window.Chart` et `window.confetti`.

let chartPromise = null;
let confettiPromise = null;

export function loadChart() {
    if (!chartPromise) {
        chartPromise = import("chart.js/auto").then((module) => {
            window.Chart = module.default;
            return module.default;
        });
    }
    return chartPromise;
}

export function loadConfetti() {
    if (!confettiPromise) {
        confettiPromise = import("@tsparticles/confetti").then((module) => {
            window.confetti = module.confetti;
            return module.confetti;
        }).catch(() => {
            window.confetti = () => undefined;
        });
    }
    return confettiPromise;
}
