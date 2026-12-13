export function actionsFor(board, rights, item) {
  const actions = [];
  const own = item.worker === board.user;
  const work = rights.includes("work");
  if (item.state === "pending") {
    if (work) actions.push("start");
    if (board.manager && !item.note && board.floors.length > 1)
      actions.push("transfer");
  }
  if (item.state === "running") {
    if (own && work) {
      actions.push("submit");
      if (board.manager) actions.push("finish");
    }
    if (board.manager || (own && work)) actions.push("release");
  }
  if (item.state === "review") {
    if (own && work) actions.push("withdraw");
    if (!own && rights.includes("review")) actions.push("accept", "correct");
  }
  return actions;
}

export function membersFor(board, floor) {
  const assigned = new Set(
    board.grants.filter((g) => g.floor === floor).map((g) => g.member),
  );
  return board.members.toSorted(
    (a, b) => Number(assigned.has(b)) - Number(assigned.has(a)),
  );
}
