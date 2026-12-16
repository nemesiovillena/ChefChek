import "reflect-metadata";
import {
  IsInt,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  validateSync,
} from "class-validator";
import { Type, plainToInstance } from "class-transformer";
import { toSpanishMessages } from "./spanish-validation-messages";

class Line {
  @IsInt()
  @Min(1)
  quantity!: number;
}

class Dto {
  @IsNumber()
  price!: number;

  @IsString()
  @MaxLength(5, { message: "El nombre es demasiado largo" })
  name!: string;

  @Max(30)
  days!: number;

  @ValidateNested({ each: true })
  @Type(() => Line)
  lines!: Line[];
}

const run = (plain: object) =>
  toSpanishMessages(
    validateSync(plainToInstance(Dto, plain), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );

describe("toSpanishMessages", () => {
  it("traduce las reglas por defecto con el nombre del campo y sus límites", () => {
    const msgs = run({ price: "x", name: "ok", days: 40, lines: [] });
    expect(msgs).toContain("«price» debe ser un número");
    expect(msgs).toContain("«days» no puede ser mayor que 30");
  });

  it("conserva los mensajes propios del DTO", () => {
    expect(run({ price: 1, name: "demasiado", days: 1, lines: [] })).toEqual([
      "El nombre es demasiado largo",
    ]);
  });

  it("traduce los campos anidados y los que sobran", () => {
    const msgs = run({
      price: 1,
      name: "a",
      days: 1,
      lines: [{ quantity: 0 }],
      extra: 1,
    });
    expect(msgs).toContain("«lines.0.quantity» no puede ser menor que 1");
    expect(msgs).toContain("«extra» no se admite aquí");
    expect(msgs.some((m) => /must|should/.test(m))).toBe(false);
  });
});
