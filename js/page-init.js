/* Shared page bootstrap (replaces the identical inline <script> that every
 * inner page used to carry, so no inline script is needed under CSP). */
document.addEventListener('DOMContentLoaded', function () {
    if (!window.RenderEngine) return;
    RenderEngine.initHeader();
    RenderEngine.initTicker();
    RenderEngine.initFooter();
});
