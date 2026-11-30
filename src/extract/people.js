// @ts-check
import { preferredSpelling } from '../../web/core/combine.js';

/**
 * @param {Iterable<Pick<import('./log.js').LogCommit, 'name' | 'email'>>} commits In chart order, with display-safe names
 * @returns {Map<string, string>} name spelling → preferred name for the person
 */
export function resolvePeople(commits) {
  /** @type {Map<string, string>} */
  const byEmail = new Map();
  /** @type {Map<string, string>} */
  const parents = new Map();
  /** @type {Map<string, number>} */
  const spellings = new Map();

  const find = (/** @type {string} */ key) => {
    let parent = parents.get(key);
    while (parent !== undefined) {
      const grandparent = parents.get(parent);
      if (grandparent === undefined) return parent;
      parents.set(key, grandparent);
      key = grandparent;
      parent = parents.get(key);
    }
    return key;
  };

  for (const { name, email } of commits) {
    spellings.set(name, (spellings.get(name) ?? 0) + 1);
    const address = email.trim().toLowerCase();
    if (!address) continue;
    const key = name.toLowerCase();
    const other = byEmail.get(address);
    if (other === undefined) {
      byEmail.set(address, key);
    } else {
      const root = find(key);
      const otherRoot = find(other);
      if (root !== otherRoot) parents.set(root, otherRoot);
    }
  }

  /** @type {Map<string, Map<string, number>>} */
  const byPerson = new Map();
  for (const [name, count] of spellings) {
    const root = find(name.toLowerCase());
    let seen = byPerson.get(root);
    if (!seen) {
      seen = new Map();
      byPerson.set(root, seen);
    }
    seen.set(name, count);
  }

  /** @type {Map<string, string>} */
  const names = new Map();
  for (const seen of byPerson.values()) {
    const preferred = preferredSpelling(seen);
    for (const name of seen.keys()) names.set(name, preferred);
  }
  return names;
}
