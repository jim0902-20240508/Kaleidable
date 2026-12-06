let provider = () => [];

export function registerMoreItems(next) {
  provider = next;
}

export const moreItems = () => provider();
