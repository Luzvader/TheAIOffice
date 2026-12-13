const paths = new Map([
  ["office", "/"],
  ["assistant", "/asistente"],
]);
const cases = new Set([
  "dev",
  "sysadmin",
  "soc",
  "finance",
  "personal",
  "web",
  "consulting",
]);
const prefix = "#draft=";
const validId = (value) =>
  typeof value === "string" && /^[a-f0-9]{48}$/.test(value);

function nonce(page) {
  const bytes = page.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function copyDraft(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Reflect.ownKeys(value).length !== 2
  )
    return null;
  const caseId = Object.getOwnPropertyDescriptor(value, "caseId")?.value;
  const prompt = Object.getOwnPropertyDescriptor(value, "prompt")?.value;
  if (
    !cases.has(caseId) ||
    typeof prompt !== "string" ||
    prompt.length > 4000 ||
    !prompt.trim() ||
    !prompt.isWellFormed() ||
    [...prompt].length > 2000
  )
    return null;
  return { caseId, prompt };
}

// Both endpoints close the one-use channel on every exit, including navigation.
function exchange(page, id, destination, start, onMessage) {
  return new Promise((resolve, reject) => {
    const channel = new page.BroadcastChannel("poc-draft-" + id);
    let timer;
    function finish(value) {
      page.clearTimeout(timer);
      page.removeEventListener("pagehide", fail);
      channel.onmessage = channel.onmessageerror = null;
      channel.close();
      if (value) resolve(value);
      else reject(new Error("DRAFT_UNAVAILABLE"));
    }
    const fail = () => finish(null);
    const post = (message) => channel.postMessage({ ...message, destination });
    try {
      page.addEventListener("pagehide", fail);
      timer = page.setTimeout(fail, 5000);
      channel.onmessageerror = fail;
      channel.onmessage = ({ origin, data }) => {
        if (
          origin !== page.location.origin ||
          data?.destination !== destination
        )
          return;
        try {
          onMessage(data, post, finish);
        } catch {
          fail();
        }
      };
      start(post);
    } catch {
      fail();
    }
  });
}

export async function sendDraft(destination, draft) {
  try {
    const page = window;
    const path = paths.get(destination);
    const snapshot = copyDraft(draft);
    if (!path || !snapshot) return false;
    const id = nonce(page);
    let receiver, receipt;
    return await exchange(
      page,
      id,
      destination,
      () => {
        // With noopener, even a successful open can return null. Wait for the ack.
        page.open(path + prefix + id, "_blank", "noopener,noreferrer");
      },
      (message, post, finish) => {
        if (
          !receiver &&
          message.type === "ready" &&
          validId(message.receiver)
        ) {
          receiver = message.receiver;
          receipt = nonce(page);
          post({ type: "draft", receiver, receipt, draft: snapshot });
        } else if (
          receipt &&
          message.type === "ack" &&
          message.receiver === receiver &&
          message.receipt === receipt
        ) {
          finish(true);
        }
      },
    );
  } catch {
    return false;
  }
}

export function isDraftLink() {
  return globalThis.window?.location.hash.startsWith(prefix) ?? false;
}

export async function receiveDraft(destination) {
  if (!isDraftLink()) return null;
  const page = window;
  const { pathname, search, hash } = page.location;
  page.history.replaceState(null, "", pathname + search);
  const id = hash.slice(prefix.length);
  if (!validId(id) || paths.get(destination) !== pathname)
    throw new Error("INVALID_DRAFT_LINK");
  const receiver = nonce(page);
  return exchange(
    page,
    id,
    destination,
    (post) => post({ type: "ready", receiver }),
    (message, post, finish) => {
      if (message.type !== "draft" || message.receiver !== receiver) return;
      const draft = copyDraft(message.draft);
      if (!draft || !validId(message.receipt)) return finish(null);
      post({ type: "ack", receiver, receipt: message.receipt });
      finish(draft);
    },
  );
}
