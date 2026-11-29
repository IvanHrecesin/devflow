// Runs before the app bundle so a dark-theme user never sees a light flash.
try {
  var saved = localStorage.getItem('devflow.theme');
  var dark =
    saved === 'dark' || (saved !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) document.documentElement.classList.add('dark');
} catch {
  // Storage blocked: fall back to the light theme.
}
