import { mergeScene } from "./office.mjs";

export function runPath(project, run) {
  if (
    typeof project !== "string" ||
    !/^[a-z][a-z0-9-]{0,47}$/.test(project) ||
    typeof run !== "string" ||
    !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(
      run,
    )
  )
    throw new Error("INVALID_SCOPE");
  return "/projects/" + project + "/runs/" + run + "/events";
}

export function subscribe(path, publish, Source = EventSource) {
  const source = new Source(path);
  let closed = false,
    last;
  function stop() {
    closed = true;
    source.close();
    last = undefined;
  }
  function deny() {
    if (closed) return;
    stop();
    publish(null);
  }
  source.onerror = deny;
  source.onmessage = ({ data }) => {
    if (closed) return;
    let next;
    try {
      const raw = JSON.parse(data);
      if (
        !Array.isArray(raw) ||
        raw.length > 100 ||
        raw.some((row) => row?.desk > 100 || row?.version > 2147483647)
      )
        throw new Error("INVALID_SCENE");
      const snapshot = mergeScene(raw);
      const merged = mergeScene(last ?? [], snapshot);
      const byDesk = new Map(merged.map((entry) => [entry.desk, entry]));
      next = snapshot.map((entry) => byDesk.get(entry.desk));
    } catch {
      deny();
      return;
    }
    if (JSON.stringify(next) === JSON.stringify(last)) return;
    last = next;
    publish(next);
  };
  return stop;
}

// Compare visible, confirmed objectives. Never replay old items on first
// connection or when a previously hidden floor becomes accessible.
export function delegations(project) {
  let previous = new Map(),
    user;
  return (board) => {
    if (board.project !== project || !Array.isArray(board.floors))
      throw new Error("INVALID_SCOPE");
    if (user !== board.user) previous.clear();
    user = board.user;
    const current = new Map();
    for (const { number, items, expired } of board.floors) {
      if (expired) continue;
      if (
        !Number.isSafeInteger(number) ||
        number < 0 ||
        current.has(number) ||
        !Array.isArray(items)
      )
        throw new Error("INVALID_FLOOR");
      const objectives = new Set();
      for (const { id, objective, state } of items) {
        if (objective === true && typeof id === "string" && state !== "done")
          objectives.add(id);
      }
      current.set(number, objectives);
    }
    const visits = [];
    if (previous.has(0) && current.has(0)) {
      for (const [number, items] of current) {
        if (
          number &&
          previous.has(number) &&
          [...items].some((id) => !previous.get(number).has(id))
        )
          visits.push(number);
      }
    }
    previous = current;
    return { levels: [...current.keys()], visits };
  };
}

export function watchFloors(
  project,
  publish,
  request = fetch,
  schedule = setTimeout,
) {
  const projectBoard = delegations(project);
  const page = globalThis.document;
  let timer, session, pending;
  function cancel() {
    clearTimeout(timer);
    pending?.abort();
  }
  function stop() {
    cancel();
    page?.removeEventListener("visibilitychange", visibility);
  }
  function visibility() {
    cancel();
    if (page?.hidden) publish({ suspended: true });
    else read();
  }
  async function read() {
    const controller = new AbortController();
    pending = controller;
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(8000),
    ]);
    try {
      const response = await request("/projects/" + project + "/floors", {
        cache: "no-store",
        redirect: "error",
        signal,
      });
      if (!response.ok) throw new Error("DENIED");
      const csrf = response.headers.get("X-Office-CSRF");
      if (!csrf || (session !== undefined && session !== csrf))
        throw new Error("DENIED");
      const board = await response.json();
      signal.throwIfAborted();
      session = csrf;
      publish(projectBoard(board));
      if (!controller.signal.aborted) timer = schedule(read, 1000);
    } catch {
      if (controller.signal.aborted) return;
      stop();
      publish(null);
    }
  }
  page?.addEventListener("visibilitychange", visibility);
  visibility();
  return stop;
}
