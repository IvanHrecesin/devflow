import { describe, expect, it } from 'vitest';
import { diffFields } from './activity.service.js';

describe('diffFields', () => {
  it('reports changed fields only and ignores absent ones', () => {
    expect(
      diffFields(
        { title: 'A', priority: 'LOW', labels: ['x'], dueDate: null },
        { title: 'B', priority: 'LOW', labels: ['x'], dueDate: undefined },
      ),
    ).toEqual({ title: { from: 'A', to: 'B' } });
  });

  it('compares arrays and objects by content', () => {
    expect(diffFields({ labels: ['a', 'b'] }, { labels: ['a', 'b'] })).toEqual({});
    expect(diffFields({ assignee: { id: '1' } }, { assignee: null })).toEqual({
      assignee: { from: { id: '1' }, to: null },
    });
  });

  it('hides the contents of opaque fields', () => {
    expect(diffFields({ description: 'old' }, { description: 'new' }, ['description'])).toEqual({
      description: { from: null, to: null },
    });
  });
});
