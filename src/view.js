import * as hosts from './hosts.js';
import { $, draft, escape, groupLabel, isDirty, isNamed, plural, selectedIndexes, snapshot, state } from './state.js';

export const IS_MAC = /Mac/.test(navigator.platform);
export const MOD = IS_MAC ? '⌘' : 'Ctrl';
export const MOVE_KEYS = IS_MAC ? '⌘ Maj M' : 'Ctrl M';

const ISSUE_LABELS = { ip: '⚠ IP invalide', host: '⚠ host invalide' };
const ISSUE_HELP = {
  ip: "Ce n'est ni une IPv4 ni une IPv6 valide.",
  host: 'Nom non conforme : lettres, chiffres, tirets et points uniquement.',
};
const rendered = new WeakMap();

function setHtml(element, html) {
  if (rendered.get(element) === html) return false;
  element.innerHTML = html;
  rendered.set(element, html);
  return true;
}

const needle = () => state.query.trim().toLowerCase();
export const isSearching = () => needle() !== '';
export const matches = (line) => [line.ip, ...line.hosts, line.comment].some((text) => text.toLowerCase().includes(needle()));
const checkedState = (active, total) => (active > 0 && active < total ? 'mixed' : String(total > 0 && active === total));
const viewKey = () => `${state.group}|${state.query}|${state.raw}`;

function highlight(text) {
  const at = isSearching() ? text.toLowerCase().indexOf(needle()) : -1;
  if (at === -1) return escape(text);
  const end = at + needle().length;
  return `${escape(text.slice(0, at))}<mark>${escape(text.slice(at, end))}</mark>${escape(text.slice(end))}`;
}

export function render() {
  if (!state.ready) return;
  const view = snapshot();
  const focusedId = document.activeElement?.id;
  const scroll = $('#list')?.scrollTop ?? 0;
  const sameView = render.viewKey === viewKey();
  ensureGroup(view.lines);
  renderTopbar();
  renderSidebar(view);
  renderHealth(view);
  if (!state.raw) renderMain(view);
  renderSelectionBar(view);
  renderStatus(view);
  renderExternal();
  restore(focusedId, sameView ? scroll : 0);
}

function restore(focusedId, scroll) {
  render.viewKey = viewKey();
  const list = $('#list');
  if (list) list.scrollTop = scroll;
  const editor = $('#edit');
  if (editor) return focusEditor(editor);
  const target = focusedId && document.getElementById(focusedId);
  if (target && document.activeElement !== target) focusAtEnd(target);
  $('.row.cursor')?.scrollIntoView({ block: 'nearest' });
}

function focusEditor(editor) {
  if (document.activeElement === editor) return;
  focusAtEnd(editor);
  editor.closest('.row')?.scrollIntoView({ block: 'nearest' });
}

function focusAtEnd(element) {
  element.focus({ preventScroll: true });
  if (element.setSelectionRange && element.type !== 'search') element.setSelectionRange(element.value.length, element.value.length);
}

function ensureGroup(lines) {
  state.sidebar = [...hosts.groupNames(lines), hosts.UNGROUPED, hosts.SYSTEM];
  if (!state.sidebar.includes(state.group)) state.group = state.sidebar[0];
}

function renderTopbar() {
  const undo = $('#undo');
  const redo = $('#redo');
  undo.disabled = state.cursor === 0;
  redo.disabled = state.cursor >= state.history.length - 1;
  undo.title = undo.disabled ? 'Rien à annuler' : `Annuler : ${state.history[state.cursor].label} (${MOD} Z)`;
  redo.title = redo.disabled ? 'Rien à rétablir' : `Rétablir : ${state.history[state.cursor + 1].label} (${MOD} Maj Z)`;
  $('#raw-toggle').setAttribute('aria-pressed', String(state.raw));
}

function renderSidebar(view) {
  const counts = isSearching() ? resultCounts(view) : null;
  const items = state.sidebar.map((group, position) => groupItem(group, position, view, counts));
  items.splice(hosts.groupNames(view.lines).length, 0, '<li class="separator" role="presentation"></li>');
  setHtml($('#groups'), items.join(''));
}

function resultCounts(view) {
  const counts = new Map();
  hosts.entries(view.lines).filter(matches).forEach((line) => counts.set(line.group, (counts.get(line.group) ?? 0) + 1));
  return counts;
}

function groupFlags(group, members, view) {
  const issuesOf = (line) => view.issues.get(line.index) ?? [];
  return {
    conflict: members.some((line) => issuesOf(line).includes('conflict')),
    warn: members.some((line) => issuesOf(line).some((issue) => issue !== 'conflict')),
    modified: view.isGroupModified(group),
  };
}

function groupItem(group, position, view, counts) {
  const members = view.byGroup.get(group) ?? [];
  const active = members.filter((line) => line.enabled).length;
  const flags = groupFlags(group, members, view);
  const current = group === state.group && !counts;
  const nameMatches = counts && groupLabel(group).toLowerCase().includes(needle());
  const dimmed = counts && !counts.has(group) && !nameMatches;
  const tabStop = counts ? position === 0 : current;
  const count = counts ? counts.get(group) ?? 0 : isNamed(group) ? `${active}/${members.length}` : members.length;
  const status = [`${active} sur ${members.length} actives`, flags.conflict && 'contient un conflit',
    flags.warn && 'contient des avertissements', flags.modified && 'modifié'].filter(Boolean).join(', ');
  const toggle = isNamed(group)
    ? `<button class="switch" role="switch" aria-checked="${checkedState(active, members.length)}" aria-hidden="true" tabindex="-1" data-group-toggle title="Basculer${position < 9 ? ` (Alt ${position + 1})` : ''}"></button>`
    : '<span class="switch-spacer" aria-hidden="true"></span>';
  const rename = isNamed(group) ? '<button class="ghost icon rename" data-rename tabindex="-1" aria-hidden="true" title="Renommer (F2)">✎</button>' : '';
  const marks = [flags.conflict && '<span class="mark-conflict" title="Conflit">▲</span>',
    flags.warn && '<span class="mark-warn" title="Doublon ou valeur invalide">⚠</span>',
    flags.modified && '<span class="mark-modified" title="Modifié, non appliqué">●</span>'].filter(Boolean).join('');
  const classes = ['group', current && 'current', dimmed && 'dimmed', nameMatches && 'name-match', group === hosts.SYSTEM && 'locked'].filter(Boolean).join(' ');
  return `<li id="group-${position}" class="${classes}" data-position="${position}" role="option" aria-selected="${current}" tabindex="${tabStop ? 0 : -1}" aria-label="${escape(groupLabel(group))}, ${status}">
    ${toggle}<span class="name">${highlight(groupLabel(group))}${group === hosts.SYSTEM ? ' <span aria-hidden="true">🔒</span>' : ''}</span>${rename}
    <span class="marks" aria-hidden="true">${marks}</span><span class="count" aria-hidden="true">${count}</span></li>`;
}

function renderHealth(view) {
  const duplicates = [...view.redundant.values()].reduce((sum, extra) => sum + extra.length, 0);
  const items = [];
  if (duplicates) items.push(`<li><span class="mark-warn" aria-hidden="true">⚠</span> ${plural(duplicates, 'doublon')} <button class="link" data-health="dedupe">Nettoyer</button></li>`);
  if (view.conflicts.length) items.push(`<li><span class="mark-conflict" aria-hidden="true">▲</span> ${plural(view.conflicts.length, 'host')} en conflit <button class="link" data-health="conflicts">Voir</button></li>`);
  view.clashes.forEach((names, at) => items.push(`<li><span class="mark-warn" aria-hidden="true">Aa</span> ${names.map(escape).join(' / ')} <button class="link" data-health="merge" data-clash="${at}">Fusionner</button></li>`));
  setHtml($('#health'), items.length ? `<h2>À vérifier</h2><ul>${items.join('')}</ul>` : '');
}

function renderMain(view) {
  if (isSearching()) {
    const body = searchBody(view);
    setHtml($('#view'), searchHead() + body);
    return;
  }
  const body = groupBody(view);
  const quickAdd = state.group === hosts.SYSTEM ? '' : quickAddHtml(view);
  setHtml($('#view'), groupHead(view) + quickAdd + body);
}

function applyRefocus() {
  if (state.refocusAt === null) return;
  if (state.refocusAt >= 0 && state.visible.length) state.focused = state.visible[Math.min(state.refocusAt, state.visible.length - 1)];
  state.refocusAt = null;
}

function listHtml(chunks, empty) {
  const shown = chunks.slice(0, state.limit);
  const more = chunks.length - shown.length;
  const active = state.focused !== null ? ` aria-activedescendant="row-${state.focused}"` : '';
  const button = more > 0 ? `<button class="more" data-action="more">Afficher ${plural(more, 'ligne')} de plus</button>` : '';
  return `<div class="list" id="list" role="listbox" tabindex="0" aria-multiselectable="true" aria-label="Entrées"${active}>${shown.join('') || empty}${button}</div>`;
}

function groupBody(view) {
  const rows = view.byGroup.get(state.group) ?? [];
  state.visible = rows.map((line) => line.index);
  applyRefocus();
  const empty = {
    [hosts.SYSTEM]: '<p class="empty">Aucune entrée système.</p>',
    [hosts.UNGROUPED]: '<p class="empty">Aucune entrée hors groupe.</p>',
  }[state.group] ?? '<p class="empty">Groupe vide : tapez une entrée dans le champ ci-dessus, ou glissez-en depuis un autre groupe.</p>';
  return listHtml(rows.map((line) => rowHtml(line, view)), empty);
}

function groupHead(view) {
  const rows = view.byGroup.get(state.group) ?? [];
  const active = rows.filter((line) => line.enabled).length;
  const meta = {
    [hosts.SYSTEM]: `Entrées système en lecture seule · modifiables en vue brute (${MOD} E)`,
    [hosts.UNGROUPED]: `${plural(rows.length, 'entrée')} hors de tout groupe`,
  }[state.group] ?? `${plural(rows.length, 'entrée')} · ${plural(active, 'active')}`;
  const toggle = isNamed(state.group) && rows.length
    ? `<button class="switch" role="switch" aria-checked="${checkedState(active, rows.length)}" data-action="toggle-group" aria-label="${active === rows.length ? 'Désactiver' : 'Activer'} tout le groupe" title="Basculer tout le groupe"></button>`
    : '';
  const actions = isNamed(state.group)
    ? '<button class="ghost" data-action="rename" title="F2">Renommer</button><button class="ghost danger" data-action="delete-group">Supprimer</button>'
    : '';
  return `<div class="main-head">${toggle}<h1>${escape(groupLabel(state.group))}</h1><span class="meta">${meta}</span>${actions}</div>`;
}

function searchHead() {
  const named = state.sidebar.filter((group) => isNamed(group) && group.toLowerCase().includes(needle()));
  const chips = named.map((group) => `<button class="chip" data-goto="${state.sidebar.indexOf(group)}">${highlight(group)}</button>`).join('');
  return `<div class="main-head"><h1>Résultats</h1><span class="meta">${plural(state.visible.length, 'entrée')} · Échap pour revenir</span></div>
    ${chips ? `<div class="group-chips"><span class="meta">Groupes :</span>${chips}</div>` : ''}`;
}

function searchBody(view) {
  const found = hosts.entries(view.lines).filter(matches);
  const sections = state.sidebar.map((group, position) => ({ group, position, rows: found.filter((line) => line.group === group) }))
    .filter((section) => section.rows.length);
  state.visible = sections.flatMap((section) => section.rows.map((line) => line.index));
  applyRefocus();
  const chunks = sections.flatMap((section) => [resultHeader(section, view), ...section.rows.map((line) => rowHtml(line, view))]);
  return listHtml(chunks, searchEmptyHtml());
}

function resultHeader({ group, position, rows }, view) {
  const all = view.byGroup.get(group) ?? [];
  const active = all.filter((line) => line.enabled).length;
  const toggle = isNamed(group)
    ? `<button class="switch" role="switch" aria-checked="${checkedState(active, all.length)}" data-group-toggle="${position}" aria-label="Basculer ${escape(group)}"></button>`
    : '';
  return `<h3 class="result-head">${toggle}<button class="link" data-goto="${position}" title="Ouvrir le groupe">${escape(groupLabel(group))}</button><span class="meta">${plural(rows.length, 'résultat')}</span></h3>`;
}

export function searchTarget() {
  return state.group === hosts.SYSTEM ? hosts.UNGROUPED : state.group;
}

function searchEmptyHtml() {
  const [entry] = hosts.parseInput(state.query.trim());
  const offer = entry && entry.hosts.every(hosts.isValidHost)
    ? `<br><kbd>Entrée</kbd> pour ajouter <code>${escape(`${entry.ip} ${entry.hosts.join(' ')}`)}</code> à <b>${escape(groupLabel(searchTarget()))}</b>`
    : '';
  return `<p class="empty">Aucune entrée ne contient « ${escape(state.query.trim())} ».${offer}</p>`;
}

function rowLabel(line, issues, modified) {
  const notes = { conflict: 'conflit', duplicate: 'doublon', ip: 'IP invalide', host: 'host invalide' };
  return [`${line.ip} ${line.hosts.join(' ')}`, line.enabled ? 'active' : 'désactivée', ...issues.map((issue) => notes[issue]), modified && 'modifiée']
    .filter(Boolean).join(', ');
}

function elsewhereHtml(line, view) {
  if (isSearching()) return '';
  const others = new Set(line.hosts.flatMap((host) => [...(view.homes.get(host.toLowerCase()) ?? [])]));
  others.delete(line.group);
  if (others.size === 0) return '';
  const names = [...others].map(groupLabel);
  return `<span class="elsewhere" title="${escape(`Aussi présent dans : ${names.join(', ')}`)}">aussi dans ${escape(names.slice(0, 2).join(', '))}${names.length > 2 ? '…' : ''}</span>`;
}

function conflictBadge(line, view) {
  const host = line.hosts.find((name) => view.conflicts.includes(name.toLowerCase()));
  const winner = view.winners.get(host.toLowerCase());
  const wins = winner === line;
  const explanation = wins
    ? `D'autres lignes actives donnent une autre IP à ${host}. Celle-ci l'emporte : c'est la première ligne active du fichier.`
    : `Ignorée pour ${host} : la ligne ${winner.ip} de « ${groupLabel(winner.group)} » passe avant.`;
  return `<button class="badge conflict" data-issue="conflict" tabindex="-1" title="${escape(`${explanation} Cliquer : garder celle-ci et désactiver les autres.`)}"><span class="state">▲ ${wins ? 'gagne' : 'masquée'}</span><span class="verb">Garder celle-ci</span></button>`;
}

function duplicateBadge(line, view) {
  const extra = view.redundant.get(line.index);
  const action = extra.length === line.hosts.length ? 'supprimer cette ligne' : `retirer ${extra.join(', ')} de cette ligne`;
  return `<button class="badge duplicate" data-issue="duplicate" tabindex="-1" title="${escape(`${extra.join(', ')} : même IP et même host déjà présents sur une autre ligne. Cliquer : ${action}.`)}"><span class="state">⚠ doublon</span><span class="verb">Retirer</span></button>`;
}

function badgeHtml(issue, line, view) {
  if (issue === 'conflict') return conflictBadge(line, view);
  if (issue === 'duplicate') return duplicateBadge(line, view);
  return `<span class="badge warn" title="${escape(ISSUE_HELP[issue])}">${ISSUE_LABELS[issue]}</span>`;
}

function editRowHtml(line) {
  const text = `${line.ip} ${line.hosts.join(' ')}${line.comment ? ` # ${line.comment}` : ''}`;
  return `<div id="row-${line.index}" class="row selected editing" data-index="${line.index}" role="option" aria-selected="true">
    <input class="edit" id="edit" value="${escape(text)}" spellcheck="false" aria-label="Modifier l'entrée : Entrée valide, Échap annule, champ vide supprime">
    <span class="edit-hint" aria-hidden="true"><kbd>Entrée</kbd> valider · <kbd>Échap</kbd> annuler · vide = supprimer</span></div>`;
}

function rowHtml(line, view) {
  if (state.editing === line.index) return editRowHtml(line);
  const issues = view.issues.get(line.index) ?? [];
  const modified = view.isModified(line);
  const locked = line.group === hosts.SYSTEM;
  const selected = state.selection.has(line.index);
  const classes = ['row', !line.enabled && 'disabled', selected && 'selected', state.focused === line.index && 'cursor',
    modified && 'modified', state.flash.has(line.index) && 'flash'].filter(Boolean).join(' ');
  const hostsHtml = line.hosts.map((host) => `<span class="host${hosts.isValidHost(host) ? '' : ' invalid'}" title="${escape(host)}">${highlight(host)}</span>`).join('');
  return `<div id="row-${line.index}" class="${classes}" data-index="${line.index}" role="option" aria-selected="${selected}" aria-label="${escape(rowLabel(line, issues, modified))}" draggable="${!locked}">
    <span class="grip" aria-hidden="true">${locked ? '' : '⋮⋮'}</span>
    <button class="switch" role="switch" aria-checked="${line.enabled}" aria-hidden="true" tabindex="-1" data-toggle ${locked ? 'disabled' : ''} title="${line.enabled ? 'Désactiver' : 'Activer'} (Espace)"></button>
    <span class="ip${hosts.isValidIp(line.ip) ? '' : ' invalid'}">${highlight(line.ip)}</span>
    <span class="hosts">${hostsHtml}${elsewhereHtml(line, view)}</span>
    ${line.comment ? `<span class="comment" title="${escape(line.comment)}"># ${highlight(line.comment)}</span>` : ''}
    <span class="issues">${issues.map((issue) => badgeHtml(issue, line, view)).join('')}</span></div>`;
}

function quickAddHtml(view) {
  return `<div class="quick-add"><textarea id="quick-add" rows="1" spellcheck="false" placeholder="+ Ajouter : 127.0.0.1 site.local api.site.local" aria-label="Ajout rapide dans ${escape(groupLabel(state.group))}" aria-describedby="quick-hint">${escape(state.quickAdd)}</textarea>
    <div class="hint" id="quick-hint">${quickAddHint(view)}</div></div>`;
}

function previewNotes(entry, view) {
  const notes = [];
  if (!hosts.isValidIp(entry.ip)) notes.push('<span class="badge warn">⚠ IP invalide</span>');
  if (!entry.hosts.every(hosts.isValidHost)) notes.push('<span class="badge warn">⚠ host invalide</span>');
  for (const host of entry.hosts) {
    const twin = hosts.entries(view.lines).find((line) => line.ip === entry.ip && line.hosts.some((name) => name.toLowerCase() === host.toLowerCase()));
    const winner = view.winners.get(host.toLowerCase());
    if (twin) notes.push(`<span class="badge warn">⚠ ${escape(host)} déjà dans ${escape(groupLabel(twin.group))}</span>`);
    if (!twin && entry.enabled && winner && winner.ip !== entry.ip) notes.push(`<span class="badge conflict">▲ ${escape(host)} déjà actif vers ${escape(winner.ip)} (${escape(groupLabel(winner.group))})</span>`);
  }
  return notes.join(' ');
}

export function quickAddHint(view = snapshot()) {
  if (!state.quickAdd.trim()) return 'Sans IP : 127.0.0.1 · collez plusieurs lignes d\'un coup · <kbd>Entrée</kbd> ajoute, <kbd>Maj Entrée</kbd> va à la ligne';
  const parsed = hosts.parseInput(state.quickAdd);
  if (parsed.length === 0) return 'Rien à ajouter : il faut au moins un nom de host.';
  const ignored = state.quickAdd.split(/\r?\n/).filter((row) => row.trim()).length - parsed.length;
  const items = parsed.slice(0, 6).map((entry) => `<li><code>${escape(`${entry.enabled ? '' : '#'}${entry.ip} ${entry.hosts.join(' ')}`)}</code> ${previewNotes(entry, view)}</li>`).join('');
  const more = parsed.length > 6 ? `<li class="meta">… et ${parsed.length - 6} de plus</li>` : '';
  const skipped = ignored > 0 ? ` · ${plural(ignored, 'ligne ignorée')} (commentaire ou sans host)` : '';
  return `<kbd>Entrée</kbd> ajoute ${plural(parsed.length, 'entrée')} à <b>${escape(groupLabel(state.group))}</b>${skipped}<ul class="preview">${items}${more}</ul>`;
}

function contextualButtons(indexes, view) {
  const issues = indexes.length === 1 ? view.issues.get(indexes[0]) ?? [] : [];
  return [
    issues.includes('conflict') && '<button data-action="keep-this" title="Désactiver les autres lignes de ce host">▲ <span class="label">Garder celle-ci</span></button>',
    issues.includes('duplicate') && '<button data-action="drop-duplicate" title="Retirer les hosts en double de cette ligne">⚠ <span class="label">Retirer le doublon</span></button>',
  ].filter(Boolean).join('');
}

function renderSelectionBar(view) {
  const bar = $('#selection-bar');
  const indexes = state.editing === null && !state.raw ? selectedIndexes() : [];
  if (indexes.length === 0) {
    bar.hidden = true;
    return setHtml(bar, '');
  }
  bar.classList.toggle('appear', bar.hidden);
  bar.hidden = false;
  const count = indexes.length;
  setHtml(bar, `<span class="count">${plural(count, 'entrée sélectionnée')}</span>${contextualButtons(indexes, view)}
    <button data-action="move" title="Déplacer vers un groupe (${MOVE_KEYS})">⇄ <span class="label">Déplacer</span></button>
    <button data-action="toggle-selection" title="Activer / désactiver (Espace)">⏻ <span class="label">Activer / désactiver</span></button>
    ${count === 1 ? `<button data-action="test-host" title="Vérifier ce que le système résout (${MOD} T)">⌕ <span class="label">Tester</span></button>` : ''}
    <button class="danger" data-action="delete-selection" title="Supprimer (Suppr)">✕ <span class="label">Supprimer</span></button>
    <button class="ghost icon" data-action="clear-selection" aria-label="Désélectionner" title="Désélectionner (Échap)">⨯</button>`);
}

function renderStatus(view) {
  const bar = $('#status');
  bar.hidden = !isDirty() && !state.error;
  bar.className = state.error ? 'error' : '';
  if (bar.hidden) return setHtml(bar, '');
  const changes = Math.max(view.changes, 1);
  const conflicts = view.conflicts.length ? ` · ${plural(view.conflicts.length, 'host')} en conflit` : '';
  const summary = state.error
    ? `<span role="alert">${escape(state.error)}</span>`
    : `<span class="dot" aria-hidden="true">●</span> ${plural(changes, 'modification')} non appliquée${changes > 1 ? 's' : ''}${conflicts}`;
  const actions = isDirty()
    ? `<button class="ghost" data-action="diff" title="${MOD} Maj D">Voir les changements</button>
       <button class="ghost" data-action="discard">Tout annuler</button>
       <button class="primary" data-action="apply" ${state.applying ? 'disabled' : ''}>${state.applying ? 'Écriture…' : state.error ? 'Réessayer' : 'Appliquer'} <kbd>${MOD} S</kbd></button>`
    : '<button class="ghost" data-action="dismiss-error">Fermer</button>';
  setHtml(bar, `<span class="summary">${summary}</span>${actions}`);
}

function renderExternal() {
  $('#external').hidden = state.external === null;
}

export function paint() {
  rendered.delete($('#view'));
  document.querySelectorAll('#list .row[data-index]').forEach((row) => {
    const index = Number(row.dataset.index);
    row.classList.toggle('selected', state.selection.has(index));
    row.setAttribute('aria-selected', String(state.selection.has(index)));
    row.classList.toggle('cursor', state.focused === index);
  });
  if (state.focused !== null) $('#list')?.setAttribute('aria-activedescendant', `row-${state.focused}`);
  renderSelectionBar(snapshot());
  $('.row.cursor')?.scrollIntoView({ block: 'nearest' });
}

export function renderRaw() {
  setHtml($('#view'), `<div class="main-head"><h1>Fichier brut</h1><span class="meta">${escape(state.path)} · éditable · relu en quittant cette vue (${MOD} E)</span></div>
    <div class="raw-editor"><pre class="raw-gutter" id="raw-gutter" aria-hidden="true"></pre>
    <div class="raw-stack"><pre class="raw-highlight" id="raw-highlight" aria-hidden="true"></pre>
    <textarea id="raw" class="raw" wrap="off" spellcheck="false" aria-label="Contenu du fichier hosts"></textarea></div></div>`);
  $('#raw').value = draft();
  paintRaw();
  renderSelectionBar(snapshot());
}

function highlightRawLine(line) {
  const trimmed = line.trim();
  if (/^#+\s*(FIN GROUPE|GROUPE)\s+\S/i.test(trimmed)) return `<span class="tok-marker">${escape(line)}</span>`;
  if (trimmed === '' || trimmed.startsWith('#')) return `<span class="tok-comment">${escape(line)}</span>`;
  const ip = trimmed.split(/\s+/)[0];
  const at = line.indexOf(ip);
  return `${escape(line.slice(0, at))}<span class="${hosts.isValidIp(ip) ? 'tok-ip' : 'tok-invalid'}">${escape(ip)}</span>${escape(line.slice(at + ip.length))}`;
}

export function paintRaw() {
  const lines = $('#raw').value.split('\n');
  $('#raw-gutter').textContent = lines.map((_, index) => index + 1).join('\n');
  $('#raw-highlight').innerHTML = `${lines.map(highlightRawLine).join('\n')}\n`;
  syncRawScroll();
}

export function syncRawScroll() {
  const raw = $('#raw');
  $('#raw-highlight').scrollTop = raw.scrollTop;
  $('#raw-highlight').scrollLeft = raw.scrollLeft;
  $('#raw-gutter').scrollTop = raw.scrollTop;
}

export function renderLoadError(message) {
  $('#groups').innerHTML = '';
  $('#status').hidden = true;
  $('#view').innerHTML = `<div class="load-error" role="alert"><h1>Impossible d'ouvrir le fichier hosts</h1><p>${escape(message)}</p>
    <p class="meta">Rien n'a été modifié. L'édition reste bloquée tant que le fichier n'a pas pu être lu, pour ne jamais l'écraser par erreur.</p>
    <button class="primary" data-action="retry-load">Réessayer</button></div>`;
}

export function toast(message, actionLabel, action) {
  const box = $('#toast');
  box.innerHTML = `<span>${escape(message)}</span>${actionLabel ? `<button>${escape(actionLabel)}</button>` : ''}`;
  box.classList.add('show');
  box.querySelector('button')?.addEventListener('click', () => {
    box.classList.remove('show');
    action();
  });
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), actionLabel ? 8000 : 4000);
}
