const form = document.getElementById('pairForm');
const phoneInput = document.getElementById('phone');
const button = document.getElementById('submit');
const result = document.getElementById('result');
const codeEl = document.getElementById('code');
const countdownEl = document.getElementById('countdown');
const errorEl = document.getElementById('error');
const statusEl = document.getElementById('status');
let countdownTimer = null;

async function refreshStatus() {
  try {
    const r = await fetch('/api/status');
    const s = await r.json();
    statusEl.textContent = s.connected ? 'Connecté' : (s.connecting ? 'Connexion…' : 'Hors ligne');
  } catch (_) {}
}
setInterval(refreshStatus, 3000);
refreshStatus();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.textContent = '';
  result.classList.add('hidden');
  if (countdownTimer) clearInterval(countdownTimer);

  button.disabled = true;
  button.textContent = 'Génération…';
  try {
    const response = await fetch('/api/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: phoneInput.value })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Une erreur est survenue.');

    codeEl.textContent = data.code;
    result.classList.remove('hidden');
    let remaining = 60;
    countdownEl.textContent = remaining;
    countdownTimer = setInterval(() => {
      remaining -= 1;
      countdownEl.textContent = Math.max(remaining, 0);
      if (remaining <= 0) {
        clearInterval(countdownTimer);
        codeEl.textContent = 'EXPIRÉ';
      }
    }, 1000);
  } catch (error) {
    errorEl.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = 'Générer le code';
  }
});
