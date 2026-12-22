import { describe, expect, it } from 'vitest';
import { announcementUpdateSchema, taskInputSchema, taskPatchSchema } from '../src';

describe('schémas de modification', () => {
  it('ne complète pas les champs absents d’une tâche', () => {
    expect(taskPatchSchema.parse({ title: 'Réviser' })).toEqual({ title: 'Réviser' });
    expect(taskInputSchema.parse({ title: 'Réviser' })).toMatchObject({
      priority: 'normal',
      status: 'todo',
    });
  });

  it('refuse une annonce sans modification', () => {
    expect(announcementUpdateSchema.safeParse({}).success).toBe(false);
    expect(announcementUpdateSchema.parse({ active: false })).toEqual({ active: false });
  });
});
