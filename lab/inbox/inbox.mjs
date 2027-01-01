import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export function openInbox(directory, recipient) {
  const key = createHash('sha256').update(JSON.stringify(recipient)).digest('hex');
  const file = join(directory, `inbox-${key}.json`);
  let records = [];
  try {
    records = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  function commit(next) {
    const temp = `${file}.tmp`;
    writeFileSync(temp, JSON.stringify(next), { flush: true });
    renameSync(temp, file);
    records = next;
  }

  return {
    accept(request) {
      if (request.recipient !== recipient) return 'wrong';
      const copy = JSON.parse(JSON.stringify(request));
      const prior = records.find(entry => entry.request.id === copy.id);
      if (prior) return isDeepStrictEqual(prior.request, copy) ? 'known' : 'conflict';
      commit([...records, { request: copy, finished: false }]);
      return 'accepted';
    },

    pending() {
      return records.filter(entry => !entry.finished).map(entry => structuredClone(entry.request));
    },

    finish(id) {
      const head = records.find(entry => !entry.finished);
      if (!head || head.request.id !== id) return false;
      commit(records.map(entry => entry === head ? { ...entry, finished: true } : entry));
      return true;
    },
  };
}
