import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateClienteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  nit_cedula!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  apellidos?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  direccion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  referencia?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  barrio?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  ciudad?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefono?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(120)
  correo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  punto_venta?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @IsOptional()
  @IsBoolean()
  horeca?: boolean;

  /** Fundación (excluyente con HORECA); se propaga a las direcciones alternas. */
  @IsOptional()
  @IsBoolean()
  fundacion?: boolean;

  @IsOptional()
  @IsBoolean()
  direccion_incorrecta?: boolean;

  /** El nombre registrado no corresponde a la cédula (validación ADRES). */
  @IsOptional()
  @IsBoolean()
  no_confiable?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  no_confiable_motivo?: string;

  /** La cédula se validó contra ADRES al guardar (registra la fecha). */
  @IsOptional()
  @IsBoolean()
  cedula_validada?: boolean;

  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  /** Días en que se puede despachar al cliente HORECA (lun..dom). */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  dias_despacho?: string[];

  /** Vendedor de Siesa asignado al cliente (informativo). */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  vendedor_asignado?: string;
}
