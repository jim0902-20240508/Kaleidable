const TABLE_URL = '/markdown/commands/s2t_char.json';

let characters = null;

export function createCharacterMap({ S, T }) {
  const traditional = [...T];
  return new Map([...S].map((character, index) => [character, traditional[index] ?? character]));
}

export function loadCharacterMap() {
  characters ||= fetch(TABLE_URL)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then(createCharacterMap)
    .catch((error) => {
      characters = null;
      throw error;
    });
  return characters;
}

export function traditionalChanges(text, map) {
  const changes = [];
  let from = 0;
  for (const character of text) {
    const to = from + character.length;
    const insert = map.get(character) ?? character;
    if (insert !== character) changes.push({ from, to, insert });
    from = to;
  }
  return changes;
}
