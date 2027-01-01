import './env.js';
import { DataSource } from 'typeorm';
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { fileURLToPath } from 'node:url';
import { AppModule } from './app.module.js';
import { loadConfig } from './config.js';
import { migrate } from './db/options.js';
import { security, prepareSetup } from './security.js';

const config = loadConfig();
await migrate(config);

const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config));
app.disable('x-powered-by');
const db = app.get(DataSource);
await prepareSetup(db);
app.use(security(db));
app.useStaticAssets(fileURLToPath(new URL('./public', import.meta.url)));
app.useGlobalPipes(
  new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
);
app.enableShutdownHooks();
// La instalación local sin código de activación no debe exponerse a la red.
await app.listen(config.port, process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
