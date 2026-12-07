import { snapshotSchema } from './snapshot.schema.js';

describe('snapshotSchema', () => {
  it('fills defaults', () => {
    const s = snapshotSchema.parse({ code: 'print(1)' });
    expect(s).toEqual({ title: 'Untitled solution', code: 'print(1)', inputs: {}, steps: [], prefs: {}, plainFirst: false });
  });

  it('rejects oversized code', () => {
    expect(snapshotSchema.safeParse({ code: 'x'.repeat(50_001) }).success).toBe(false);
  });

  it('rejects steps without text', () => {
    expect(snapshotSchema.safeParse({ code: '', steps: [{ text: ' ', lines: [1] }] }).success).toBe(false);
  });
});
