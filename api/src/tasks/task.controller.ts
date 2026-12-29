import {
  Headers,
  BadRequestException,
  Controller,
  Get,
  Post,
  Delete,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiCookieAuth,
  PartialType,
} from '@nestjs/swagger';
import { Status, Priority } from '@prisma/client';
import { IsEnum, IsString, Length, MaxLength, ValidateIf } from 'class-validator';
import { Transform } from 'class-transformer';
import { CurrentUser, Session, SessionGuard } from '../auth/session';
import { TaskService } from './task.service';

const VersionHeader = () =>
  ApiHeader({
    name: 'If-Match',
    required: false,
    description: 'Versión numérica entre comillas, por ejemplo "2".',
  });
function version(header?: string) {
  if (header === undefined) return;
  if (!/^"[1-9][0-9]{0,9}"$/.test(header)) throw new BadRequestException('Versión inválida.');
  return Number(header.slice(1, -1));
}
class CreateTask {
  @ApiProperty({ maxLength: 120 })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 120, { message: 'El título debe tener entre 1 y 120 caracteres.' })
  title!: string;
  @ApiPropertyOptional({ maxLength: 1000 })
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @MaxLength(1000)
  description?: string;
  @ApiPropertyOptional({ enum: Priority })
  @ValidateIf((_, v) => v !== undefined)
  @IsEnum(Priority)
  priority?: Priority;
}
class EditTask extends PartialType(CreateTask, { skipNullProperties: false }) {
  @ApiPropertyOptional({ enum: Status })
  @ValidateIf((_, v) => v !== undefined)
  @IsEnum(Status)
  status?: Status;
}

@ApiTags('Tareas')
@ApiCookieAuth()
@UseGuards(SessionGuard)
@Controller('tasks')
export class TaskController {
  constructor(private readonly tasks: TaskService) {}
  @Get() list(@CurrentUser() u: Session) {
    return this.tasks.list(u.sub);
  }
  @Get(':id') get(@CurrentUser() u: Session, @Param('id', ParseUUIDPipe) id: string) {
    return this.tasks.get(u.sub, id);
  }
  @Post() create(@CurrentUser() u: Session, @Body() body: CreateTask) {
    return this.tasks.create(u.sub, body);
  }
  @VersionHeader() @Patch(':id') update(
    @CurrentUser() u: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() patch: EditTask,
    @Headers('if-match') tag?: string,
  ) {
    return this.tasks.update(u.sub, id, patch, version(tag));
  }
  @VersionHeader() @Delete(':id') @HttpCode(204) remove(
    @CurrentUser() u: Session,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('if-match') tag?: string,
  ) {
    return this.tasks.delete(u.sub, id, version(tag));
  }
}
