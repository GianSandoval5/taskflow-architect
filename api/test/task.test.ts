import test from 'node:test';
import assert from 'node:assert/strict';
import { TaskService, TaskRepository, Changes } from '../src/tasks/task.service';
import {
  PreconditionFailedException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Task } from '@prisma/client';

function fixture() {
  let current: Task = {
    id: 'one',
    ownerId: 'a',
    title: 'Diseñar',
    description: '',
    priority: 'MEDIUM',
    status: 'PENDING',
    createdAt: new Date(),
    completedAt: null,
    version: 1,
  };
  const repository: TaskRepository = {
    get: async (owner, id) => (owner === current.ownerId && id === current.id ? current : null),
    list: async (owner) => (owner === current.ownerId ? [current] : []),
    create: async (ownerId, data) => ({ ...current, ...data, ownerId }),
    update: async (task, changes: Changes) =>
      (current = { ...task, ...changes, version: task.version + 1 }),
    delete: async () => true,
  };
  return { service: new TaskService(repository), repository };
}
test('create assigns the owner from the session', async () => {
  const { service } = fixture();
  assert.equal((await service.create('b', { title: 'Plan' })).ownerId, 'b');
});
test('list scopes by owner', async () => {
  const { service } = fixture();
  assert.deepEqual(await service.list('b'), []);
  assert.equal((await service.list('a')).length, 1);
});
test('foreign ids are indistinguishable from missing tasks', async () => {
  const { service } = fixture();
  await assert.rejects(service.update('b', 'one', { status: 'DONE' }), NotFoundException);
  await assert.rejects(service.delete('b', 'one'), NotFoundException);
  await assert.rejects(service.get('a', 'unknown'), NotFoundException);
});
test('completion is stable on repeat and cleared on reopen', async () => {
  const { service } = fixture();
  const first = await service.update('a', 'one', { status: 'DONE' });
  assert.ok(first.completedAt instanceof Date);
  assert.equal(
    (await service.update('a', 'one', { status: 'DONE' })).completedAt,
    first.completedAt,
  );
  assert.equal((await service.update('a', 'one', { status: 'IN_PROGRESS' })).completedAt, null);
});
test('empty patch is rejected', async () => {
  await assert.rejects(fixture().service.update('a', 'one', {}), BadRequestException);
});
test('concurrent writes cannot silently overwrite another version', async () => {
  const { service, repository } = fixture();
  repository.update = async () => null;
  repository.delete = async () => false;
  await assert.rejects(service.update('a', 'one', { priority: 'HIGH' }), ConflictException);
  await assert.rejects(service.delete('a', 'one'), ConflictException);
});
test('an old form cannot change or delete a newer task', async () => {
  const { service } = fixture();
  await service.update('a', 'one', { title: 'Nueva versión' }, 1);
  await assert.rejects(
    service.update('a', 'one', { title: 'Antigua' }, 1),
    PreconditionFailedException,
  );
  await assert.rejects(service.delete('a', 'one', 1), PreconditionFailedException);
  assert.equal((await service.get('a', 'one')).title, 'Nueva versión');
  await service.delete('a', 'one', 2);
});
