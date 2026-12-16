function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>\'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[character]);
}

export function operatorUnlockMarkup({ breweryName, operators, message = "", selectedOperatorId = "" }) {
  const activeOperators = (Array.isArray(operators) ? operators : [])
    .filter((operator) => operator && operator.is_active !== false);
  const feedback = message
    ? `<div class="auth-message error" id="operator-pin-message" role="alert">${escapeHtml(message)}</div>`
    : `<div class="auth-message session-hint" id="operator-pin-message" role="status">Sesija sāksies pēc PIN pārbaudes. PIN netiek saglabāts šajā ierīcē.</div>`;
  return `<main class="auth-page"><section class="auth-card operator-auth-card"><div class="auth-brand"><span class="brand-mark">BT</span><div><h1>Kas šobrīd strādā?</h1><p>${escapeHtml(breweryName || "BrewTracker Pro")}</p></div></div><p class="operator-auth-intro">Izvēlies savu operatora profilu un ievadi PIN, lai atvērtu darba sesiju.</p><form id="operator-unlock-form"><div class="field"><label for="operator-id">Operators</label><select id="operator-id" name="operatorId" required aria-describedby="operator-select-hint" autofocus><option value="">Izvēlies savu profilu</option>${activeOperators.map((operator) => `<option value="${escapeHtml(operator.id)}" ${String(operator.id) === String(selectedOperatorId) ? "selected" : ""}>${escapeHtml(operator.name)}</option>`).join("")}</select><small id="operator-select-hint">Izvēlētais profils tiks parādīts aktīvajā sesijā.</small></div><div class="field"><label for="operator-pin">PIN</label><input id="operator-pin" name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" autocomplete="one-time-code" enterkeyhint="go" required placeholder="4–8 cipari" aria-describedby="operator-pin-hint operator-pin-message"><small id="operator-pin-hint">Ievadi savu 4–8 ciparu PIN. PIN paliek tikai šajā pieteikšanās mēģinājumā.</small></div>${feedback}<button class="primary full operator-submit" type="submit">Pārbaudīt PIN un turpināt</button><button class="text-button auth-logout" type="button" data-auth-logout>Iziet no kopīgā konta</button></form></section></main>`;
}

export function operatorSessionBadge(operatorName) {
  const name = escapeHtml(operatorName || "Operators");
  return `<button class="operator-session-badge" data-action="operators" aria-label="Aktīvais operators: ${name}. Atvērt sesijas pārslēgšanu"><span class="operator-session-indicator" aria-hidden="true"></span><span class="operator-session-copy"><strong>${name}</strong><small>Sesija aktīva</small></span><span class="operator-session-change">Mainīt</span></button>`;
}

export function operatorSwitchMarkup(operatorName) {
  return `<div class="dialog-card operator-session-dialog"><button class="dialog-close" type="button" data-operator-session-close aria-label="Aizvērt">×</button><p class="eyebrow">Operatora sesija</p><h2>Aktīvs: ${escapeHtml(operatorName || "Operators")}</h2><p>Izvēlies citu operatoru tikai pēc pašreizējās sesijas drošas slēgšanas. Pēc tam būs jāievada jaunā operatora PIN.</p><div class="auth-message" data-operator-session-message role="status"></div><div class="dialog-actions"><button class="primary" type="button" data-operator-session-action="switch">Mainīt operatoru</button><button class="secondary" type="button" data-operator-session-action="logout">Iziet no kopīgā konta</button><button class="text-button" type="button" data-operator-session-close>Atcelt</button></div></div>`;
}
