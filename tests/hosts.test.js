import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as hosts from '../src/hosts.js';

const SAMPLE = [
  '127.0.0.1\tlocalhost',
  '::1     ip6-localhost ip6-loopback',
  '# The following lines are desirable for IPv6 capable hosts',
  '',
  '# GROUPE local',
  '127.0.0.1 shop.local',
  '127.0.0.1 api.local # dev',
  '# FIN GROUPE local',
  '# GROUPE preprod',
  '#10.0.0.5 shop.local',
  '# 10.0.0.5 admin.local',
  '# FIN GROUPE preprod',
  '',
].join('\n');

const at = (lines, host) => lines.find((line) => line.kind === 'entry' && line.hosts.includes(host));

test('round-trips the real hosts file byte for byte', () => {
  const text = readFileSync('/etc/hosts', 'utf8');
  assert.equal(hosts.serialize(hosts.parse(text)), text);
});

test('round-trips CRLF files', () => {
  const text = SAMPLE.replaceAll('\n', '\r\n');
  assert.equal(hosts.serialize(hosts.parse(text)), text);
});

test('reads groups, disabled entries, system entries and plain comments', () => {
  const lines = hosts.parse(SAMPLE);
  assert.deepEqual(hosts.groupNames(lines), ['local', 'preprod']);
  assert.equal(at(lines, 'localhost').group, hosts.SYSTEM);
  assert.equal(at(lines, 'admin.local').enabled, false);
  assert.equal(at(lines, 'api.local').comment, 'dev');
  assert.equal(lines[2].kind, 'other');
  assert.deepEqual(hosts.groupState(lines, 'preprod'), { total: 2, active: 0, mixed: false });
});

test('enabling a group disables rival entries with another IP', () => {
  const lines = hosts.parse(SAMPLE);
  const rivals = hosts.setGroupEnabled(lines, 'preprod', true);
  assert.equal(rivals.length, 1);
  assert.match(hosts.serialize(lines), /#127\.0\.0\.1 shop\.local\n127\.0\.0\.1 api\.local # dev\n/);
  assert.match(hosts.serialize(lines), /\n10\.0\.0\.5 shop\.local\n10\.0\.0\.5 admin\.local\n/);
});

test('quick add accepts pasted blocks and defaults to 127.0.0.1', () => {
  const parsed = hosts.parseInput('foo.local bar.local\n# comment line\n#10.1.1.1 off.local\n\n10.2.2.2 x.local');
  assert.deepEqual(parsed.map((entry) => [entry.ip, entry.hosts.join(' '), entry.enabled]), [
    ['127.0.0.1', 'foo.local bar.local', true],
    ['10.1.1.1', 'off.local', false],
    ['10.2.2.2', 'x.local', true],
  ]);
});

test('inserts at the end of the group block', () => {
  const lines = hosts.parse(SAMPLE);
  hosts.insertEntries(lines, 'local', hosts.parseInput('new.local'));
  assert.match(hosts.serialize(lines), /api\.local # dev\n127\.0\.0\.1 new\.local\n# FIN GROUPE local/);
});

test('moves entries between groups', () => {
  const lines = hosts.parse(SAMPLE);
  const moved = hosts.moveEntries(lines, [at(lines, 'api.local').index], 'preprod');
  assert.equal(at(hosts.parse(hosts.serialize(moved)), 'api.local').group, 'preprod');
});

test('creates, renames and deletes groups', () => {
  let lines = hosts.parse(SAMPLE);
  hosts.createGroup(lines, 'staging');
  lines = hosts.parse(hosts.serialize(lines));
  hosts.renameGroup(lines, 'local', 'dev');
  lines = hosts.parse(hosts.serialize(lines));
  assert.deepEqual(hosts.groupNames(lines), ['dev', 'preprod', 'staging']);
  const kept = hosts.parse(hosts.serialize(hosts.deleteGroup(lines, 'dev', true)));
  assert.equal(at(kept, 'shop.local').group, hosts.UNGROUPED);
  const dropped = hosts.parse(hosts.serialize(hosts.deleteGroup(lines, 'preprod', false)));
  assert.equal(at(dropped, 'admin.local'), undefined);
});

test('editing to an empty text deletes the entry', () => {
  const lines = hosts.parse(SAMPLE);
  const edited = hosts.editEntry(lines, at(lines, 'api.local').index, '   ');
  assert.equal(at(edited, 'api.local'), undefined);
});

test('flags invalid values, duplicates and conflicts', () => {
  const lines = hosts.parse('127.0.0.1 a.local\n127.0.0.1 a.local\n10.0.0.1 a.local\n999.1.1.1 b_c.local\n');
  const issues = hosts.diagnose(lines);
  assert.deepEqual(issues.get(1), ['duplicate', 'conflict']);
  assert.deepEqual(issues.get(2), ['conflict']);
  assert.deepEqual(issues.get(3), ['ip', 'host']);
});

test('an unclosed marker stays a plain comment', () => {
  const lines = hosts.parse('# GROUPE lost\n127.0.0.1 a.local\n');
  assert.deepEqual(hosts.groupNames(lines), []);
  assert.equal(at(lines, 'a.local').group, hosts.UNGROUPED);
});

test('validates IPv6', () => {
  assert.ok(hosts.isValidIp('fe80::1%eth0'));
  assert.ok(!hosts.isValidIp('fe80:::zz'));
});

test('toggling keeps the original spacing and returns to the exact original text', () => {
  const text = '# GROUPE tabs\n127.0.0.1\tshop.local\t# note\n# FIN GROUPE tabs\n';
  const lines = hosts.parse(text);
  hosts.setGroupEnabled(lines, 'tabs', false);
  assert.match(hosts.serialize(lines), /\n#127\.0\.0\.1\tshop\.local\t# note\n/);
  const reparsed = hosts.parse(hosts.serialize(lines));
  hosts.setGroupEnabled(reparsed, 'tabs', true);
  assert.equal(hosts.serialize(reparsed), text);
});

test('duplicates flag only repeated hosts and prefer keeping the active line', () => {
  const lines = hosts.parse('#127.0.0.1 a.local\n127.0.0.1 a.local b.local\n127.0.0.1 b.local c.local\n');
  assert.deepEqual([...hosts.redundantHosts(lines)], [[0, ['a.local']], [2, ['b.local']]]);
  const cleaned = hosts.serialize(hosts.removeRedundantHosts(lines));
  assert.equal(cleaned, '127.0.0.1 a.local b.local\n127.0.0.1 c.local\n');
});

test('cleaning a single duplicate leaves the rest of the line', () => {
  const lines = hosts.parse('127.0.0.1 a.local\n127.0.0.1 a.local keep.local\n');
  assert.equal(hosts.serialize(hosts.removeRedundantHosts(lines, [1])), '127.0.0.1 a.local\n127.0.0.1 keep.local\n');
});

test('the first active line wins a conflict', () => {
  const lines = hosts.parse('10.0.0.1 a.local\n10.0.0.2 a.local\n');
  assert.equal(hosts.activeWinners(lines).get('a.local').ip, '10.0.0.1');
  assert.deepEqual(hosts.conflictingHosts(lines), ['a.local']);
});

test('detects and merges groups differing only by case', () => {
  const lines = hosts.parse('# GROUPE Foo\n1.1.1.1 a.local\n# FIN GROUPE Foo\n# GROUPE foo\n2.2.2.2 b.local\n# FIN GROUPE foo\n');
  assert.deepEqual(hosts.caseClashes(lines), [['Foo', 'foo']]);
  const merged = hosts.serialize(hosts.mergeGroup(lines, 'foo', 'Foo'));
  assert.equal(merged, '# GROUPE Foo\n1.1.1.1 a.local\n2.2.2.2 b.local\n# FIN GROUPE Foo\n');
});

test('duplicating an entry creates a disabled copy', () => {
  const lines = hosts.parse('127.0.0.1 a.local\n');
  hosts.duplicateEntry(lines, 0);
  assert.equal(hosts.serialize(lines), '127.0.0.1 a.local\n#127.0.0.1 a.local\n');
});

test('shifts an entry within its group', () => {
  const lines = hosts.parse(SAMPLE);
  const moved = hosts.shiftEntry(lines, at(lines, 'api.local').index, -1);
  assert.equal(moved, 5);
  assert.match(hosts.serialize(lines), /api\.local # dev\n127\.0\.0\.1 shop\.local/);
  assert.equal(hosts.shiftEntry(lines, 5, -1), null);
});

test('diffs lines and spots moves', () => {
  const steps = hosts.diffLines('a\nb\nc\nd', 'a\nc\nx\nb\nd');
  assert.equal(steps.filter((step) => step.type === 'same').length, 3);
  assert.deepEqual(steps.filter((step) => step.type === 'add' && !step.moved).map((step) => step.text), ['x']);
  assert.equal(steps.filter((step) => step.moved).length, 2);
  assert.equal(hosts.changeCount('a\nb\nc\nd', 'a\nc\nx\nb\nd'), 1);
});
