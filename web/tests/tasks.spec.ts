import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test('registro, reporte, CSV y eliminación en pantalla móvil', async ({ page }) => {
  const email = randomUUID() + '@example.org';
  const password = randomUUID();
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('Tu lista está vacía')).toBeVisible();
  await expect(page.getByText('En línea')).toBeVisible();
  await page.getByRole('button', { name: 'Nueva tarea' }).click();
  await page.getByLabel('Título').fill('Validar tablero');
  await page.getByLabel('Prioridad').selectOption('HIGH');
  await page.getByRole('button', { name: 'Crear tarea' }).click();
  await page.getByLabel('Estado de Validar tablero').selectOption('IN_PROGRESS');
  await expect(page.getByLabel('Estado de Validar tablero')).toHaveValue('IN_PROGRESS');
  await page.getByLabel('Completar Validar tablero').click();
  await expect(page.getByText('Tarea completada', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reporte' }).click();
  await expect(page.getByText('100%')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CSV' }).click();
  expect((await download).suggestedFilename()).toBe('taskflow.csv');
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Modo oscuro' }).click();
  await page.getByRole('button', { name: 'Eliminar Validar tablero' }).click();
  await page.getByRole('button', { name: 'Eliminar', exact: true }).click();
  await expect(page.getByText('Tu lista está vacía')).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page.getByText('Inicia sesión')).toBeVisible();
  await page.locator('[name=email]').fill(email);
  await page.locator('[name=password]').fill(password);
  await page.getByRole('button', { name: 'Ingresar' }).click();
  await expect(page.getByText('Tu lista está vacía')).toBeVisible();
});

test('dos pestañas reciben cambios y protegen la versión que se está editando', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await page.locator('[name=email]').fill(randomUUID() + '@example.org');
  await page.locator('[name=password]').fill(randomUUID());
  await page.getByRole('button', { name: 'Crear cuenta' }).click();
  await expect(page.getByText('En línea')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await expect(other.getByText('En línea')).toBeVisible();
  await page.getByRole('button', { name: 'Nueva tarea' }).click();
  await page.getByLabel('Título').fill('Concurrencia');
  await page.getByRole('button', { name: 'Crear tarea' }).click();
  await other.getByLabel('Editar Concurrencia').click();
  await other.getByLabel('Título').fill('Cambio anterior');
  await page.getByLabel('Completar Concurrencia').click();
  await expect(page.getByLabel('Reabrir Concurrencia')).toBeVisible();
  await other.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(other.getByRole('alert')).toContainText('cambió en otra ventana');
  await other.getByRole('button', { name: 'Cancelar' }).click();
  await expect(other.getByLabel('Reabrir Concurrencia')).toBeVisible();
});
