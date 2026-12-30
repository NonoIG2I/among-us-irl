/**
 * Active les boutons « œil » sur les champs mot de passe marqués `data-password-toggle`.
 */
function initPasswordToggles(root) {
  const scope = root || document;
  scope.querySelectorAll('[data-password-toggle]').forEach((wrapper) => {
    const input = wrapper.querySelector('input[type="password"], input[type="text"]');
    const btn = wrapper.querySelector('[data-action="toggle-password"]');
    if (!input || !btn || btn.dataset.bound === '1') return;

    btn.dataset.bound = '1';
    btn.addEventListener('click', () => {
      const afficher = input.type === 'password';
      input.type = afficher ? 'text' : 'password';
      btn.textContent = afficher ? '🙈' : '👁';
      btn.setAttribute(
        'aria-label',
        afficher ? 'Masquer le mot de passe' : 'Afficher le mot de passe',
      );
    });
  });
}
