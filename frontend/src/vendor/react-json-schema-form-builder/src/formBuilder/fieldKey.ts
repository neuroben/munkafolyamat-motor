import { createUniqueSlug } from './slugify';
import type { Mods } from './types';

/**
 * Key of a field after its display name was edited. Saved keys never change,
 * because permission rules and stored answers refer to them. A new field that
 * takes the name of a deleted saved one gets the saved key back.
 */
export const getKeyForTitle = (
  title: string,
  currentKey: string,
  neighborNames: string[],
  { savedFields = {}, reservedFieldNames = [] }: Mods = {},
): string => {
  if (Object.hasOwn(savedFields, currentKey)) {
    return currentKey;
  }

  const takenNames = [...neighborNames, ...reservedFieldNames];
  const savedKey = Object.keys(savedFields).find(
    (key) => savedFields[key] !== '' && savedFields[key] === title.trim() && !takenNames.includes(key),
  );
  return savedKey ?? createUniqueSlug(title, takenNames, currentKey);
};
