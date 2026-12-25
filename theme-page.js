// Läuft in den eigenen Fenstern im <head>, damit beim Öffnen nichts falsch aufblitzt.
(function () {
  const apply = (theme) => document.documentElement.setAttribute('data-pmp-theme', theme);
  apply(window.pmpTheme.initial);
  window.pmpTheme.onChange(apply);
})();
