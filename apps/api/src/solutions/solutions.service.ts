import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { Snapshot } from '../common/snapshot.schema.js';
import { hashToken, newEditToken, tokenMatches } from '../common/tokens.js';
import { Solution } from './solution.entity.js';

export type SolutionView = Omit<Solution, 'editTokenHash'>;

@Injectable()
export class SolutionsService {
  constructor(@InjectRepository(Solution) private readonly repo: Repository<Solution>) {}

  async create(input: Snapshot): Promise<{ solution: SolutionView; editToken: string }> {
    const editToken = newEditToken();
    const saved = await this.repo.save(this.repo.create({ ...input, editTokenHash: hashToken(editToken) }));
    const { editTokenHash: _hidden, ...solution } = saved;
    return { solution, editToken };
  }

  async get(id: string): Promise<SolutionView> {
    const found = await this.repo.findOneBy({ id });
    if (!found) throw new NotFoundException('No solution with that id');
    return found;
  }

  async update(id: string, token: string | undefined, input: Snapshot): Promise<SolutionView> {
    await this.authorize(id, token);
    await this.repo.update({ id }, input);
    return this.get(id);
  }

  async remove(id: string, token: string | undefined): Promise<void> {
    await this.authorize(id, token);
    await this.repo.delete({ id });
  }

  private async authorize(id: string, token: string | undefined) {
    const row = await this.repo.createQueryBuilder('s').addSelect('s.editTokenHash').where('s.id = :id', { id }).getOne();
    if (!row) throw new NotFoundException('No solution with that id');
    if (!tokenMatches(token, row.editTokenHash)) throw new ForbiddenException('This edit token does not match the solution');
  }
}
