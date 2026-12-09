import { activeWinners, parse } from '../src/hosts.js';

let content = await (await fetch('/tests/fixture.hosts')).text();
const backups = new Map();

const COMMANDS = {
  read_hosts: () => ({ path: '/etc/hosts (simulé)', content }),
  apply_hosts: ({ content: next, expected }) => {
    if (expected !== content) return { kind: 'ExternallyModified' };
    backups.set(`/fake/backups/hosts-${Date.now()}`, content);
    content = next;
    return { kind: 'Applied' };
  },
  list_backups: () => [...backups.keys()].reverse(),
  read_backup: ({ path }) => backups.get(path),
  resolve_host: ({ host }) => [activeWinners(parse(content)).get(host.toLowerCase())?.ip].filter(Boolean),
};

export async function invoke(command, args) {
  if (!COMMANDS[command]) throw new Error(`commande inconnue : ${command}`);
  return COMMANDS[command](args);
}

window.fakeBackend = { setContent: (text) => { content = text; } };
