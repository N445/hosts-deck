const MARKER = /^#+\s*(FIN GROUPE|GROUPE)\s+(.+?)\s*$/i;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const HOSTNAME = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const SYSTEM_HOST = /^(localhost|broadcasthost|ip6-\S+)$/i;
const DIFF_BUDGET = 4_000_000;
export const UNGROUPED = '';
export const SYSTEM = '\u0000system';

export function isValidIp(ip) {
  if (IPV4.test(ip)) return true;
  if (!ip.includes(':')) return false;
  try {
    new URL(`http://[${ip.split('%')[0]}]`);
    return true;
  } catch {
    return false;
  }
}

export const isValidHost = (host) => HOSTNAME.test(host);
const looksLikeIp = (token) => /^\d{1,3}(\.\d{1,3}){3}$/.test(token) || /^[0-9a-f]{0,4}:[0-9a-f:.%]*$/i.test(token);
const sameName = (left, right) => left.toLowerCase() === right.toLowerCase();
const hostKeys = (line) => line.hosts.map((host) => host.toLowerCase());

function splitEntry(body) {
  const [content, ...comment] = body.split('#');
  return { tokens: content.trim().split(/\s+/).filter(Boolean), comment: comment.join('#').trim() };
}

function parseLine(raw) {
  const trimmed = raw.trim();
  const marker = trimmed.match(MARKER);
  if (marker) return { kind: marker[1].toUpperCase() === 'GROUPE' ? 'open' : 'close', name: marker[2], raw };
  const enabled = !trimmed.startsWith('#');
  const { tokens, comment } = splitEntry(trimmed.replace(/^#+\s*/, ''));
  if (tokens.length < 2 || (!enabled && !looksLikeIp(tokens[0]))) return { kind: 'other', raw };
  return { kind: 'entry', raw, enabled, ip: tokens[0], hosts: tokens.slice(1), comment };
}

function demoteUnclosedMarkers(lines) {
  lines.forEach((line, index) => {
    if (line.kind !== 'open') return;
    const closer = lines.findIndex((other, at) => at > index && other.kind === 'close' && sameName(other.name, line.name));
    const reopened = lines.findIndex((other, at) => at > index && other.kind === 'open');
    if (closer === -1 || (reopened !== -1 && reopened < closer)) line.kind = 'other';
  });
}

function isSystemEntry(line) {
  return line.ip === '127.0.1.1' || line.hosts.every((host) => SYSTEM_HOST.test(host));
}

function assignGroups(lines) {
  let current = null;
  lines.forEach((line, index) => {
    line.index = index;
    if (line.kind === 'open') current = line.name;
    if (line.kind === 'close' && current !== null && !sameName(current, line.name)) line.kind = 'other';
    line.group = current ?? (line.kind === 'entry' && isSystemEntry(line) ? SYSTEM : UNGROUPED);
    if (line.kind === 'close') current = null;
  });
}

export function parse(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol).map(parseLine);
  lines.eol = eol;
  demoteUnclosedMarkers(lines);
  assignGroups(lines);
  return lines;
}

export function lineText(line) {
  if (line.raw !== null) return line.raw;
  const comment = line.comment ? ` # ${line.comment}` : '';
  return `${line.enabled ? '' : '#'}${line.ip} ${line.hosts.join(' ')}${comment}`;
}

export const serialize = (lines) => lines.map(lineText).join(lines.eol);
export const entries = (lines) => lines.filter((line) => line.kind === 'entry');
export const entryKey = (line) => `${line.group}\u0001${lineText(line)}`;

export function groupNames(lines) {
  return lines.filter((line) => line.kind === 'open').map((line) => line.name);
}

export function groupState(lines, group) {
  const members = entries(lines).filter((line) => line.group === group);
  const active = members.filter((line) => line.enabled).length;
  return { total: members.length, active, mixed: active > 0 && active < members.length };
}

function setEnabled(line, enabled) {
  if (line.enabled === enabled) return false;
  line.enabled = enabled;
  if (line.raw !== null) line.raw = enabled ? line.raw.replace(/^(\s*)#+\s*/, '$1') : line.raw.replace(/^(\s*)/, '$1#');
  return true;
}

export function disableRivals(lines, chosen) {
  const hosts = new Set(chosen.flatMap(hostKeys));
  const chosenSet = new Set(chosen);
  const rivals = entries(lines).filter((line) =>
    line.enabled && !chosenSet.has(line) && line.group !== SYSTEM &&
    hostKeys(line).some((host) => hosts.has(host)) &&
    chosen.some((own) => own.ip !== line.ip && hostKeys(own).some((host) => hostKeys(line).includes(host))));
  rivals.forEach((line) => setEnabled(line, false));
  return rivals;
}

export function enableEntries(lines, indexes) {
  indexes.forEach((index) => setEnabled(lines[index], true));
}

export function duplicateEntry(lines, index) {
  lines.splice(index + 1, 0, { ...lines[index], hosts: [...lines[index].hosts], enabled: false, raw: null });
}

export function setGroupEnabled(lines, group, enabled) {
  const members = entries(lines).filter((line) => line.group === group);
  members.forEach((line) => setEnabled(line, enabled));
  return enabled ? disableRivals(lines, members) : [];
}

export function toggleEntries(lines, indexes) {
  const targets = indexes.map((index) => lines[index]).filter((line) => line?.kind === 'entry');
  const enabled = !targets.every((line) => line.enabled);
  targets.forEach((line) => setEnabled(line, enabled));
  return enabled ? disableRivals(lines, targets) : [];
}

export function parseInput(text) {
  return text.split(/\r?\n/).flatMap((row) => {
    const trimmed = row.trim();
    const enabled = !trimmed.startsWith('#');
    const { tokens, comment } = splitEntry(trimmed.replace(/^#+\s*/, ''));
    if (tokens.length === 0 || (!enabled && !looksLikeIp(tokens[0]))) return [];
    const [ip, hosts] = looksLikeIp(tokens[0]) ? [tokens[0], tokens.slice(1)] : ['127.0.0.1', tokens];
    if (hosts.length === 0) return [];
    return [{ kind: 'entry', raw: null, enabled, ip, hosts, comment }];
  });
}

function insertionPoint(lines, group) {
  const closer = lines.findIndex((line) => line.kind === 'close' && line.group === group);
  if (closer !== -1) return closer;
  const lastFilled = lines.findLastIndex((line) => line.raw === null || line.raw.trim() !== '');
  return lastFilled + 1;
}

export function insertEntries(lines, group, newEntries) {
  const at = insertionPoint(lines, group === SYSTEM ? UNGROUPED : group);
  lines.splice(at, 0, ...newEntries);
  return at;
}

export function removeLines(lines, indexes) {
  const doomed = new Set(indexes.map((index) => lines[index]));
  const kept = lines.filter((line) => !doomed.has(line));
  kept.eol = lines.eol;
  return kept;
}

export function moveEntries(lines, indexes, group) {
  const moving = indexes.map((index) => lines[index]).filter((line) => line?.kind === 'entry');
  const kept = removeLines(lines, indexes);
  insertEntries(kept, group, moving);
  return kept;
}

export function shiftEntry(lines, index, step) {
  const line = lines[index];
  const siblings = entries(lines).filter((other) => other.group === line.group);
  const neighbour = siblings[siblings.indexOf(line) + step];
  if (!neighbour) return null;
  lines[index] = neighbour;
  lines[neighbour.index] = line;
  return neighbour.index;
}

export function editEntry(lines, index, text) {
  const [replacement] = parseInput(text);
  if (!replacement) return removeLines(lines, [index]);
  replacement.enabled = lines[index].enabled;
  lines[index] = replacement;
  return lines;
}

export function createGroup(lines, name) {
  const at = insertionPoint(lines, UNGROUPED);
  const marker = (text) => ({ kind: 'other', raw: text });
  lines.splice(at, 0, marker(`# GROUPE ${name}`), marker(`# FIN GROUPE ${name}`));
}

export function renameGroup(lines, oldName, newName) {
  lines.filter((line) => line.group === oldName && (line.kind === 'open' || line.kind === 'close'))
    .forEach((line) => { line.raw = `# ${line.kind === 'open' ? 'GROUPE' : 'FIN GROUPE'} ${newName}`; });
}

export function deleteGroup(lines, name, keepEntries) {
  const doomed = lines.filter((line) => line.group === name && (!keepEntries || line.kind !== 'entry'));
  return removeLines(lines, doomed.map((line) => line.index));
}

export function mergeGroup(lines, from, into) {
  const members = entries(lines).filter((line) => line.group === from).map((line) => line.index);
  const moved = parse(serialize(moveEntries(lines, members, into)));
  return deleteGroup(moved, from, false);
}

export function caseClashes(lines) {
  const byKey = new Map();
  groupNames(lines).forEach((name) => byKey.set(name.toLowerCase(), [...(byKey.get(name.toLowerCase()) ?? []), name]));
  return [...byKey.values()].filter((names) => names.length > 1);
}

export function activeWinners(lines) {
  const winners = new Map();
  for (const line of entries(lines).filter((entry) => entry.enabled)) {
    hostKeys(line).forEach((host) => { if (!winners.has(host)) winners.set(host, line); });
  }
  return winners;
}

export function redundantHosts(lines) {
  const keepers = new Map();
  for (const line of entries(lines)) {
    for (const host of hostKeys(line)) {
      const kept = keepers.get(`${line.ip} ${host}`);
      if (!kept || (!kept.enabled && line.enabled)) keepers.set(`${line.ip} ${host}`, line);
    }
  }
  const redundant = new Map();
  for (const line of entries(lines)) {
    const extra = line.hosts.filter((host) => keepers.get(`${line.ip} ${host.toLowerCase()}`) !== line);
    if (extra.length) redundant.set(line.index, extra);
  }
  return redundant;
}

export function removeRedundantHosts(lines, indexes) {
  const redundant = redundantHosts(lines);
  const emptied = [];
  for (const index of indexes ?? [...redundant.keys()]) {
    const extra = new Set(redundant.get(index) ?? []);
    if (extra.size === 0) continue;
    lines[index].hosts = lines[index].hosts.filter((host) => !extra.has(host));
    lines[index].raw = null;
    if (lines[index].hosts.length === 0) emptied.push(index);
  }
  return removeLines(lines, emptied);
}

export function diagnose(lines) {
  const issues = new Map();
  const flag = (line, issue) => issues.set(line.index, [...(issues.get(line.index) ?? []), issue]);
  const redundant = redundantHosts(lines);
  const activeIps = new Map();
  for (const line of entries(lines).filter((entry) => entry.enabled)) {
    hostKeys(line).forEach((host) => activeIps.set(host, new Set([...(activeIps.get(host) ?? []), line.ip])));
  }
  for (const line of entries(lines)) {
    if (!isValidIp(line.ip)) flag(line, 'ip');
    if (!line.hosts.every(isValidHost)) flag(line, 'host');
    if (redundant.has(line.index)) flag(line, 'duplicate');
    if (line.enabled && hostKeys(line).some((host) => activeIps.get(host).size > 1)) flag(line, 'conflict');
  }
  return issues;
}

export function conflictingHosts(lines) {
  const ips = new Map();
  for (const line of entries(lines).filter((entry) => entry.enabled)) {
    hostKeys(line).forEach((host) => ips.set(host, new Set([...(ips.get(host) ?? []), line.ip])));
  }
  return [...ips].filter(([, set]) => set.size > 1).map(([host]) => host);
}

function commonEdges(before, after) {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head += 1;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  return { head, tail };
}

function longestCommon(left, right) {
  const width = right.length + 1;
  const table = new Uint32Array((left.length + 1) * width);
  for (let row = left.length - 1; row >= 0; row -= 1) {
    for (let column = right.length - 1; column >= 0; column -= 1) {
      table[row * width + column] = left[row] === right[column]
        ? table[(row + 1) * width + column + 1] + 1
        : Math.max(table[(row + 1) * width + column], table[row * width + column + 1]);
    }
  }
  return table;
}

function walkMiddle(left, right) {
  if (left.length * right.length > DIFF_BUDGET) {
    return [...left.map((text) => ({ type: 'del', text })), ...right.map((text) => ({ type: 'add', text }))];
  }
  const table = longestCommon(left, right);
  const width = right.length + 1;
  const steps = [];
  let [row, column] = [0, 0];
  while (row < left.length || column < right.length) {
    if (row < left.length && column < right.length && left[row] === right[column]) {
      steps.push({ type: 'same', text: left[row] });
      [row, column] = [row + 1, column + 1];
    } else if (column < right.length && (row === left.length || table[row * width + column + 1] >= table[(row + 1) * width + column])) {
      steps.push({ type: 'add', text: right[column] });
      column += 1;
    } else {
      steps.push({ type: 'del', text: left[row] });
      row += 1;
    }
  }
  return steps;
}

function markMoves(steps) {
  const added = new Set(steps.filter((step) => step.type === 'add').map((step) => step.text.trim()));
  const removed = new Set(steps.filter((step) => step.type === 'del').map((step) => step.text.trim()));
  return steps.map((step) => {
    const moved = step.text.trim() !== '' && (step.type === 'add' ? removed : added).has(step.text.trim());
    return step.type !== 'same' && moved ? { ...step, moved: true } : step;
  });
}

export function diffLines(beforeText, afterText) {
  const before = beforeText.split(/\r?\n/);
  const after = afterText.split(/\r?\n/);
  const { head, tail } = commonEdges(before, after);
  const same = (text) => ({ type: 'same', text });
  return markMoves([
    ...before.slice(0, head).map(same),
    ...walkMiddle(before.slice(head, before.length - tail), after.slice(head, after.length - tail)),
    ...before.slice(before.length - tail).map(same),
  ]);
}

export function changeCount(beforeText, afterText) {
  const counts = new Map();
  beforeText.split(/\r?\n/).forEach((line) => counts.set(line, (counts.get(line) ?? 0) + 1));
  let added = 0;
  for (const line of afterText.split(/\r?\n/)) {
    const left = counts.get(line) ?? 0;
    if (left === 0) added += 1;
    else counts.set(line, left - 1);
  }
  const removed = [...counts.values()].reduce((sum, left) => sum + left, 0);
  return Math.max(added, removed);
}
