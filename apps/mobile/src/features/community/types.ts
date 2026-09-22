export type CommunityRoute = {
  id: string;
  name: string;
  description: string;
  difficulty: 'easy' | 'moderate' | 'hard';
  preset: 'balanced' | 'safer' | 'low_climb' | 'paved';
  region: string;
  owner: { display_name: string | null; avatar_url: string | null } | null;
  stats: { distance_meters: number; ascent_meters: number; safety_score: number | null; verified?: boolean } | null;
  like_count: number;
  likedByMe?: boolean;
  bookmarkedByMe?: boolean;
  created_at: string;
};
