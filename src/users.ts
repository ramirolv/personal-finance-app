import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Param,
  ParseUUIDPipe,
  Req,
  Res,
  ForbiddenException,
  UnauthorizedException,
  ConflictException,
  NotFoundException,
  HttpException,
  HttpCode,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IsOptional, IsString, Length, Matches, IsBoolean } from 'class-validator';
import type { Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { current } from './identity.js';
import { addDefaultCategories } from './default-categories.js';
import {
  secure,
  needsSetup,
  verify,
  hashPassword,
  digest,
  token,
  options,
  cookie,
} from './security.js';

class Login {
  @IsString() @Length(1, 128) username: string;
  @IsString() @Length(1, 256) password: string;
}
class NewUser {
  @Matches(/^[a-zA-Z0-9._@-]{3,64}$/) username: string;
  @IsString() @Length(15, 256) password: string;
}
class Setup extends NewUser {
  @IsOptional() @IsString() @Length(1, 64) code?: string;
}
class Change {
  @IsString() @Length(1, 256) previous: string;
  @IsString() @Length(15, 256) password: string;
}
class Status {
  @IsBoolean() enabled: boolean;
}
function admin() {
  if (current().role !== 'admin') throw new ForbiddenException('Requiere administrador');
}

@Controller('auth')
export class UsersController {
  constructor(@InjectDataSource() private db: DataSource) {}
  @Get('setup')
  async setupStatus() {
    return { pending: await needsSetup(this.db), requiresCode: secure };
  }
  @Post('setup')
  @HttpCode(204)
  async setup(@Body() data: Setup) {
    await this.db.transaction(async (m) => {
      // Serializa las altas, incluidas las que llegan a otras réplicas.
      await m.query('LOCK TABLE app_users IN SHARE ROW EXCLUSIVE MODE');
      if ((await m.query('SELECT 1 FROM app_users LIMIT 1')).length)
        throw new ConflictException('La configuración ya finalizó. Inicia sesión.');
      if (
        secure &&
        !(
          await m.query('SELECT 1 FROM setup_codes WHERE hash=$1 AND expires_at>now()', [
            digest(data.code?.trim() || ''),
          ])
        ).length
      )
        throw new ForbiddenException('El código de activación no es válido o ha caducado.');
      await m.query(
        `INSERT INTO app_users(id,username,password_hash,role)
 VALUES(COALESCE((SELECT id FROM finance_owners WHERE pending),gen_random_uuid()),$1,$2,'admin')`,
        [data.username, await hashPassword(data.password)],
      );
      await m.query('UPDATE finance_owners SET pending=false WHERE pending');
      await m.query('DELETE FROM setup_codes');
    });
  }
  @Get('me') me() {
    return current();
  }
  @Post('login')
  @HttpCode(204)
  async login(@Body() data: Login, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const name = data.username.trim();
    await this.db.query('DELETE FROM login_limits WHERE until_at<=now()');
    for (const [key, limit] of [
      ['global', 150],
      ['name:' + digest(name.toLowerCase()), 8],
    ] as const) {
      const [row] = await this.db.query(
        `INSERT INTO login_limits VALUES($1,1,now()+interval '5 minutes')
 ON CONFLICT(key) DO UPDATE SET attempts=login_limits.attempts+1 RETURNING attempts`,
        [key],
      );
      if (row.attempts > limit)
        throw new HttpException('Demasiados intentos. Espera cinco minutos.', 429);
    }
    const [u] = await this.db.query(
      'SELECT id,password_hash FROM app_users WHERE enabled AND lower(username)=lower($1)',
      [name],
    );
    if (!(await verify(data.password, u?.password_hash)))
      throw new UnauthorizedException('Usuario o contraseña incorrectos');
    const fresh = randomBytes(32).toString('base64url');
    await this.db.transaction(async (m) => {
      const [valid] = await m.query(
        'SELECT id FROM app_users WHERE id=$1 AND enabled AND password_hash=$2 FOR UPDATE',
        [u.id, u.password_hash],
      );
      if (!valid) throw new UnauthorizedException();
      await m.query(
        "DELETE FROM web_sessions WHERE expires_at<=now() OR last_seen<now()-interval '30 minutes' OR token_hash=$1",
        [token(req)],
      );
      await m.query(
        "INSERT INTO web_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",
        [digest(fresh), u.id],
      );
      await m.query('DELETE FROM login_limits WHERE key=$1', [
        'name:' + digest(name.toLowerCase()),
      ]);
    });
    res.cookie(cookie, fresh, { ...options, maxAge: 28800000 });
  }
  @Post('password')
  @HttpCode(204)
  async change(@Body() data: Change, @Res({ passthrough: true }) res: Response) {
    const { id } = current();
    const [budget] = await this.db.query(
      `INSERT INTO login_limits VALUES($1,1,now()+interval '5 minutes')
 ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN login_limits.until_at<=now() THEN 1 ELSE login_limits.attempts+1 END,
 until_at=CASE WHEN login_limits.until_at<=now() THEN EXCLUDED.until_at ELSE login_limits.until_at END RETURNING attempts`,
      ['change:' + id],
    );
    if (budget.attempts > 8) throw new HttpException('Espera cinco minutos.', 429);
    const [u] = await this.db.query('SELECT password_hash FROM app_users WHERE id=$1', [id]);
    if (!(await verify(data.previous, u.password_hash)))
      throw new ForbiddenException('Contraseña actual incorrecta');
    const hash = await hashPassword(data.password);
    await this.db.transaction(async (m) => {
      const [, count] = await m.query(
        'UPDATE app_users SET password_hash=$1 WHERE id=$2 AND password_hash=$3 AND enabled',
        [hash, id, u.password_hash],
      );
      if (!count) throw new ConflictException();
      await m.query('DELETE FROM web_sessions WHERE user_id=$1', [id]);
    });
    res.clearCookie(cookie, options);
  }
  @Get('users') list() {
    admin();
    return this.db.query('SELECT id,username,role,enabled FROM app_users ORDER BY username');
  }
  @Post('users') async create(@Body() data: NewUser) {
    admin();
    const hash = await hashPassword(data.password);
    return this.db.transaction(async (m) => {
      const [row] = await m.query(
        "INSERT INTO app_users(username,password_hash,role) VALUES($1,$2,'user') ON CONFLICT DO NOTHING RETURNING id,username,role,enabled",
        [data.username, hash],
      );
      if (!row) throw new ConflictException('Usuario ya registrado');
      await addDefaultCategories(m, row.id);
      return row;
    });
  }
  @Patch('users/:id')
  @HttpCode(204)
  async status(@Param('id', ParseUUIDPipe) id: string, @Body() data: Status) {
    admin();
    await this.db.transaction(async (m) => {
      const [, count] = await m.query(
        "UPDATE app_users SET enabled=$1 WHERE id=$2 AND role='user'",
        [data.enabled, id],
      );
      if (!count) throw new NotFoundException();
      await m.query('DELETE FROM web_sessions WHERE user_id=$1', [id]);
    });
  }
}
