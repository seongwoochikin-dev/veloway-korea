import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: mock }));
import { listCommunityRoutes, listSavedRoutes } from './communityApi';

function query(data: unknown[], error: unknown = null) {
  const result = Promise.resolve({ data, error });
  const builder = { select: vi.fn(), limit: vi.fn(), order: vi.fn(), eq: vi.fn(), in: vi.fn(), then: result.then.bind(result) };
  for (const name of ['select', 'limit', 'order', 'eq', 'in'] as const) builder[name].mockReturnValue(builder);
  return builder;
}

beforeEach(() => mock.from.mockReset());

describe('community activity', () => {
  it('requests only the signed-in user activity on the visible routes', async () => {
    const feed = query([{ id: 'a', like_count: 4 }, { id: 'b', like_count: 9 }]);
    const likes = query([{ route_id: 'b' }]);
    const bookmarks = query([{ route_id: 'a' }]);
    mock.from.mockReturnValueOnce(feed).mockReturnValueOnce(likes).mockReturnValueOnce(bookmarks);
    expect(await listCommunityRoutes('latest', 'rider')).toEqual([
      { id: 'a', like_count: 4, likedByMe: false, bookmarkedByMe: true },
      { id: 'b', like_count: 9, likedByMe: true, bookmarkedByMe: false },
    ]);
    for (const activity of [likes, bookmarks]) {
      expect(activity.eq).toHaveBeenCalledWith('user_id', 'rider');
      expect(activity.in).toHaveBeenCalledWith('route_id', ['a', 'b']);
    }
  });

  it('does not request personal activity for a guest or an empty feed', async () => {
    mock.from.mockReturnValue(query([{ id: 'a' }]));
    expect(await listCommunityRoutes()).toEqual([{ id: 'a' }]);
    expect(mock.from).toHaveBeenCalledTimes(1);
    mock.from.mockClear().mockReturnValue(query([]));
    expect(await listCommunityRoutes('latest', 'rider')).toEqual([]);
    expect(mock.from).toHaveBeenCalledTimes(1);
  });

  it('does not present a failed activity lookup as an unselected button', async () => {
    const failure = { code: 'connection_failed' };
    mock.from.mockReturnValueOnce(query([{ id: 'a' }])).mockReturnValueOnce(query([], failure)).mockReturnValueOnce(query([]));
    await expect(listCommunityRoutes('latest', 'rider')).rejects.toEqual(failure);
  });

  it('marks bookmarked routes as saved', async () => {
    mock.from.mockReturnValueOnce(query([{ id: 'a' }]));
    expect(await listSavedRoutes()).toEqual([{ id: 'a', bookmarkedByMe: true }]);
  });
});
