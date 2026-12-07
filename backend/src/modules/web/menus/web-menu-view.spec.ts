import { WebMenu, WebMenuGroup } from "@prisma/client";
import { toMenuView, toPublicDetail, toPublicMenus } from "./web-menu-view";

const today = new Date("2026-12-07T12:00:00Z");
const menu = (over: Partial<WebMenu>): WebMenu =>
  ({
    id: "m1",
    tenantId: "t",
    groupId: null,
    name: "Degustación",
    slug: "degustacion",
    label: null,
    photoUrl: null,
    posProductId: null,
    manualPrice: null,
    availabilityTag: null,
    info: null,
    schedule: null,
    weekDays: [],
    startDate: null,
    endDate: null,
    descriptionHtml: "<p>Todo</p>",
    pdfUrl: null,
    visible: true,
    order: 0,
    translations: {},
    createdAt: today,
    updatedAt: today,
    ...over,
  }) as WebMenu;
const group = (over: Partial<WebMenuGroup>): WebMenuGroup =>
  ({
    id: "g1",
    tenantId: "t",
    name: "Grupos",
    description: null,
    passwordHash: null,
    visible: true,
    order: 0,
    translations: {},
    createdAt: today,
    updatedAt: today,
    ...over,
  }) as WebMenuGroup;
const pos = {
  id: "p",
  code: "00027",
  name: "MENU",
  prices: { mesas: 35 },
  byWeight: false,
  inCatalog: true,
  hidden: false,
};

describe("vista de los menús de la web", () => {
  it("toma el precio del TPV salvo que se escriba en ChefChek, y avisa si difiere", () => {
    expect(toMenuView(menu({}), pos, today).price.amount).toBe(35);
    const v = toMenuView(menu({ manualPrice: 38 as never }), pos, today);
    expect(v.price).toMatchObject({
      amount: 38,
      source: "chefchek",
      posAmount: 35,
    });
    expect(v.differsFromPos).toBe(true);
  });

  it("no publica un menú oculto, caducado o con el menú del TPV de baja", () => {
    expect(toMenuView(menu({ visible: false }), null, today).published).toBe(
      false,
    );
    expect(
      toMenuView(menu({ endDate: new Date("2026-12-06") }), null, today)
        .published,
    ).toBe(false);
    expect(
      toMenuView(menu({ endDate: new Date("2026-12-07") }), null, today)
        .published,
    ).toBe(true);
    expect(
      toMenuView(menu({}), { ...pos, inCatalog: false }, today).published,
    ).toBe(false);
  });

  it("los grupos con contraseña salen bloqueados y sin sus menús", () => {
    const views = [
      toMenuView(menu({ id: "a", slug: "a" }), null, today),
      toMenuView(menu({ id: "b", slug: "b", groupId: "g1" }), null, today),
      toMenuView(menu({ id: "c", slug: "c", groupId: "g2" }), null, today),
      toMenuView(menu({ id: "d", slug: "d", groupId: "g3" }), null, today),
    ];
    const out = toPublicMenus(
      [
        group({}),
        group({ id: "g2", passwordHash: "x" }),
        group({ id: "g3", visible: false }),
      ],
      views,
    );
    expect(out.menus.map((m) => m.slug)).toEqual(["a"]);
    expect(
      out.groups.map((g) => [g.id, g.locked, g.menus.map((m) => m.slug)]),
    ).toEqual([
      ["g1", false, ["b"]],
      ["g2", true, []],
    ]);
  });

  it("la API pública no lleva ids internos, datos del TPV ni el hash", () => {
    const detail = toPublicDetail(
      toMenuView(menu({ posProductId: "p" }), pos, today),
      false,
    );
    const json = JSON.stringify(detail);
    expect(json).not.toMatch(/"id"|posProduct|tenantId|passwordHash|00027/);
    expect(detail.price).toBe(35);
  });
});
