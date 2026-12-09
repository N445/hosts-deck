import * as hosts from './hosts.js';
import { invoke } from './api.js';
import {
  $, clearSelection, commit, currentLines, draft, groupLabel, isDirty, isNamed, mutate, plural,
  resetHistory, selectedIndexes, snapshot, state, travel,
} from './state.js';
import { isSearching, MOD, paint, paintRaw, render, renderLoadError, renderRaw, searchTarget, toast } from './view.js';
import {
  askGroupName, backupsDialog, confirmDeleteGroup, diffDialog, helpDialog, mergeDialog, paletteDialog, quitDialog, testHostDialog,
} from './dialogs.js';
import { SHORTCUTS } from './keyboard.js';

const LATE_UNDO = `D'autres modifications ont suivi : utilisez ${MOD} Z pour remonter l'historique.`;

export async function boot() {
  try {
    const file = await invoke('read_hosts');
    state.path = file.path;
    state.disk = file.content;
    resetHistory(file.content);
    state.ready = true;
    render();
  } catch (error) {
    state.ready = false;
    renderLoadError(String(error));
  }
}

export function undo() {
  const label = travel(-1);
  if (label) toast(`Annulé : ${label}`, 'Rétablir', redo);
}

export function redo() {
  const label = travel(1);
  if (label) toast(`Rétabli : ${label}`);
}

function offerUndo(message) {
  const mark = state.cursor;
  toast(message, 'Annuler', () => (state.cursor === mark ? undo() : toast(LATE_UNDO)));
}

function internalConflicts(group) {
  const view = snapshot();
  const members = (view.byGroup.get(group) ?? []).filter((line) => line.enabled);
  return view.conflicts.filter((host) => new Set(members.filter((line) => line.hosts.some((name) => name.toLowerCase() === host)).map((line) => line.ip)).size > 1);
}

function describeInternal(conflicts) {
  const winner = snapshot().winners.get(conflicts[0]);
  const others = conflicts.length > 1 ? ` (et ${conflicts.length - 1} autre${conflicts.length > 2 ? 's' : ''})` : '';
  return `${conflicts[0]} a plusieurs IP actives dans ce groupe : ${winner.ip} l'emporte${others}`;
}

function announceRivals(rivals, internal = []) {
  const note = internal.length ? ` · ⚠ ${describeInternal(internal)}` : '';
  if (rivals.length === 0) return note && toast(note.slice(3));
  const indexes = rivals.map((line) => line.index);
  const mark = state.cursor;
  const where = [...new Set(rivals.map((line) => groupLabel(line.group)))].join(', ');
  toast(`${plural(rivals.length, 'entrée concurrente désactivée')} dans ${where}${note}`, 'Réactiver', () => {
    if (state.cursor !== mark) return toast(LATE_UNDO);
    mutate('réactivation des entrées concurrentes', (lines) => { hosts.enableEntries(lines, indexes); });
  });
}

export function toggleGroup(group) {
  flushEdit();
  const lines = currentLines();
  const { active, total } = hosts.groupState(lines, group);
  if (total === 0) return toast(`« ${group} » est vide : rien à activer.`);
  const enabling = active < total;
  const rivals = hosts.setGroupEnabled(lines, group, enabling);
  commit(hosts.serialize(lines), `${enabling ? 'activation' : 'désactivation'} de ${groupLabel(group)}`);
  announceRivals(rivals, enabling ? internalConflicts(group) : []);
}

export function toggleSelection(indexes = selectedIndexes()) {
  if (indexes.length === 0) return;
  let rivals = [];
  mutate(`bascule de ${plural(indexes.length, 'entrée')}`, (lines) => { rivals = hosts.toggleEntries(lines, indexes); });
  announceRivals(rivals);
}

export function deleteSelection() {
  const indexes = selectedIndexes();
  if (indexes.length === 0) return;
  mutate(`suppression de ${plural(indexes.length, 'entrée')}`, (lines) => hosts.removeLines(lines, indexes));
  offerUndo(plural(indexes.length, 'entrée supprimée'));
}

function addEntries(group, parsed) {
  let at = 0;
  mutate(`ajout de ${plural(parsed.length, 'entrée')}`, (lines) => { at = hosts.insertEntries(lines, group, parsed); });
  const added = parsed.map((_, offset) => at + offset);
  state.selection = new Set(added);
  state.focused = added[0];
  state.flash = new Set(added);
  render();
  setTimeout(() => { state.flash = new Set(); }, 1500);
  offerUndo(`${plural(parsed.length, 'entrée ajoutée')} à ${groupLabel(group)}`);
}

export function addFromQuickAdd() {
  const parsed = hosts.parseInput(state.quickAdd);
  if (parsed.length === 0) return;
  state.quickAdd = '';
  addEntries(state.group, parsed);
}

export function addFromSearch() {
  const parsed = hosts.parseInput(state.query.trim());
  if (parsed.length === 0 || !parsed[0].hosts.every(hosts.isValidHost)) return;
  const group = searchTarget();
  clearSearch(false);
  state.group = group;
  addEntries(group, parsed);
}

export function finishEdit(text) {
  const index = state.editing;
  if (index === null) return false;
  state.editing = null;
  const removed = hosts.parseInput(text).length === 0;
  mutate(removed ? 'suppression d\'une entrée' : 'modification d\'une entrée', (lines) => hosts.editEntry(lines, index, text));
  if (removed) offerUndo('Entrée supprimée (champ vidé)');
  return removed;
}

export function flushEdit() {
  const editor = $('#edit');
  if (editor && state.editing !== null) finishEdit(editor.value);
}

export function cancelEdit() {
  state.editing = null;
  render();
  $('#list')?.focus({ preventScroll: true });
}

export function commitEditAndMove(value, step) {
  const position = state.visible.indexOf(state.editing);
  const removed = finishEdit(value);
  const target = state.visible[removed ? position + Math.min(step, 0) : position + step];
  if (step !== 0 && target !== undefined) return startEdit(target);
  $('#list')?.focus({ preventScroll: true });
}

export function startEdit(index = state.focused) {
  if (index === null || snapshot().lines[index]?.group === hosts.SYSTEM) return;
  state.focused = index;
  state.selection = new Set([index]);
  state.editing = index;
  render();
}

export function duplicateFocused() {
  const index = state.focused;
  if (index === null || snapshot().lines[index]?.group === hosts.SYSTEM) return;
  mutate('duplication d\'une entrée', (lines) => { hosts.duplicateEntry(lines, index); });
  startEdit(index + 1);
}

export function shiftFocused(step) {
  const index = state.focused;
  if (index === null || snapshot().lines[index]?.group === hosts.SYSTEM) return;
  let moved = null;
  mutate('réorganisation', (lines) => { moved = hosts.shiftEntry(lines, index, step); });
  if (moved === null) return;
  state.focused = moved;
  state.selection = new Set([moved]);
  render();
}

function setFocus(index, extend) {
  state.focused = index;
  if (!extend) state.selection = new Set();
  state.selection.add(index);
  if (document.getElementById(`row-${index}`)) return paint();
  state.limit = Math.max(state.limit, state.visible.indexOf(index) + 100);
  render();
}

export function moveFocus(step, extend = false) {
  if (state.visible.length === 0) return;
  const position = state.visible.indexOf(state.focused);
  const start = position === -1 ? (step > 0 ? -1 : state.visible.length) : position;
  setFocus(state.visible[Math.min(Math.max(start + step, 0), state.visible.length - 1)], extend);
}

export function selectRow(index, event) {
  const additive = event.ctrlKey || event.metaKey;
  if (event.shiftKey && state.focused !== null) {
    const [from, to] = [state.visible.indexOf(state.focused), state.visible.indexOf(index)].sort((left, right) => left - right);
    state.visible.slice(from, to + 1).forEach((visible) => state.selection.add(visible));
  }
  if (additive && state.selection.has(index)) state.selection.delete(index);
  else if (additive) state.selection.add(index);
  if (!event.shiftKey && !additive) state.selection = new Set([index]);
  state.focused = index;
  paint();
  $('#list')?.focus({ preventScroll: true });
}

export function selectAll() {
  state.selection = new Set(state.visible);
  paint();
}

export function clearSelectionAndPaint() {
  state.selection = new Set();
  state.focused = null;
  paint();
}

export function goToGroup(group, focusIndex = null) {
  if (group === undefined) return;
  flushEdit();
  leaveRaw();
  state.group = group;
  state.query = '';
  $('#search').value = '';
  state.limit = 500;
  clearSelection();
  if (focusIndex !== null) {
    state.focused = focusIndex;
    state.selection = new Set([focusIndex]);
  }
  render();
}

export function focusList() {
  const list = $('#list');
  if (!list) return;
  if (state.focused === null && state.visible.length) setFocus(state.visible[0], false);
  list.focus({ preventScroll: true });
}

export function focusQuickAdd() {
  if (isSearching() || state.raw || state.group === hosts.SYSTEM) goToGroup(searchTarget());
  $('#quick-add')?.focus();
}

function nameProblem(name, current = null) {
  if (!name) return 'Le nom est obligatoire.';
  if (/[#\r\n]/.test(name)) return 'Le nom ne peut pas contenir « # ».';
  const clash = hosts.groupNames(snapshot().lines).find((group) => group.toLowerCase() === name.toLowerCase() && group !== current);
  return clash ? `« ${clash} » existe déjà (la casse ne compte pas).` : '';
}

export async function newGroup(moving = selectedIndexes()) {
  flushEdit();
  const title = moving.length ? `Nouveau groupe avec ${plural(moving.length, 'entrée')}` : 'Nouveau groupe';
  const answer = await askGroupName({ title, withHosts: true, problem: (name) => nameProblem(name) });
  if (!answer) return;
  const parsed = hosts.parseInput(answer.hosts);
  mutate(`création du groupe ${answer.name}`, (lines) => {
    hosts.createGroup(lines, answer.name);
    const withGroup = hosts.parse(hosts.serialize(lines));
    const moved = moving.length ? hosts.moveEntries(withGroup, moving, answer.name) : withGroup;
    if (parsed.length) hosts.insertEntries(moved, answer.name, parsed);
    return moved;
  });
  goToGroup(answer.name);
  focusQuickAdd();
}

export async function renameGroup(group = state.group) {
  if (!isNamed(group)) return;
  flushEdit();
  const answer = await askGroupName({ title: `Renommer « ${group} »`, current: group, problem: (name) => nameProblem(name, group) });
  if (!answer || answer.name === group) return;
  mutate(`renommage ${group} → ${answer.name}`, (lines) => { hosts.renameGroup(lines, group, answer.name); });
  if (state.group === group) goToGroup(answer.name);
}

export async function deleteGroup(group = state.group) {
  if (!isNamed(group)) return;
  flushEdit();
  const { total } = hosts.groupState(snapshot().lines, group);
  const choice = await confirmDeleteGroup(group, total);
  if (!choice) return;
  mutate(`suppression du groupe ${group}`, (lines) => hosts.deleteGroup(lines, group, choice === 'keep'));
  offerUndo(`Groupe « ${group} » supprimé`);
}

export async function mergeClash(position) {
  const view = snapshot();
  const names = view.clashes[position];
  if (!names) return;
  const sizes = new Map(names.map((name) => [name, (view.byGroup.get(name) ?? []).length]));
  const target = await mergeDialog(names, sizes);
  if (!target) return;
  mutate(`fusion dans ${target}`, (lines) => names.filter((name) => name !== target)
    .reduce((merged, from) => hosts.mergeGroup(hosts.parse(hosts.serialize(merged)), from, target), lines));
  goToGroup(target);
  offerUndo(`Groupes fusionnés dans « ${target} »`);
}

export async function moveSelection() {
  flushEdit();
  const indexes = selectedIndexes();
  if (indexes.length === 0) return toast('Sélectionnez d\'abord des entrées à déplacer.');
  const targets = state.sidebar.filter((group) => group !== hosts.SYSTEM);
  const choice = await paletteDialog(indexes.length, targets);
  if (choice === null || choice === '') return;
  moveTo(indexes, targets[Number(choice)]);
}

export function moveTo(indexes, group) {
  const { lines } = snapshot();
  if (indexes.every((index) => lines[index].group === group)) return;
  clearSelection();
  mutate(`déplacement vers ${groupLabel(group)}`, (current) => hosts.moveEntries(current, indexes, group));
  offerUndo(`${plural(indexes.length, 'entrée déplacée')} vers ${groupLabel(group)}`);
}

export function resolveConflict(index) {
  let rivals = [];
  mutate('résolution d\'un conflit', (lines) => { rivals = hosts.disableRivals(lines, [lines[index]]); });
  announceRivals(rivals);
}

export function dropDuplicate(index) {
  mutate('retrait d\'un doublon', (lines) => hosts.removeRedundantHosts(lines, [index]));
  offerUndo('Doublon retiré');
}

export function dedupeAll() {
  const count = [...snapshot().redundant.values()].reduce((sum, extra) => sum + extra.length, 0);
  mutate('nettoyage des doublons', (lines) => hosts.removeRedundantHosts(lines));
  offerUndo(`${plural(count, 'doublon retiré')} · vérifiez puis Appliquer`);
}

export function showConflicts() {
  const [first, ...rest] = snapshot().conflicts;
  if (!first) return;
  search(first);
  if (rest.length) toast(`Autres hosts en conflit : ${rest.slice(0, 3).join(', ')}${rest.length > 3 ? '…' : ''}`);
}

export async function apply(expected = state.disk) {
  flushEdit();
  leaveRaw();
  if (!state.ready || !isDirty() || state.applying) return;
  if (!draft().trim()) {
    state.error = 'Le fichier serait vide : écriture refusée.';
    return render();
  }
  state.applying = true;
  state.error = null;
  render();
  const content = draft();
  const previous = state.disk;
  const outcome = await invoke('apply_hosts', { content, expected }).catch((error) => ({ kind: 'Failed', detail: String(error) }));
  state.applying = false;
  await handleOutcome(outcome, content, previous);
  render();
}

async function handleOutcome(outcome, content, previous) {
  if (outcome.kind === 'Applied') {
    state.disk = content;
    state.external = null;
    offerRevert(previous);
  }
  if (outcome.kind === 'Cancelled') state.error = 'Mot de passe annulé : rien n\'a été écrit, votre brouillon est conservé.';
  if (outcome.kind === 'Failed') state.error = `Écriture impossible : ${outcome.detail}`;
  if (outcome.kind === 'ExternallyModified') await checkDisk();
}

function offerRevert(previous) {
  const mark = state.cursor;
  toast('Appliqué · cache DNS vidé (le navigateur peut garder le sien)', 'Revenir en arrière', () => {
    if (state.cursor !== mark || isDirty()) return toast(LATE_UNDO);
    commit(previous, 'retour à la version précédente du fichier');
    apply();
  });
}

export async function checkDisk() {
  if (!state.ready || state.applying) return;
  const file = await invoke('read_hosts').catch(() => null);
  if (!file) return;
  if (file.content === state.disk) {
    state.external = null;
    return render();
  }
  if (!isDirty() && state.editing === null) {
    state.disk = file.content;
    commit(file.content, 'rechargement du fichier modifié ailleurs');
    return toast('Fichier hosts rechargé : il a été modifié en dehors de l\'app');
  }
  state.external = file.content;
  render();
}

export function reloadFromDisk() {
  const text = state.external;
  state.external = null;
  state.disk = text;
  commit(text, 'rechargement du fichier modifié ailleurs');
}

export function overwriteDisk() {
  const expected = state.external;
  state.external = null;
  apply(expected);
}

export function keepDraft() {
  state.external = null;
  render();
}

export function showExternalDiff() {
  diffDialog({ title: 'Modifié en dehors de l\'app', before: state.disk, after: state.external });
}

export function discard() {
  commit(state.disk, 'abandon du brouillon');
  offerUndo('Brouillon abandonné');
}

export function dismissError() {
  state.error = null;
  render();
}

export async function showDiff() {
  flushEdit();
  leaveRaw();
  if (!isDirty()) return toast('Aucun changement en attente.');
  const choice = await diffDialog({ title: 'Changements non appliqués', before: state.disk, after: draft(), applyLabel: 'Appliquer' });
  if (choice === 'apply') apply();
}

export async function showBackups() {
  flushEdit();
  leaveRaw();
  const paths = await invoke('list_backups');
  const restored = await backupsDialog(paths, (path) => invoke('read_backup', { path }), draft());
  if (!restored) return;
  commit(restored.content, restored.label);
  toast('Sauvegarde chargée dans le brouillon : vérifiez, puis Appliquer.');
}

async function checkHost(host) {
  const key = host.toLowerCase();
  const applied = hosts.activeWinners(hosts.parse(state.disk)).get(key) ?? null;
  const drafted = snapshot().winners.get(key) ?? null;
  try {
    return { host, resolved: await invoke('resolve_host', { host }), applied, drafted };
  } catch (error) {
    return { host, resolved: [], error: String(error), applied, drafted };
  }
}

export function testHost() {
  const indexes = selectedIndexes();
  if (indexes.length !== 1) return toast('Sélectionnez une seule entrée à tester.');
  testHostDialog(snapshot().lines[indexes[0]], checkHost);
}

export function showHelp() {
  helpDialog(SHORTCUTS);
}

function positionRawAtGroup() {
  const raw = $('#raw');
  const lines = raw.value.split('\n');
  const at = lines.findIndex((line) => /^#+\s*GROUPE\s+/i.test(line.trim()) && line.trim().replace(/^#+\s*GROUPE\s+/i, '') === state.group);
  if (at === -1) return raw.focus();
  const offset = lines.slice(0, at).reduce((sum, line) => sum + line.length + 1, 0);
  raw.focus();
  raw.setSelectionRange(offset, offset);
  raw.scrollTop = Math.max(at - 2, 0) * 20;
  paintRaw();
}

export function toggleRaw() {
  if (state.raw) return leaveRaw();
  if (!state.ready) return;
  flushEdit();
  state.raw = true;
  render();
  renderRaw();
  positionRawAtGroup();
}

export function leaveRaw() {
  if (!state.raw) return;
  const text = $('#raw').value;
  state.raw = false;
  if (!text.trim()) {
    toast('Vue brute : un fichier vide n\'est pas accepté, modification ignorée.');
    return render();
  }
  commit(text, 'édition du fichier brut');
}

export function search(query) {
  flushEdit();
  leaveRaw();
  state.query = query;
  $('#search').value = query;
  state.limit = 500;
  clearSelection();
  render();
}

export function clearSearch(rerender = true) {
  state.query = '';
  $('#search').value = '';
  if (rerender) render();
}

export function escapeAction() {
  if (state.editing !== null) return cancelEdit();
  if (state.query) return clearSearch();
  if (state.raw) return leaveRaw();
  if (state.selection.size || state.focused !== null) return clearSelectionAndPaint();
  document.activeElement?.blur();
}

export function showMore() {
  state.limit += 500;
  render();
}

export async function confirmQuit(appWindow) {
  const choice = await quitDialog(Math.max(snapshot().changes, 1));
  if (choice === 'quit') return appWindow.destroy();
  if (choice !== 'apply') return;
  await apply();
  if (!isDirty()) appWindow.destroy();
}
