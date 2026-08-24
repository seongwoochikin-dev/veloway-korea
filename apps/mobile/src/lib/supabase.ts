import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import 'react-native-url-polyfill/auto';
import { splitUtf8 } from './secureChunks';

export const secureStoreAdapter = {
  async getItem(key: string): Promise<string | null> {
    const chunkCount = Number(await SecureStore.getItemAsync(`${key}:chunks`));
    if (!Number.isInteger(chunkCount) || chunkCount <= 0) return SecureStore.getItemAsync(key);
    const chunks = await Promise.all(
      Array.from({ length: chunkCount }, (_, index) => SecureStore.getItemAsync(`${key}:${index}`)),
    );
    return chunks.every((chunk) => chunk !== null) ? chunks.join('') : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await this.removeItem(key);
    const chunks = splitUtf8(value);
    try {
      await Promise.all(chunks.map((chunk, index) => SecureStore.setItemAsync(`${key}:${index}`, chunk)));
      await SecureStore.setItemAsync(`${key}:chunks`, String(chunks.length));
    } catch (error) {
      await Promise.allSettled([
        ...chunks.map((_, index) => SecureStore.deleteItemAsync(`${key}:${index}`)),
        SecureStore.deleteItemAsync(`${key}:chunks`),
      ]);
      throw error;
    }
  },
  async removeItem(key: string): Promise<void> {
    const chunkCount = Number(await SecureStore.getItemAsync(`${key}:chunks`));
    if (Number.isInteger(chunkCount) && chunkCount > 0) {
      await Promise.all(
        Array.from({ length: chunkCount }, (_, index) => SecureStore.deleteItemAsync(`${key}:${index}`)),
      );
    }
    await Promise.all([SecureStore.deleteItemAsync(`${key}:chunks`), SecureStore.deleteItemAsync(key)]);
  },
};

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '';

export const isSupabaseConfigured = Boolean(url && publishableKey);
export const supabase = createClient(url || 'https://placeholder.invalid', publishableKey || 'placeholder', {
  auth: {
    storage: secureStoreAdapter,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});
