import * as hosts from './hosts.js';
import { $, escape, groupLabel, plural } from './state.js';
import { MOD } from './view.js';

export function openDialog(html, { wide = false, setup } = {}) {
  const dialog = $('#dialog');
  const openerId = document.activeElement?.id;
  dialog.className = wide ? 'wide' : '';
  dialog.innerHTML = html;
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      if (dialog.open) dialog.close();
    };
    dialog.onclose = () => {
      finish(null);
      const focusLost = !document.activeElement || document.activeElement === document.body;
      if (openerId && focusLost) document.getElementById(openerId)?.focus({ preventScroll: true });
    };
    dialog.onclick = (event) => {
      const choice = event.target.closest('[data-value]');
      if (choice) finish(choice.dataset.value);
      if (event.target === dialog) finish(null);
    };
    dialog.showModal();
    setup?.(dialog, finish);
  });
}

export function askGroupName({ title, current = '', withHosts = false, problem }) {
  const hostsField = withHosts
    ? `<label class="field">Hosts à ajouter <span class="meta">(facultatif, une entrée par ligne)</span>
       <textarea id="dialog-hosts" rows="4" spellcheck="false" placeholder="127.0.0.1 client.local&#10;10.0.0.5 client-preprod.fr"></textarea></label>`
    : '';
  return openDialog(`<h2 id="dialog-title">${escape(title)}</h2><form>
    <label class="field">Nom du groupe<input id="dialog-name" value="${escape(current)}" autocomplete="off" spellcheck="false" aria-describedby="dialog-error"></label>
    ${hostsField}<p class="error-text" id="dialog-error" aria-live="polite"></p>
    <div class="actions"><button type="button" data-value="">Annuler</button><button class="primary">Valider</button></div></form>`, {
    setup: (dialog, finish) => {
      const input = dialog.querySelector('#dialog-name');
      dialog.querySelector('form').onsubmit = (event) => {
        event.preventDefault();
        const name = input.value.trim();
        const message = problem(name);
        dialog.querySelector('#dialog-error').textContent = message;
        input.setAttribute('aria-invalid', String(Boolean(message)));
        if (!message) finish({ name, hosts: dialog.querySelector('#dialog-hosts')?.value ?? '' });
      };
      input.select();
    },
  });
}

export function confirmDeleteGroup(group, total) {
  const keep = total ? `<button data-value="keep">Garder ${total > 1 ? `les ${total} entrées` : "l'entrée"} hors groupe</button>` : '';
  const drop = total ? `Supprimer le groupe et ${total > 1 ? `ses ${total} entrées` : 'son entrée'}` : 'Supprimer le groupe';
  return openDialog(`<h2 id="dialog-title">Supprimer le groupe « ${escape(group)} » ?</h2>
    <p>${total ? `Il contient ${plural(total, 'entrée')}.` : 'Il est vide.'} Annulable avec ${MOD} Z.</p>
    <div class="stacked">${keep}<button class="destructive" data-value="drop">${drop}</button><button data-value="">Annuler</button></div>`);
}

export function mergeDialog(names, sizes) {
  const options = names.map((name) => `<button data-value="${escape(name)}">Tout regrouper dans « ${escape(name)} » <span class="meta">(${plural(sizes.get(name) ?? 0, 'entrée')})</span></button>`).join('');
  return openDialog(`<h2 id="dialog-title">Fusionner ${names.map((name) => `« ${escape(name)} »`).join(' et ')}</h2>
    <p>Ces groupes ne diffèrent que par la casse, ce qui prête à confusion. Les entrées sont déplacées dans le groupe choisi, puis l'autre est supprimé.</p>
    <div class="stacked">${options}<button data-value="">Annuler</button></div>`);
}

export function paletteDialog(count, targets) {
  return openDialog(`<h2 id="dialog-title">Déplacer ${plural(count, 'entrée')} vers…</h2>
    <input id="dialog-input" placeholder="Filtrer les groupes" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-label="Filtrer les groupes">
    <ul class="choices" id="palette-list" role="listbox">${targets.map((group, position) => `<li id="palette-${position}" role="option" data-value="${position}">${escape(groupLabel(group))}</li>`).join('')}</ul>`, {
    setup: setupPalette,
  });
}

function setupPalette(dialog, finish) {
  const input = dialog.querySelector('input');
  const options = () => [...dialog.querySelectorAll('li:not([hidden])')];
  const highlight = (option) => {
    dialog.querySelectorAll('li').forEach((item) => item.setAttribute('aria-selected', String(item === option)));
    if (option) input.setAttribute('aria-activedescendant', option.id);
    option?.scrollIntoView({ block: 'nearest' });
  };
  input.oninput = () => {
    dialog.querySelectorAll('li').forEach((item) => { item.hidden = !item.textContent.toLowerCase().includes(input.value.toLowerCase()); });
    highlight(options()[0]);
  };
  input.onkeydown = (event) => {
    const list = options();
    const at = list.findIndex((item) => item.getAttribute('aria-selected') === 'true');
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      highlight(list[Math.min(Math.max(at + (event.key === 'ArrowDown' ? 1 : -1), 0), list.length - 1)]);
    }
    if (event.key === 'Enter' && list[at]) finish(list[at].dataset.value);
  };
  highlight(options()[0]);
  input.focus();
}

export function helpDialog(shortcuts) {
  return openDialog(`<h2 id="dialog-title">Raccourcis clavier</h2><table>${shortcuts.map(([keys, action]) => `<tr><td><kbd>${keys}</kbd></td><td>${action}</td></tr>`).join('')}</table>
    <div class="actions"><button class="primary" data-value="">Fermer</button></div>`, { wide: true });
}

export function diffHtml(before, after) {
  const steps = hosts.diffLines(before, after);
  const changed = new Set(steps.flatMap((step, index) => (step.type === 'same' ? [] : [index - 2, index - 1, index, index + 1, index + 2])));
  if (!steps.some((step) => step.type !== 'same')) return '<p class="empty">Aucune différence.</p>';
  const out = [];
  let last = -1;
  steps.forEach((step, index) => {
    if (!changed.has(index)) return;
    if (last !== -1 && index > last + 1) out.push('<div class="diff-gap" aria-hidden="true">⋯</div>');
    last = index;
    const sign = { add: '+', del: '−', same: ' ' }[step.type];
    out.push(`<div class="diff-line ${step.type}${step.moved ? ' moved' : ''}"><span class="sign" aria-hidden="true">${sign}</span>${escape(step.text) || ' '}${step.moved ? '<span class="moved-tag">déplacée</span>' : ''}</div>`);
  });
  const count = (type) => steps.filter((step) => step.type === type).length;
  const moved = steps.filter((step) => step.moved && step.type === 'add').length;
  return `<p class="diff-summary">${count('add')} ligne(s) ajoutée(s) · ${count('del')} retirée(s)${moved ? ` · dont ${moved} déplacée(s)` : ''}</p><div class="diff">${out.join('')}</div>`;
}

export function diffDialog({ title, before, after, applyLabel }) {
  const apply = applyLabel ? `<button class="primary" data-value="apply">${escape(applyLabel)}</button>` : '';
  return openDialog(`<h2 id="dialog-title">${escape(title)}</h2>${diffHtml(before, after)}
    <div class="actions"><button data-value="">Fermer</button>${apply}</div>`, { wide: true });
}

const backupTime = (path) => Number(path.match(/hosts-(\d+)$/)?.[1] ?? 0);

function formatTime(millis) {
  const date = new Date(millis).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const minutes = Math.round((millis - Date.now()) / 60000);
  const relative = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
  const ago = minutes === 0 ? "à l'instant" : Math.abs(minutes) < 60 ? relative.format(minutes, 'minute')
    : Math.abs(minutes) < 1440 ? relative.format(Math.round(minutes / 60), 'hour') : relative.format(Math.round(minutes / 1440), 'day');
  return { date, ago };
}

export function backupsDialog(paths, read, current) {
  if (paths.length === 0) {
    return openDialog(`<h2 id="dialog-title">Sauvegardes</h2><p>Aucune sauvegarde pour l'instant : une copie du fichier est faite automatiquement avant chaque écriture.</p>
      <div class="actions"><button class="primary" data-value="">Fermer</button></div>`);
  }
  const items = paths.map((path, position) => {
    const { date, ago } = formatTime(backupTime(path));
    return `<li id="backup-${position}" role="option" data-backup="${position}" tabindex="-1">${escape(date)}<span class="meta">${escape(ago)}</span></li>`;
  }).join('');
  return openDialog(`<h2 id="dialog-title">Sauvegardes</h2>
    <p>Une copie est faite avant chaque écriture (30 conservées). Le diff montre ce que la restauration changerait par rapport à votre brouillon actuel.</p>
    <div class="backups"><ul class="choices" role="listbox" aria-label="Sauvegardes" tabindex="0">${items}</ul><div class="backup-preview" id="backup-preview"></div></div>
    <div class="actions"><button data-value="">Fermer</button><button class="primary" id="backup-load" disabled>Charger dans le brouillon</button></div>`, {
    wide: true,
    setup: (dialog, finish) => setupBackups(dialog, finish, { paths, read, current }),
  });
}

function setupBackups(dialog, finish, { paths, read, current }) {
  const list = dialog.querySelector('.choices');
  const load = dialog.querySelector('#backup-load');
  let chosen = null;
  const choose = async (position) => {
    dialog.querySelectorAll('[data-backup]').forEach((item) => item.setAttribute('aria-selected', String(Number(item.dataset.backup) === position)));
    list.setAttribute('aria-activedescendant', `backup-${position}`);
    load.disabled = true;
    const content = await read(paths[position]);
    chosen = { content, label: `restauration de la sauvegarde du ${formatTime(backupTime(paths[position])).date}` };
    dialog.querySelector('#backup-preview').innerHTML = diffHtml(current, content);
    load.disabled = false;
  };
  list.onclick = (event) => {
    const item = event.target.closest('[data-backup]');
    if (item) choose(Number(item.dataset.backup));
  };
  list.onkeydown = (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const at = Number(list.getAttribute('aria-activedescendant')?.split('-')[1] ?? 0);
    choose(Math.min(Math.max(at + (event.key === 'ArrowDown' ? 1 : -1), 0), paths.length - 1));
  };
  load.onclick = () => finish(chosen);
  list.focus();
  choose(0);
}

const DNS_CAUSES = [
  'Le navigateur garde son propre cache DNS : Chrome → <code>chrome://net-internals/#dns</code> « Clear host cache » ; Firefox → <code>about:networking#dns</code> « Vider le cache DNS ».',
  'Firefox avec « DNS via HTTPS » en protection maximale ignore le fichier hosts (Paramètres → Vie privée et sécurité).',
  'Sur macOS, les domaines en <code>.local</code> passent d\'abord par Bonjour (mDNS) : plusieurs secondes d\'attente. Préférez <code>.test</code> ou <code>.localhost</code>.',
  'Une autre ligne active plus haut dans le fichier l\'emporte : le badge ▲ l\'indique.',
  'Le serveur web (vhost, Traefik, nginx…) doit aussi connaître ce nom de domaine.',
];

function verdictHtml({ host, resolved, error, applied, drafted }) {
  const where = (line) => `${line.ip} (${escape(groupLabel(line.group))})`;
  const draftNote = (drafted?.ip ?? null) !== (applied?.ip ?? null)
    ? `<p class="meta">Brouillon non appliqué : après Appliquer, ce host pointera vers ${drafted ? where(drafted) : 'rien (aucune ligne active)'}.</p>`
    : '';
  const [kind, text] = error ? ['bad', `Résolution impossible : ${escape(error)}`]
    : !applied ? ['info', resolved.length ? `Aucune ligne active dans le fichier appliqué : le DNS répond ${escape(resolved.join(', '))}.` : 'Aucune ligne active dans le fichier et aucune réponse DNS.']
      : resolved.includes(applied.ip) ? ['ok', `Le système résout vers ${where(applied)}, conforme au fichier.`]
        : ['bad', `Le système répond ${escape(resolved.join(', ') || 'rien')} alors que le fichier dit ${where(applied)}.`];
  const icon = { ok: '✓', bad: '✗', info: 'ℹ' }[kind];
  return `<div class="verdict ${kind}"><b>${escape(host)}</b><p><span aria-hidden="true">${icon}</span> ${text}</p>${draftNote}</div>`;
}

export function testHostDialog(line, check) {
  return openDialog(`<h2 id="dialog-title">Tester ${escape(line.hosts.join(', '))}</h2><div id="verdicts" aria-live="polite"><p class="meta">Résolution en cours…</p></div>
    <details><summary>Le site ne répond toujours pas ?</summary><ul>${DNS_CAUSES.map((cause) => `<li>${cause}</li>`).join('')}</ul></details>
    <div class="actions"><button class="primary" data-value="">Fermer</button></div>`, {
    wide: true,
    setup: async (dialog) => {
      const results = await Promise.all(line.hosts.map(check));
      dialog.querySelector('#verdicts').innerHTML = results.map(verdictHtml).join('');
    },
  });
}

export function quitDialog(changes) {
  return openDialog(`<h2 id="dialog-title">Quitter sans appliquer ?</h2>
    <p>${plural(changes, 'modification')} ne ${changes > 1 ? 'sont' : 'est'} pas encore écrite${changes > 1 ? 's' : ''} dans le fichier hosts.</p>
    <div class="stacked"><button class="primary" data-value="apply">Appliquer puis quitter</button>
    <button class="destructive" data-value="quit">Quitter sans appliquer</button><button data-value="">Rester</button></div>`);
}
