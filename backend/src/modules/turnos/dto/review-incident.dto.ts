import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** Incidencia de «Por corregir» que gerencia da por buena. */
export class ReviewIncidentDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  employeeId: string;

  /** Clave de la incidencia tal como llega en la lista. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  key: string;
}
