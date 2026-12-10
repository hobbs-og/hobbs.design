// Dark is the default. The switch is on in dark and off in light, and the
// choice is kept for the next page. Loaded in the head so the page never
// flashes the wrong theme.
const KEY = 'theme';
const root = document.documentElement;

root.dataset.theme = localStorage.getItem(KEY) === 'light' ? 'light' : 'dark';

document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.querySelector('.navigation .switch input');
  if (!toggle) return;
  toggle.checked = root.dataset.theme === 'dark';
  toggle.addEventListener('change', () => {
    root.dataset.theme = toggle.checked ? 'dark' : 'light';
    localStorage.setItem(KEY, root.dataset.theme);
  });
});
