export function acceptsWork(floor) {
  return !floor.expired && floor.available !== false;
}

export function actionsFor(board, rights, item) {
  const actions = [];
  const own = item.worker === board.user;
  const work = rights.includes("work");
  const expired = board.floors.find((f) => f.number === item.floor)?.expired;
  if (item.state === "pending") {
    if (work && (!expired || item.note)) actions.push("start");
    if (
      board.manager &&
      !item.note &&
      board.floors.length > 1 &&
      board.floors.some((f) => f.number !== item.floor && acceptsWork(f))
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
      const valid = !(expired && item.proposal.title !== null);
      if (valid && operator === board.user && work && !consented)
        actions.push("consent");
      if (
        board.manager &&
        valid &&
        (operator ? consented : !board.members?.length)
      )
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

export function changeSummary(
  { title, operator, consented },
  display = String,
) {
  const change =
    title === null
      ? "Liberar el encargo y devolverlo a pendientes."
      : "Nuevo objetivo · " + title;
  const next = !operator
    ? "Falta la confirmación del manager."
    : consented
      ? display(operator) +
        " ha dado su conformidad. Falta la confirmación del manager."
      : "Falta la conformidad de " + display(operator) + ".";
  return change + "\n" + next;
}

export function categoryLabel(category) {
  return category === "supplier" ? "Proveedor" : "Subcontrata";
}

export function providerSummary(
  { name, category, specialty, hours, member },
  display = String,
) {
  const access = member
    ? display(member) + " podrá crear y realizar tareas."
    : "Acceso solo para el manager.";
  return (
    categoryLabel(category) +
    " · " +
    name +
    "\n" +
    specialty +
    " · " +
    hours +
    (hours === 1 ? " hora" : " horas") +
    " desde el alta.\n" +
    access
  );
}

export function membersFor(board, floor) {
  const assigned = new Set(
    board.grants.filter((g) => g.floor === floor).map((g) => g.member),
  );
  return board.members.toSorted(
    (a, b) => Number(assigned.has(b)) - Number(assigned.has(a)),
  );
}
