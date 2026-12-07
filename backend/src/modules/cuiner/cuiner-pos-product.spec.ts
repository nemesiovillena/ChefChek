import { cuinerDishToPosProduct } from "./cuiner-pos-product";

describe("cuinerDishToPosProduct", () => {
  it("lleva al catálogo del TPV los platos con precio, peso y marcas", () => {
    const pos = cuinerDishToPosProduct({
      tipo: "P",
      producto: "00200",
      nombre: "QUISQUILLA",
      familia: "MARISCO",
      precios: { mesas: 200, terraza: 200, barra: null },
      peso: true,
      precioLibre: false,
      ocultar: false,
      enCarta: true,
    });
    expect(pos?.update).toEqual({
      name: "QUISQUILLA",
      family: "MARISCO",
      prices: { mesas: 200, terraza: 200 },
      byWeight: true,
      openPrice: false,
      hidden: false,
      inCatalog: true,
    });
    expect(pos?.create).toEqual(pos?.update);
  });

  it("también los menús", () => {
    expect(
      cuinerDishToPosProduct({
        tipo: "M",
        producto: "00015",
        nombre: "MENU DEL DIA",
      }),
    ).not.toBeNull();
  });

  it("deja fuera ingredientes y modificadores", () => {
    expect(
      cuinerDishToPosProduct({
        tipo: "I",
        producto: "00001",
        nombre: "SIN SAL",
      }),
    ).toBeNull();
  });

  it("un conector antiguo sin precios ni marcas no borra los que ya hay", () => {
    const pos = cuinerDishToPosProduct({
      tipo: "P",
      producto: "00010",
      nombre: "CROQUETAS",
    });
    expect(pos?.update).toEqual({ name: "CROQUETAS" });
  });

  it("un plato que salió de la carta vigente queda marcado", () => {
    const pos = cuinerDishToPosProduct({
      tipo: "P",
      producto: "00011",
      nombre: "VIEJO",
      enCarta: false,
    });
    expect(pos?.update.inCatalog).toBe(false);
  });
});
