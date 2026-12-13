import test from "node:test";
import assert from "node:assert/strict";
import { officeLayout, roomViews, seatFor } from "../src/view/site.mjs";
import { asset } from "../examples/office.mjs";

test("los puestos y las salas se calculan sobre la capacidad de la planta, sin personas ficticias", () => {
  const office = officeLayout("oficina");
  assert.equal(office.limit, 12);
  assert.equal(office.meetings, 2);
  assert.equal(office.seats.length, 12);
  assert.deepEqual(officeLayout("oficina", 12, 0), office);
  assert.equal(officeLayout("oficina", 6).meetings, 1);
  assert.equal(officeLayout("oficina", 13).meetings, 3);
  assert.equal(officeLayout("oficina", 18).meetings, 3);
  assert.equal(officeLayout("oficina", 100).meetings, 17);
  assert.equal(roomViews(office)[0].id, "all");
  assert.deepEqual(roomViews(office).slice(1), office.rooms);
  assert.equal(office.seats[0].roomId, "ceo");
  for (const desk of [2, 3, 4, 5])
    assert.equal(office.seats[desk - 1].roomId, "desks");
  for (const desk of [6, 7, 8])
    assert.equal(office.seats[desk - 1].roomId, "desks-2");
  assert.equal(seatFor(office, { id: 9 }), undefined);
  assert.equal(seatFor(office, { id: 9 }, true), office.seats[0]);
  assert.equal(seatFor(office, { id: 10, desk: 9 }), office.seats[8]);
  assert.equal(seatFor(office, { id: 3 }), office.seats[2]);
  assert.equal(seatFor(office, { id: 42, desk: 13 }), undefined);
  assert.ok(asset("/site.mjs"));
  assert.equal(asset("/site.d.mts"), undefined);
});

test("el plano conserva el reparto por identidad y distingue oficinas y plantas", () => {
  const key = "identificador-local";
  const designs = new Set();
  for (let n = 0; n < 12; n++) {
    const site = officeLayout(key, 12, n);
    assert.deepEqual(officeLayout(key, 12, n), site);
    assert.ok(!JSON.stringify(site).includes(key));
    designs.add(JSON.stringify(site.rooms));
  }
  assert.equal(designs.size, 12);
  assert.notDeepEqual(
    officeLayout("Estudio").rooms,
    officeLayout("Agencia").rooms,
  );
  for (const n of [1, 5, 8, 12, 100]) {
    const site = officeLayout(key, n);
    assert.deepEqual(officeLayout("otra", n).width, site.width);
    assert.deepEqual(officeLayout("otra", n).depth, site.depth);
  }
  const plan = (floor) =>
    officeLayout(key, 12, floor)
      .rooms.map((r) => r.id)
      .join();
  assert.equal(new Set([0, 1, 2, 3, 4].map(plan)).size, 5);
});

test("cada aumento ensancha y alarga la planta completa con acceso a todas las salas y plazas", () => {
  for (const seed of ["a", "b", "c", "equipo", "turno de día"]) {
    let before;
    for (let n = 1; n <= 100; n++) {
      const s = officeLayout(seed, n, 7);
      if (before) {
        assert.ok(s.width > before.width, n + " ancho");
        assert.ok(s.depth > before.depth, n + " fondo");
      }
      before = s;
      assert.equal(s.meetings, Math.ceil(n / 6));
      assert.equal(
        s.rooms.filter((r) => r.kind === "meeting").length,
        s.meetings,
      );
      assert.equal(s.rooms.filter((r) => r.kind === "ceo").length, 1);
      const lounges = s.rooms.filter((r) => r.kind === "break");
      assert.equal(s.breaks, Math.ceil(n / 12));
      assert.equal(lounges.length, s.breaks);
      assert.equal(
        s.rooms.filter((r) => r.kind === "desks").length,
        s.meetings,
      );
      assert.equal(lounges[0].aisle, 0);
      assert.equal(new Set(lounges.map((r) => r.aisle)).size, s.aisles.length);
      for (const [j, r] of lounges.entries()) {
        assert.equal(r.id, j ? "break-" + (j + 1) : "break");
        assert.equal(r.label, j ? "Descanso " + (j + 1) : "Descanso");
        assert.equal(r.icon, "break");
        assert.equal(r.number, j + 1);
        assert.ok(r.z > r.aisle);
        assert.ok(!s.seats.some((seat) => seat.roomId === r.id));
      }
      assert.equal(s.seats.length, n);
      assert.equal(new Set(s.rooms.map((r) => r.id)).size, s.rooms.length);
      assert.equal(new Set(s.seats.map((p) => p.desk)).size, n);
      assert.ok(Math.abs(s.front - s.back - s.depth) < 1e-6);
      assert.ok(s.lane < s.right && s.aisles[0] === 0);
      for (const [i, r] of s.rooms.entries()) {
        assert.ok(r.w >= 7.6 && r.d >= 5);
        assert.ok(
          r.x - r.w / 2 >= s.left - 1e-6 && r.x + r.w / 2 < s.lane - 0.6,
        );
        assert.ok(
          r.z - r.d / 2 >= s.back - 1e-6 && r.z + r.d / 2 <= s.front + 1e-6,
        );
        assert.ok(s.aisles.includes(r.aisle));
        assert.ok(Math.abs(r.door - r.aisle) >= 0.8);
        assert.ok(Math.abs(Math.abs(r.z - r.door) - r.d / 2) < 1e-6);
        for (const other of s.rooms.slice(0, i)) {
          assert.ok(
            Math.abs(r.x - other.x) >= (r.w + other.w) / 2 - 1e-6 ||
              Math.abs(r.z - other.z) >= (r.d + other.d) / 2 - 1e-6,
          );
        }
      }
      for (const [i, p] of s.seats.entries()) {
        assert.equal(p.desk, i + 1);
        assert.ok([0, Math.PI].includes(p.angle));
        const r = s.rooms.find((r) => r.id === p.roomId);
        assert.equal(r.kind, i === 0 ? "ceo" : "desks");
        assert.ok(
          Math.abs(p.x - r.x) < r.w / 2 - 0.8 &&
            Math.abs(p.z - r.z) < r.d / 2 - 0.8,
        );
        for (const other of s.seats.slice(0, i)) {
          assert.ok(Math.hypot(p.x - other.x, p.z - other.z) > 1.65);
        }
      }
    }
  }
});

test("al cambiar de pasillo no se estira una única mesa a todo el ancho sobrante", () => {
  for (const limit of [
    19,
    24,
    55,
    60,
    ...Array.from({ length: 100 }, (_, i) => i + 1),
  ]) {
    for (const seed of [
      "demo/office/dev",
      "demo/office/consulting",
      "jornada",
      "norte",
      "sur",
    ]) {
      for (const floor of [0, 1, 4]) {
        const site = officeLayout(seed, limit, floor);
        for (const r of site.rooms) {
          assert.ok(
            r.w / r.d <= 2.8,
            [seed, floor, limit, r.id, r.w].join(" "),
          );
        }
        for (const z of site.aisles) {
          for (const upper of [true, false]) {
            const row = site.rooms.filter(
              (r) => r.aisle === z && r.z < z === upper,
            );
            if (!row.length) {
              assert.equal(z, site.aisles.at(-1));
              assert.ok(upper && z - site.aisles.at(-2) < 9);
              continue;
            }
            assert.ok(row.length >= 2);
            let edge = site.left;
            for (const r of row) {
              assert.ok(Math.abs(r.x - r.w / 2 - edge) < 1e-6);
              edge += r.w;
            }
            assert.ok(Math.abs(edge - site.lane + 0.88) < 1e-6);
          }
        }
      }
    }
  }
});

test("cada planta reserva un despacho de RRHH fuera de los puestos numerados", () => {
  for (const floor of [0, 1, 7])
    for (let limit = 1; limit <= 100; limit++) {
      const site = officeLayout("equipo", limit, floor);
      const rooms = site.rooms.filter((r) => r.kind === "hr");
      assert.equal(rooms.length, 1);
      const [hr] = rooms;
      assert.equal(hr.id, "hr");
      assert.equal(hr.label, "RRHH");
      assert.ok(hr.z < hr.aisle);
      assert.ok(!site.seats.some((s) => s.roomId === "hr"));
      assert.equal(site.seats.length, limit);
      const seat = seatFor(site, { id: 3, role: "hr", desk: limit });
      assert.equal(seat.roomId, "hr");
      assert.equal(seat.x, hr.x);
      assert.ok(seat.z < hr.z && seat.z > hr.z - hr.d / 2 + 0.65);
      assert.equal(
        seatFor(site, { id: 3, role: "hr", desk: limit + 1 }),
        undefined,
      );
      assert.equal(
        seatFor(site, { id: 3, team: "RRHH", desk: limit }),
        site.seats.at(-1),
      );
      for (const id of ["ceo", "sun", ...(limit > 6 ? ["moon"] : [])])
        assert.equal(site.rooms.find((r) => r.id === id).aisle, 0);
    }
});

test("el generador rechaza dimensiones o identidades inválidas antes de reservar espacio", () => {
  for (const seed of ["", null, 0, {}, []])
    assert.throws(() => officeLayout(seed), RangeError);
  for (const limit of [0, 101, -1, "12", 1.3, NaN, null, Infinity])
    assert.throws(() => officeLayout("a", limit), RangeError);
  for (const floor of [-1, 0.5, "1", Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => officeLayout("a", 5, floor), RangeError);
});
