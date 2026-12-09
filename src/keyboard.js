import * as actions from './actions.js';
import { $, isNamed, state } from './state.js';
import { IS_MAC, MOD, MOVE_KEYS } from './view.js';

export const SHORTCUTS = [
  [`${MOD} S`, 'Appliquer au fichier hosts'], [`${MOD} Z / ${MOD} Maj Z`, 'Annuler / rétablir'],
  [`${MOD} Maj D`, 'Voir les changements non appliqués'], [`${MOD} Maj H`, 'Sauvegardes'],
  [`${MOD} F ou /`, 'Recherche globale (Entrée : aller aux résultats ou ajouter)'], [`${MOD} N`, 'Ajout rapide dans le groupe courant'],
  [`${MOD} Maj N`, 'Nouveau groupe'], [`${MOD} 1…9`, 'Aller au groupe n'], ['Alt 1…9', 'Basculer le groupe n'],
  ['↑ ↓ / Maj ↑ ↓', 'Naviguer / étendre la sélection'], ['Début / Fin / Page ↑ ↓', 'Sauter dans la liste'],
  [`${MOD} A`, 'Tout sélectionner'], ['Espace', 'Activer / désactiver la sélection'], ['Entrée', "Modifier l'entrée"],
  ['Tab / Maj Tab (en édition)', 'Valider et modifier la suivante / précédente'], ['F2', 'Renommer le groupe'],
  ['Suppr', 'Supprimer la sélection'], [MOVE_KEYS, 'Déplacer vers un groupe'], ['Alt ↑ ↓', "Remonter / descendre l'entrée"],
  [`${MOD} D`, "Dupliquer l'entrée (copie désactivée)"], [`${MOD} T`, 'Tester la résolution DNS'],
  [`${MOD} E`, 'Vue fichier brut'], ['Échap', 'Annuler / vider la recherche / désélectionner'], ['?', 'Cette aide'],
];

const isField = (target) => target.matches?.('input, textarea');
const isEmptyField = (target) => isField(target) && target.value === '';
const sidebarItem = (target) => target.closest?.('#groups .group');
const groupAt = (item) => state.sidebar[Number(item.dataset.position)];

function ctrlShortcut(event, typing) {
  const key = event.key.toLowerCase();
  const digit = event.code.match(/^Digit([1-9])$/)?.[1];
  const nativeUndo = typing && !isEmptyField(event.target);
  if (digit) return () => actions.goToGroup(state.sidebar[Number(digit) - 1]);
  if (key === 'm' && IS_MAC && !event.shiftKey) return null;
  return {
    s: () => actions.apply(),
    e: actions.toggleRaw,
    f: () => $('#search').focus(),
    n: event.shiftKey ? () => actions.newGroup() : actions.focusQuickAdd,
    m: actions.moveSelection,
    h: event.shiftKey ? actions.showBackups : null,
    t: typing ? null : actions.testHost,
    z: nativeUndo ? null : event.shiftKey ? actions.redo : actions.undo,
    y: nativeUndo ? null : actions.redo,
    d: event.shiftKey ? actions.showDiff : typing ? null : actions.duplicateFocused,
    a: typing ? null : actions.selectAll,
  }[key] ?? null;
}

function altShortcut(event) {
  const digit = event.code.match(/^Digit([1-9])$/)?.[1];
  const named = state.sidebar.filter(isNamed);
  if (digit) return named[Number(digit) - 1] === undefined ? null : () => actions.toggleGroup(named[Number(digit) - 1]);
  return { ArrowUp: () => actions.shiftFocused(-1), ArrowDown: () => actions.shiftFocused(1) }[event.key] ?? null;
}

function moveSidebarFocus(item, step) {
  const items = [...document.querySelectorAll('#groups .group')];
  const target = items[Math.min(Math.max(items.indexOf(item) + step, 0), items.length - 1)];
  items.forEach((other) => other.setAttribute('tabindex', other === target ? '0' : '-1'));
  target.focus();
}

function sidebarShortcut(event, item) {
  const group = groupAt(item);
  return {
    ArrowDown: () => moveSidebarFocus(item, 1),
    ArrowUp: () => moveSidebarFocus(item, -1),
    Home: () => moveSidebarFocus(item, -Infinity),
    End: () => moveSidebarFocus(item, Infinity),
    ' ': isNamed(group) ? () => actions.toggleGroup(group) : null,
    Enter: () => {
      actions.goToGroup(group);
      actions.focusList();
    },
    F2: () => actions.renameGroup(group),
    Delete: () => actions.deleteGroup(group),
  }[event.key] ?? null;
}

function listShortcut(event) {
  return {
    '/': () => $('#search').focus(),
    '?': actions.showHelp,
    ArrowDown: () => actions.moveFocus(1, event.shiftKey),
    ArrowUp: () => actions.moveFocus(-1, event.shiftKey),
    PageDown: () => actions.moveFocus(10, event.shiftKey),
    PageUp: () => actions.moveFocus(-10, event.shiftKey),
    Home: () => actions.moveFocus(-Infinity, event.shiftKey),
    End: () => actions.moveFocus(Infinity, event.shiftKey),
    ' ': () => actions.toggleSelection(),
    Enter: () => actions.startEdit(),
    F2: () => actions.renameGroup(),
    Delete: actions.deleteSelection,
  }[event.key] ?? null;
}

function fieldShortcut(event) {
  const fromSearch = event.target.id === 'search';
  const fromEmptyQuickAdd = event.target.id === 'quick-add' && isEmptyField(event.target);
  if (event.key === 'ArrowDown' && (fromSearch || fromEmptyQuickAdd)) return actions.focusList;
  return null;
}

export function shortcut(event) {
  if (!state.ready || $('#dialog').open) return null;
  if (event.getModifierState?.('AltGraph') || (event.ctrlKey && event.altKey)) return null;
  const typing = isField(event.target);
  if (event.ctrlKey || event.metaKey) return ctrlShortcut(event, typing);
  if (event.altKey) return typing ? null : altShortcut(event);
  if (event.key === 'Escape') return actions.escapeAction;
  if (typing) return fieldShortcut(event);
  if (event.target.matches?.('button') && (event.key === ' ' || event.key === 'Enter')) return null;
  const item = sidebarItem(event.target);
  return item ? sidebarShortcut(event, item) : listShortcut(event);
}
