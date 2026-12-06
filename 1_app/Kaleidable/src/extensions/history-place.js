function changedRanges(transaction) {
  const ranges = [];
  transaction.changes.iterChangedRanges((fromA, toA, from, to) => ranges.push({ from, to }));
  return ranges;
}

const contains = ({ from, to }, position) => from <= position && position <= to;

function placeAfter(view, transaction, visibleHeights) {
  const ranges = changedRanges(transaction);
  const { head } = transaction.newSelection.main;
  if (ranges.length === 0 || ranges.some(range => contains(range, head))) return null;
  const { top, bottom } = visibleHeights();
  const first = transaction.changes.mapPos(view.lineBlockAtHeight(top).from, -1);
  const last = transaction.changes.mapPos(view.lineBlockAtHeight(bottom).to, 1);
  return (ranges.find(range => range.to >= first && range.from <= last) ?? ranges[0]).to;
}

export function keepingPlace(command, visibleHeights) {
  return (view) => {
    let target = null;
    const done = command({
      state: view.state,
      dispatch: (transaction) => {
        target = placeAfter(view, transaction, visibleHeights);
        view.dispatch(transaction);
      },
    });
    if (target !== null) view.dispatch({ selection: { anchor: target }, scrollIntoView: true });
    return done;
  };
}
