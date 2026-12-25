import {owner} from './identity.js';
import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsString, Length, Matches } from 'class-validator';
import { DataSource } from 'typeorm';

class CategoryDto {
  @IsIn(['income', 'expense']) type: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 60)
  name: string;
  @IsIn([
    'tag',
    'home',
    'food',
    'bus',
    'health',
    'book',
    'bag',
    'pay',
    'gift',
    'coffee',
    'phone',
    'work',
  ])
  icon: string;
  @Matches(/^#[0-9a-f]{6}$/i) color: string;
  @IsBoolean() archived: boolean;
}

@Controller('api/categories')
export class CategoriesController {
  constructor(@InjectDataSource() private readonly db: DataSource) {}
  @Get() list() {
    return this.db.query('SELECT id,type,name,icon,color,archived FROM categories WHERE owner_id=$1 ORDER BY archived, name',[owner()]);
  }
  @Post() create(@Body() input: CategoryDto) {
    return this.save(input);
  }
  @Put(':id') update(@Param('id', ParseUUIDPipe) id: string, @Body() input: CategoryDto) {
    return this.save(input, id);
  }

  private async save(c: CategoryDto, id?: string) {
    try {
      return await this.db.transaction(async (manager) => {
        const args = [c.type, c.name, c.icon, c.color, c.archived];
        if (!id) {
          const [row] = await manager.query(
            'INSERT INTO categories(type,name,icon,color,archived,owner_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id,name,type,color,archived,icon',
            [...args,owner()],
          );
          return row;
        }
        const [old] = await manager.query(
          'SELECT * FROM categories WHERE id=$1 AND type=$2 AND owner_id=$3 FOR UPDATE',
          [id, c.type,owner()],
        );
        if (!old) throw new NotFoundException('Categoría no encontrada');
        await manager.query(
          'UPDATE categories SET name=$2,icon=$3,color=$4,archived=$5 WHERE type=$1 AND id=$6 AND owner_id=$7',
          [...args, id,owner()],
        );
        if (old.name !== c.name)
          await manager.query('UPDATE transactions SET category=$1 WHERE type=$2 AND category=$3 AND owner_id=$4', [
            c.name,
            c.type,
            old.name,owner(),
          ]);
        return { id, ...c };
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505')
        throw new ConflictException('Ya existe esa categoría. Revisa también las archivadas.');
      throw e;
    }
  }
}
