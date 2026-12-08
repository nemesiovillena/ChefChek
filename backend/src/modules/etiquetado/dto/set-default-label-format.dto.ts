import { IsNotEmpty, IsString } from "class-validator";

/**
 * Formato con el que se imprimen las etiquetas ('thermal:<perfilId>' o preset
 * A4). Lo cambia quien imprime al poner otro rollo, así que no admite vacío:
 * quitar la preferencia sigue siendo cosa de la configuración completa.
 */
export class SetDefaultLabelFormatDto {
  @IsString()
  @IsNotEmpty()
  defaultFormat!: string;
}
