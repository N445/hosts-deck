import * as hosts from './hosts.js';
import { render } from './view.js';

export const state = {
  ready: false, path: '', disk: '', history: [{ text: '', label: '' }], cursor: 0,
  group: null, selection: new Set(), focused: null, refocusAt: null, flash: new Set(), visible: [], sidebar: [],
  query: '', quickAdd: '', limit: 500, dragging: null, raw: false, editing: null,
  applying: false, error: null, external: null,
};

export const draft = () => state.history[state.cursor].text;
export const isDirty = () => draft() !== state.disk;
export const currentLines = () => hosts.parse(draft());
export const isNamed = (group) => group !== hosts.UNGROUPED && group !== hosts.SYSTEM;
export const groupLabel = (group) => ({ [hosts.UNGROUPED]: 'Hors groupe', [hosts.SYSTEM]: 'Système' })[group] ?? group;
export const plural = (count, phrase) => `${count} ${phrase.split(' ').map((word) => (count > 1 ? `${word}s` : word)).join(' ')}`;
export const escape = (text) => String(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
export const $ = (selector) => document.querySelector(selector);

let cache = {};

function analyse(text, disk) {
  const lines = hosts.parse(text);
  const diskLines = hosts.parse(disk);
  const diskKeys = new Set(hosts.entries(diskLines).map(hosts.entryKey));
  const draftBlocks = blocks(lines);
  const diskBlocks = blocks(diskLines);
  return {
    text, disk, lines,
    issues: hosts.diagnose(lines),
    winners: hosts.activeWinners(lines),
    redundant: hosts.redundantHosts(lines),
    clashes: hosts.caseClashes(lines),
    conflicts: hosts.conflictingHosts(lines),
    homes: hostHomes(lines),
    byGroup: membersByGroup(lines),
    changes: hosts.changeCount(disk, text),
    isModified: (line) => !diskKeys.has(hosts.entryKey(line)),
    isGroupModified: (group) => draftBlocks.get(group) !== diskBlocks.get(group),
  };
}

function blocks(lines) {
  const texts = new Map();
  lines.filter((line) => line.kind !== 'other').forEach((line) => texts.set(line.group, `${texts.get(line.group) ?? ''}${hosts.lineText(line)}\n`));
  return texts;
}

function membersByGroup(lines) {
  const groups = new Map();
  for (const line of hosts.entries(lines)) {
    if (!groups.has(line.group)) groups.set(line.group, []);
    groups.get(line.group).push(line);
  }
  return groups;
}

function hostHomes(lines) {
  const homes = new Map();
  for (const line of hosts.entries(lines)) {
    for (const host of line.hosts.map((name) => name.toLowerCase())) {
      if (!homes.has(host)) homes.set(host, new Set());
      homes.get(host).add(line.group);
    }
  }
  return homes;
}

export function snapshot() {
  if (cache.text !== draft() || cache.disk !== state.disk) cache = analyse(draft(), state.disk);
  return cache;
}

export function selectedIndexes() {
  const { lines } = snapshot();
  const ids = state.selection.size ? [...state.selection] : [state.focused].filter((index) => index !== null);
  return ids.filter((index) => lines[index]?.kind === 'entry' && lines[index].group !== hosts.SYSTEM).sort((left, right) => left - right);
}

export function clearSelection() {
  state.selection = new Set();
  state.focused = null;
  state.editing = null;
}

export function commit(next, label) {
  if (next === draft()) return render();
  const position = state.visible.indexOf(state.focused);
  const structural = next.split('\n').length !== draft().split('\n').length;
  state.history = [...state.history.slice(0, state.cursor + 1), { text: next, label }];
  state.cursor += 1;
  state.error = null;
  if (structural) {
    clearSelection();
    state.refocusAt = position;
  }
  render();
}

export function mutate(label, change) {
  const lines = currentLines();
  commit(hosts.serialize(change(lines) ?? lines), label);
}

export function travel(step) {
  const target = state.cursor + step;
  if (target < 0 || target >= state.history.length) return null;
  const label = state.history[step < 0 ? state.cursor : target].label;
  state.cursor = target;
  state.error = null;
  clearSelection();
  render();
  return label;
}

export function resetHistory(text) {
  state.history = [{ text, label: 'ouverture' }];
  state.cursor = 0;
}
