import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_SERVER } from '../api/transport';
import { xuyuAPI, type APICtx } from '../api/xuyu';
import type { AppearanceMode, ModelInfo, ThinkingEffort, UserProfile } from '../types/xuyu';

export type ResolvedTheme = 'light' | 'dark';

interface SettingsState {
  baseURL: string;
  token: string;
  user: UserProfile | null;
  model: string;
  models: ModelInfo[];
  effort: ThinkingEffort;
  appearance: AppearanceMode;
  resolvedTheme: ResolvedTheme;
  systemPrompt: string;
  voiceId: string;
  hydrated: boolean;

  setBaseURL: (url: string) => void;
  setModel: (model: string) => void;
  setEffort: (effort: ThinkingEffort) => void;
  setAppearance: (mode: AppearanceMode) => void;
  setSystemPrompt: (prompt: string) => void;
  setVoiceId: (id: string) => void;
  applyLogin: (token: string, user: UserProfile) => void;
  updateUser: (user: UserProfile, newToken?: string) => void;
  logout: () => void;
  refreshProfile: () => Promise<UserProfile | null>;
  refreshModels: () => Promise<ModelInfo[]>;
  syncResolvedTheme: () => ResolvedTheme;
  getAPICtx: () => APICtx;
}

function resolveSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function computeResolved(mode: AppearanceMode): ResolvedTheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return resolveSystemTheme();
}

export function applyThemeToDOM(theme: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.style.colorScheme = theme;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      baseURL: DEFAULT_SERVER,
      token: '',
      user: null,
      model: '',
      models: [],
      effort: 'medium',
      appearance: 'system',
      resolvedTheme: computeResolved('system'),
      systemPrompt: '',
      voiceId: 'longxiaoxia_v3',
      hydrated: false,

      setBaseURL: (url) => set({ baseURL: url.trim() || DEFAULT_SERVER }),
      setModel: (model) => set({ model }),
      setEffort: (effort) => set({ effort }),
      setAppearance: (appearance) => {
        const resolvedTheme = computeResolved(appearance);
        applyThemeToDOM(resolvedTheme);
        set({ appearance, resolvedTheme });
      },
      setSystemPrompt: (systemPrompt) => set({ systemPrompt }),
      setVoiceId: (voiceId) => set({ voiceId: voiceId.trim() || 'longxiaoxia_v3' }),

      applyLogin: (token, user) => set({ token: token.trim(), user }),

      updateUser: (user, newToken) =>
        set((s) => ({
          user,
          token: newToken ? newToken.trim() : s.token,
        })),

      logout: () => set({ token: '', user: null, models: [] }),

      refreshProfile: async () => {
        const { baseURL, token } = get();
        if (!token.trim()) return null;
        try {
          const user = await xuyuAPI.me(baseURL, token);
          set({ user });
          return user;
        } catch {
          return null;
        }
      },

      refreshModels: async () => {
        const { baseURL, token, model } = get();
        if (!token.trim()) return [];
        const models = await xuyuAPI.listModels({ baseURL, token });
        let nextModel = model;
        if (!nextModel || !models.some((m) => m.id === nextModel)) {
          const def = models.find((m) => m.default) || models[0];
          nextModel = def ? def.id : '';
        }
        set({ models, model: nextModel });
        return models;
      },

      syncResolvedTheme: () => {
        const resolvedTheme = computeResolved(get().appearance);
        applyThemeToDOM(resolvedTheme);
        if (get().resolvedTheme !== resolvedTheme) {
          set({ resolvedTheme });
        }
        return resolvedTheme;
      },

      getAPICtx: () => {
        const s = get();
        return {
          baseURL: s.baseURL,
          token: s.token,
          model: s.model,
          systemPrompt: s.systemPrompt,
          effort: s.effort,
        };
      },
    }),
    {
      name: 'xuyu.desktop.settings.v1',
      partialize: (s) => ({
        baseURL: s.baseURL,
        token: s.token,
        user: s.user,
        model: s.model,
        effort: s.effort,
        appearance: s.appearance,
        systemPrompt: s.systemPrompt,
        voiceId: s.voiceId,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          const resolved = computeResolved(state.appearance);
          applyThemeToDOM(resolved);
          state.resolvedTheme = resolved;
          state.hydrated = true;
        }
      },
    },
  ),
);
