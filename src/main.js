import * as actions from './actions.js';
import { SYSTEM } from './hosts.js';
import { shortcut } from './keyboard.js';
import { $, isDirty, selectedIndexes, state } from './state.js';
import { IS_MAC, paintRaw, quickAddHint, syncRawScroll } from './view.js';

if (IS_MAC) document.querySelectorAll('.topbar kbd, [title]').forEach((element) => {
  element.title &&= element.title.replace('Ctrl+', '⌘').replace('Maj+', '⇧');
  if (element.tagName === 'KBD') element.textContent = element.textContent.replace('Ctrl', '⌘');
});

const positionOf = (element) => Number(element.dataset.position);
const actionOf = (event) => event.target.closest('[data-action]')?.dataset.action;

const MAIN_ACTIONS = {
  rename: () => actions.renameGroup(),
  'delete-group': () => actions.deleteGroup(),
  'toggle-group': () => actions.toggleGroup(state.group),
  move: actions.moveSelection,
  'toggle-selection': () => actions.toggleSelection(),
  'delete-selection': actions.deleteSelection,
  'clear-selection': actions.clearSelectionAndPaint,
  'keep-this': () => actions.resolveConflict(selectedIndexes()[0]),
  'drop-duplicate': () => actions.dropDuplicate(selectedIndexes()[0]),
  'test-host': actions.testHost,
  more: actions.showMore,
  'retry-load': actions.boot,
};

const STATUS_ACTIONS = {
  apply: () => actions.apply(),
  discard: actions.discard,
  diff: actions.showDiff,
  'dismiss-error': actions.dismissError,
};

const EXTERNAL_ACTIONS = {
  'external-diff': actions.showExternalDiff,
  reload: actions.reloadFromDisk,
  overwrite: actions.overwriteDisk,
  keep: actions.keepDraft,
};

document.addEventListener('keydown', (event) => {
  const handler = shortcut(event);
  if (!handler) return;
  event.preventDefault();
  handler();
});

$('#groups').addEventListener('click', (event) => {
  const item = event.target.closest('.group');
  if (!item) return;
  const group = state.sidebar[positionOf(item)];
  if (event.target.closest('[data-group-toggle]')) return actions.toggleGroup(group);
  if (event.target.closest('[data-rename]') || event.detail === 2) return actions.renameGroup(group);
  actions.goToGroup(group);
});

$('#health').addEventListener('click', (event) => {
  const button = event.target.closest('[data-health]');
  if (!button) return;
  const run = { dedupe: actions.dedupeAll, conflicts: actions.showConflicts, merge: () => actions.mergeClash(Number(button.dataset.clash)) };
  run[button.dataset.health]();
});

function clickRow(event, row) {
  const index = Number(row.dataset.index);
  const issue = event.target.closest('[data-issue]')?.dataset.issue;
  if (issue === 'conflict') return actions.resolveConflict(index);
  if (issue === 'duplicate') return actions.dropDuplicate(index);
  if (event.target.closest('[data-toggle]')) {
    const bulk = state.selection.has(index) && state.selection.size > 1;
    return actions.toggleSelection(bulk ? selectedIndexes() : [index]);
  }
  actions.selectRow(index, event);
}

$('#main').addEventListener('click', (event) => {
  const action = actionOf(event);
  if (action) return MAIN_ACTIONS[action]?.();
  const goto = event.target.closest('[data-goto]');
  if (goto) return actions.goToGroup(state.sidebar[Number(goto.dataset.goto)]);
  const groupToggle = event.target.closest('[data-group-toggle]');
  if (groupToggle) return actions.toggleGroup(state.sidebar[Number(groupToggle.dataset.groupToggle)]);
  const row = event.target.closest('.row');
  if (row && state.editing === null) clickRow(event, row);
});

$('#main').addEventListener('dblclick', (event) => {
  const row = event.target.closest('.row');
  if (row && !event.target.closest('button')) actions.startEdit(Number(row.dataset.index));
});

$('#main').addEventListener('input', (event) => {
  if (event.target.id === 'raw') return requestAnimationFrame(paintRaw);
  if (event.target.id !== 'quick-add') return;
  state.quickAdd = event.target.value;
  $('#quick-hint').innerHTML = quickAddHint();
});

$('#main').addEventListener('scroll', (event) => {
  if (event.target.id === 'raw') syncRawScroll();
}, true);

$('#main').addEventListener('keydown', (event) => {
  if (event.target.id === 'quick-add' && event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    return actions.addFromQuickAdd();
  }
  if (event.target.id !== 'edit' || (event.key !== 'Enter' && event.key !== 'Tab')) return;
  event.preventDefault();
  const step = event.key === 'Enter' ? 0 : event.shiftKey ? -1 : 1;
  actions.commitEditAndMove(event.target.value, step);
});

$('#main').addEventListener('focusout', (event) => {
  // Alt+Tab ou la fenêtre de mot de passe font perdre le focus : l'édition doit survivre.
  if (event.target.id !== 'edit' || state.editing === null || !document.hasFocus()) return;
  actions.finishEdit(event.target.value);
});

$('#status').addEventListener('click', (event) => STATUS_ACTIONS[actionOf(event)]?.());
$('#external').addEventListener('click', (event) => EXTERNAL_ACTIONS[actionOf(event)]?.());

let searchTimer;
$('#search').addEventListener('input', (event) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => actions.search(event.target.value), 120);
});

$('#search').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  clearTimeout(searchTimer);
  actions.search(event.target.value);
  return state.visible.length ? actions.focusList() : actions.addFromSearch();
});

function dropTarget(event) {
  if (!state.dragging) return null;
  const item = event.target.closest?.('.group, #drop-new');
  const group = item?.classList.contains('group') ? state.sidebar[positionOf(item)] : null;
  return item && group !== SYSTEM ? item : null;
}

function dragImage(count) {
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.textContent = count > 1 ? `${count} entrées` : '1 entrée';
  document.body.append(ghost);
  setTimeout(() => ghost.remove());
  return ghost;
}

$('#main').addEventListener('dragstart', (event) => {
  const row = event.target.closest?.('.row');
  if (!row) return;
  const index = Number(row.dataset.index);
  if (!state.selection.has(index)) actions.selectRow(index, {});
  state.dragging = selectedIndexes();
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', `${state.dragging.length}`);
  event.dataTransfer.setDragImage(dragImage(state.dragging.length), 12, 12);
  document.body.classList.add('dragging');
});

$('#main').addEventListener('dragend', () => {
  state.dragging = null;
  document.body.classList.remove('dragging');
  document.querySelectorAll('.drop-target').forEach((item) => item.classList.remove('drop-target'));
});

$('.sidebar').addEventListener('dragover', (event) => {
  const item = dropTarget(event);
  if (!item) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  item.classList.add('drop-target');
});

$('.sidebar').addEventListener('dragleave', (event) => {
  const item = event.target.closest?.('.group, #drop-new');
  if (item && !item.contains(event.relatedTarget)) item.classList.remove('drop-target');
});

$('.sidebar').addEventListener('drop', (event) => {
  const item = dropTarget(event);
  if (!item) return;
  event.preventDefault();
  const indexes = state.dragging;
  state.dragging = null;
  document.body.classList.remove('dragging');
  if (item.id === 'drop-new') return actions.newGroup(indexes);
  actions.moveTo(indexes, state.sidebar[positionOf(item)]);
});

$('#undo').addEventListener('click', actions.undo);
$('#redo').addEventListener('click', actions.redo);
$('#backups-open').addEventListener('click', actions.showBackups);
$('#raw-toggle').addEventListener('click', actions.toggleRaw);
$('#help-open').addEventListener('click', actions.showHelp);
$('#group-new').addEventListener('click', () => actions.newGroup());
window.addEventListener('focus', actions.checkDisk);

const appWindow = window.__TAURI__?.window.getCurrentWindow();
appWindow?.onCloseRequested((event) => {
  if (!isDirty()) return;
  event.preventDefault();
  actions.confirmQuit(appWindow);
});

await actions.boot();
