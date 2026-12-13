const form = document.querySelector("form");
const entry = document.querySelector("#entry");
const projects = document.querySelector("#projects");
const code = document.querySelector("#code");
const leave = document.querySelector("#leave");
const status = document.querySelector('[role="status"]');

async function access(route, input, token) {
  status.textContent = "";
  form.querySelector("button").disabled = leave.disabled = true;
  let active = false;
  try {
    const response = await fetch(
      route,
      input
        ? {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Office-CSRF": token,
            },
            body: JSON.stringify(input),
          }
        : {},
    );
    if (response.ok && route !== "/logout") {
      const { csrf } = await response.json();
      leave.onclick = () => access("/logout", {}, csrf);
      active = true;
    } else if (!response.ok && input) {
      status.textContent =
        route === "/login"
          ? "Acceso denegado. Solicita un código nuevo."
          : "No se pudo confirmar el cierre. Recarga la página.";
    }
  } catch {
    status.textContent =
      "Sin conexión. Recarga la página para comprobar tu sesión.";
  } finally {
    entry.hidden = active;
    projects.hidden = !active;
    form.querySelector("button").disabled = leave.disabled = false;
    if (input) (active ? projects.querySelector("h1") : code).focus();
  }
}

form.onsubmit = (event) => {
  event.preventDefault();
  const value = code.value.trim();
  code.value = "";
  access("/login", { code: value }, "login");
};
window.addEventListener("pageshow", () => access("/session"));
