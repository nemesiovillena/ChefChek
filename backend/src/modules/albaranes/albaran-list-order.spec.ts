import { albaranListOrder } from "./albaran-list-order";

describe("albaranListOrder", () => {
  it("sin orden pedido, por fecha de subida del más reciente al más antiguo", () => {
    expect(albaranListOrder({})).toEqual([{ createdAt: "desc" }]);
  });

  it("ordena por la columna pedida y desempata por fecha de subida", () => {
    expect(albaranListOrder({ sortBy: "total", sortDir: "desc" })).toEqual([
      { total: "desc" },
      { createdAt: "desc" },
    ]);
  });

  it("por proveedor usa su nombre, y por líneas, cuántas tiene", () => {
    expect(albaranListOrder({ sortBy: "supplier" })[0]).toEqual({
      supplier: { name: "asc" },
    });
    expect(albaranListOrder({ sortBy: "lines", sortDir: "desc" })[0]).toEqual({
      lines: { _count: "desc" },
    });
  });

  it("los albaranes sin número van al final", () => {
    expect(albaranListOrder({ sortBy: "albaranNumber" })[0]).toEqual({
      albaranNumber: { sort: "asc", nulls: "last" },
    });
  });
});
