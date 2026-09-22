import '@/auth/nativeAuthCrypto';
import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import 'react-native-url-polyfill/auto';
import { createSecureStoreAdapter } from './secureStoreAdapter';

export const secureStoreAdapter = createSecureStoreAdapter(SecureStore, {
  supportsLegacyKeys: Platform.OS !== 'android',
});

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
