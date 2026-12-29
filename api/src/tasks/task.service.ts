import {
  PreconditionFailedException,
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import type { Task, Priority, Status } from '@prisma/client';

export type NewTask = { title: string; description?: string; priority?: Priority };
export type Patch = Partial<NewTask> & { status?: Status };
export type Changes = Patch & { completedAt?: Date | null };

// Every mutation stores the corresponding event within the same transaction.
export abstract class TaskRepository {
  abstract list(ownerId: string): Promise<Task[]>;
  abstract get(ownerId: string, id: string): Promise<Task | null>;
  abstract create(ownerId: string, input: NewTask): Promise<Task>;
  abstract update(current: Task, changes: Changes): Promise<Task | null>;
  abstract delete(current: Task): Promise<boolean>;
}

@Injectable()
export class TaskService {
  constructor(private readonly repository: TaskRepository) {}
  list(ownerId: string) {
    return this.repository.list(ownerId);
  }
  create(ownerId: string, data: NewTask) {
    return this.repository.create(ownerId, data);
  }
  async get(ownerId: string, id: string) {
    const task = await this.repository.get(ownerId, id);
    if (!task) throw new NotFoundException('Tarea no encontrada.');
    return task;
  }
  async update(ownerId: string, id: string, patch: Patch, expected?: number) {
    if (!Object.values(patch).some((value) => value !== undefined))
      throw new BadRequestException('Indica al menos un cambio.');
    const task = await this.get(ownerId, id);
    this.ensureCurrent(task, expected);
    const changes: Changes = { ...patch };
    if (patch.status && patch.status !== task.status) {
      changes.completedAt = patch.status === 'DONE' ? new Date() : null;
    }
    const updated = await this.repository.update(task, changes);
    if (!updated) throw this.conflict();
    return updated;
  }
  async delete(ownerId: string, id: string, expected?: number) {
    const task = await this.get(ownerId, id);
    this.ensureCurrent(task, expected);
    if (!(await this.repository.delete(task))) throw this.conflict();
  }
  private ensureCurrent(task: Task, expected?: number) {
    if (expected !== undefined && expected !== task.version)
      throw new PreconditionFailedException(
        'Esta tarea cambió en otra ventana. Cierra el formulario y revisa la última versión.',
      );
  }
  private conflict() {
    return new ConflictException('La tarea cambió. Actualiza la lista y vuelve a intentar.');
  }
}
