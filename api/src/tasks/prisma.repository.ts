import { Injectable } from '@nestjs/common';
import { Prisma, Task } from '@prisma/client';
import { Database } from '../infra/database';
import { TaskRepository, NewTask, Changes } from './task.service';

function enqueue(
  tx: Prisma.TransactionClient,
  task: Task,
  action: 'created' | 'updated' | 'deleted',
) {
  const { id, ownerId, version, status, createdAt, completedAt } = task;
  const payload = {
    taskId: id,
    ownerId,
    version: action === 'deleted' ? version + 1 : version,
    action,
    status,
    createdAt: createdAt.toISOString(),
    completedAt: completedAt?.toISOString() ?? null,
  };
  return tx.outbox.create({ data: { payload } });
}
@Injectable()
export class PrismaTaskRepository implements TaskRepository {
  constructor(private readonly db: Database) {}
  list(ownerId: string) {
    return this.db.task.findMany({
      where: { ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }
  get(ownerId: string, id: string) {
    return this.db.task.findUnique({ where: { id, ownerId } });
  }
  create(ownerId: string, input: NewTask) {
    return this.db.$transaction(async (tx) => {
      const saved = await tx.task.create({ data: { ...input, ownerId } });
      await enqueue(tx, saved, 'created');
      return saved;
    });
  }
  update({ id, ownerId, version }: Task, changes: Changes) {
    return this.db.$transaction(async (tx) => {
      const [saved] = await tx.task.updateManyAndReturn({
        where: { id, ownerId, version },
        data: { ...changes, version: { increment: 1 } },
      });
      if (!saved) return null;
      await enqueue(tx, saved, 'updated');
      return saved;
    });
  }
  delete(current: Task) {
    const { id, ownerId, version } = current;
    return this.db.$transaction(async (tx) => {
      const { count } = await tx.task.deleteMany({ where: { id, ownerId, version } });
      if (!count) return false;
      await enqueue(tx, current, 'deleted');
      return true;
    });
  }
}
