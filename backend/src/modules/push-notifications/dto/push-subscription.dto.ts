import {
  IsBoolean,
  IsIn,
  IsString,
  Length,
  Matches,
  MaxLength,
} from "class-validator";

export const PUSH_PLATFORMS = ["IOS", "ANDROID", "DESKTOP"] as const;
const BASE64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export class PushEndpointDto {
  @IsString()
  @MaxLength(2048)
  endpoint: string;
}

export class RegisterPushDto extends PushEndpointDto {
  @IsString()
  @Length(80, 100)
  @Matches(BASE64URL)
  p256dh: string;

  @IsString()
  @Length(20, 30)
  @Matches(BASE64URL)
  auth: string;

  @IsIn(PUSH_PLATFORMS)
  platform: (typeof PUSH_PLATFORMS)[number];
}

export class RenamePushDto {
  @IsString()
  @Length(1, 40)
  name: string;
}

export class PushPreferencesDto {
  @IsBoolean()
  entry: boolean;

  @IsBoolean()
  exit: boolean;

  @IsBoolean()
  approvals: boolean;

  @IsBoolean()
  schedule: boolean;
}
