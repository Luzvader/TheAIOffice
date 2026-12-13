export function actionsFor(board, rights, item) {
  const actions = [];
  const own = item.worker === board.user;
  const work = rights.includes("work");
  if (item.state === "pending") {
    const expired = board.floors.find((f) => f.number === item.floor)?.expired;
    if (work && (!expired || item.note)) actions.push("start");
    if (
      board.manager &&
      !item.note &&
      board.floors.length > 1 &&
      board.floors.some((f) => f.number !== item.floor && !f.expired)
    )
      actions.push("transfer");
  }
  if (item.state === "running") {
    if (own && work) {
      actions.push("submit");
      if (board.manager) actions.push("finish");
    }
    if (!item.floor) {
      if (board.manager || (own && work)) actions.push("release");
    } else if (!item.proposal) {
      if (board.manager) actions.push("proposeChange");
    } else {
      const { operator, consented } = item.proposal;
      if (operator === board.user && work && !consented)
        actions.push("consent");
      if (board.manager && (!operator || consented))
        actions.push("confirmChange");
      if (board.manager || operator === board.user)
        actions.push("rejectChange");
    }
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
