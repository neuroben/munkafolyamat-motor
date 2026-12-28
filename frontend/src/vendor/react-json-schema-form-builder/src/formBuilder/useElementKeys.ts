import { useRef } from 'react';

/**
 * React keys for the elements of a list. The name of a new field changes with
 * its title. With the name as the key the open card would be rebuilt then, and
 * the click that left the title input would be lost.
 */
export function useElementKeys(): (names: string[]) => string[] {
  const state = useRef<{ names: string[]; keys: string[]; next: number }>({
    names: [],
    keys: [],
    next: 0,
  });

  return (names) => {
    const previous = state.current;
    const isSameLength = previous.names.length === names.length;
    const keys = names.map((name, index) => {
      const knownIndex = previous.names.indexOf(name);
      if (knownIndex >= 0) return previous.keys[knownIndex];
      // Same place, new name: the element was renamed.
      if (isSameLength && !names.includes(previous.names[index])) {
        return previous.keys[index];
      }
      previous.next += 1;
      return `element-${previous.next}`;
    });

    state.current = { names, keys, next: previous.next };
    return keys;
  };
}
