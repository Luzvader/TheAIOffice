// The existing rooms stop at z=7. A cross aisle separates every two
// banks of seats, including the first one from the original office.
const start = 7;
const pitch = 2.12;
const aisle = 1.36;
const depth = 5.84;
const colors = [0x367f76, 0xc76846, 0x637fa6, 0xc08a34, 0x9071a2, 0x718c48];

export function wingLayout(staff) {
  const teams = new Map();
  for (const { id, group } of staff
    .filter((p) => p.id >= 10)
    .sort((a, b) => a.id - b.id)) {
    if (!teams.has(group)) teams.set(group, []);
    teams.get(group).push(id);
  }
  const seats = new Map();
  const benches = [];
  if (!teams.size) return { seats, benches, width: 0, end: start };

  // Keep the team together even if its members joined out of order.
  // Limit each uninterrupted table to three people per side.
  const blocks = [];
  let team = 0;
  for (const [group, ids] of teams) {
    const color = colors[team++ % colors.length];
    const count = Math.ceil(ids.length / 6);
    for (let i = 0; i < count; i++) {
      const part = ids.slice(
        Math.floor((i * ids.length) / count),
        Math.floor(((i + 1) * ids.length) / count),
      );
      const width = Math.ceil(part.length / 2) * pitch + 0.12;
      blocks.push({ group, color, width, ids: part });
    }
  }
  const length = blocks.reduce((sum, b) => sum + b.width + aisle, 0);
  const desired = Math.max(12, Math.sqrt(length * depth * 1.5));
  const rows = [];
  for (const block of blocks) {
    let row = rows.at(-1);
    if (!row || row.width + aisle + block.width > desired) {
      row = { width: 0, blocks: [] };
      rows.push(row);
    }
    if (row.blocks.length) row.width += aisle;
    row.width += block.width;
    row.blocks.push(block);
  }
  const width = Math.max(6, ...rows.map((row) => row.width + 2 * aisle));
  for (const [i, row] of rows.entries()) {
    const z = start + aisle / 2 + depth * (i + 0.5);
    // Reverse alternate rows so a large team continues on the near end.
    let left = -row.width / 2;
    for (const { group, color, width, ids } of row.blocks) {
      const x = (left + width / 2) * (i % 2 ? -1 : 1);
      benches.push({ group, color, width, x, z });
      left += width + aisle;
      const split = Math.ceil(ids.length / 2);
      for (const [side, line] of [
        ids.slice(0, split),
        ids.slice(split),
      ].entries()) {
        line.forEach((id, j) =>
          seats.set(id, {
            x: x + pitch * (j - (line.length - 1) / 2),
            z: z + (side ? 1.69 : -1.69),
            angle: side ? Math.PI : 0,
            color,
          }),
        );
      }
    }
  }
  return {
    seats,
    benches,
    width,
    start,
    end: start + depth * rows.length + aisle,
  };
}

export function wingPose(layout, agent) {
  const seat = layout.seats.get(agent.id);
  if (!seat) return;
  const action = ["running", "planned"].includes(agent.state)
    ? "type"
    : ["queued", "blocked", "review", "cancelling", "uncertain"].includes(
          agent.state,
        )
      ? "check"
      : "sip";
  return {
    x: seat.x,
    z: seat.z,
    angle: seat.angle,
    y: 0,
    action,
    place: "desks",
    sit: 1,
    carry: action === "sip",
  };
}
