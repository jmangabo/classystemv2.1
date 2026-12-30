import React from 'react';
import { motion } from 'framer-motion';
import {
  Palette,
  Sun,
  Moon,
  Monitor,
  X,
  RotateCcw,
  Check,
  Layers,
  Type,
  Sliders,
  Search
} from 'lucide-react';

export type ThemeColor = 'indigo' | 'emerald' | 'teal' | 'violet' | 'rose' | 'amber' | 'ocean' | 'gold' | 'midnight';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ThemeDensity = 'comfortable' | 'compact' | 'spacious';
export type ThemeRadius = 'modern' | 'sharp' | 'pill';
export type ThemeFont = 'sans' | 'mono' | 'serif';

export interface SystemThemeSettings {
  color: ThemeColor;
  mode: ThemeMode;
  density: ThemeDensity;
  radius: ThemeRadius;
  font: ThemeFont;
}

export const DEFAULT_THEME_SETTINGS: SystemThemeSettings = {
  color: 'indigo',
  mode: 'light',
  density: 'comfortable',
  radius: 'modern',
  font: 'sans'
};

interface ThemeCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: SystemThemeSettings;
  onUpdateSettings: (newSettings: SystemThemeSettings) => void;
  onResetSettings: () => void;
}

const COLOR_OPTIONS: { id: ThemeColor; name: string; bg: string; border: string; ring: string }[] = [
  { id: 'indigo', name: 'Royal Indigo', bg: 'bg-indigo-600', border: 'border-indigo-600', ring: 'ring-indigo-500' },
  { id: 'emerald', name: 'Fresh Emerald', bg: 'bg-emerald-600', border: 'border-emerald-600', ring: 'ring-emerald-500' },
  { id: 'teal', name: 'Ocean Teal', bg: 'bg-teal-600', border: 'border-teal-600', ring: 'ring-teal-500' },
  { id: 'violet', name: 'Deep Violet', bg: 'bg-violet-600', border: 'border-violet-600', ring: 'ring-violet-500' },
  { id: 'rose', name: 'Crimson Rose', bg: 'bg-rose-600', border: 'border-rose-600', ring: 'ring-rose-500' },
  { id: 'amber', name: 'Warm Amber', bg: 'bg-amber-600', border: 'border-amber-600', ring: 'ring-amber-500' },
  { id: 'ocean', name: 'Sky Ocean', bg: 'bg-sky-600', border: 'border-sky-600', ring: 'ring-sky-500' },
  { id: 'gold', name: 'Imperial Gold', bg: 'bg-amber-700', border: 'border-amber-700', ring: 'ring-amber-600' },
  { id: 'midnight', name: 'Cyber Neon', bg: 'bg-indigo-500', border: 'border-indigo-500', ring: 'ring-indigo-400' },
];

const PRESETS: { id: string; name: string; desc: string; swatch: string; settings: SystemThemeSettings }[] = [
  {
    id: 'classic',
    name: 'Classic Enterprise',
    desc: 'Indigo accent with crisp light surfaces.',
    swatch: 'bg-indigo-600',
    settings: { color: 'indigo', mode: 'light', density: 'comfortable', radius: 'modern', font: 'sans' }
  },
  {
    id: 'cyber',
    name: 'Cyber Midnight',
    desc: 'Compact dark mode for night grading.',
    swatch: 'bg-indigo-500',
    settings: { color: 'midnight', mode: 'dark', density: 'compact', radius: 'sharp', font: 'mono' }
  },
  {
    id: 'emerald',
    name: 'Eco Emerald',
    desc: 'Clean green palette with balanced spacing.',
    swatch: 'bg-emerald-600',
    settings: { color: 'emerald', mode: 'light', density: 'comfortable', radius: 'modern', font: 'sans' }
  },
  {
    id: 'amethyst',
    name: 'Royal Amethyst',
    desc: 'Violet dark mode with serif typography.',
    swatch: 'bg-violet-600',
    settings: { color: 'violet', mode: 'dark', density: 'comfortable', radius: 'pill', font: 'serif' }
  },
  {
    id: 'sunset',
    name: 'Warm Sunset',
    desc: 'Spacious amber layout with soft corners.',
    swatch: 'bg-amber-600',
    settings: { color: 'amber', mode: 'light', density: 'spacious', radius: 'pill', font: 'sans' }
  },
  {
    id: 'ocean',
    name: 'Ocean Breeze',
    desc: 'Balanced teal palette with modern radius.',
    swatch: 'bg-teal-600',
    settings: { color: 'teal', mode: 'light', density: 'comfortable', radius: 'modern', font: 'sans' }
  },
  {
    id: 'rose',
    name: 'Crimson Luxe',
    desc: 'Compact rose accent with sharp edges.',
    swatch: 'bg-rose-600',
    settings: { color: 'rose', mode: 'light', density: 'compact', radius: 'sharp', font: 'sans' }
  },
  {
    id: 'gold',
    name: 'Imperial Gold',
    desc: 'Spacious gold accent with serif type.',
    swatch: 'bg-amber-700',
    settings: { color: 'gold', mode: 'light', density: 'spacious', radius: 'modern', font: 'serif' }
  }
];

export function ThemeCustomizerModal({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onResetSettings
}: ThemeCustomizerModalProps) {
  if (!isOpen) return null;

  const update = (partial: Partial<SystemThemeSettings>) => {
    onUpdateSettings({ ...settings, ...partial });
  };

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm custom-scrollbar">
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.16 }}
        className="my-auto flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
              <Palette size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-lg">
                System Appearance & Themes
              </h2>
              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                Personalize colors, light/dark mode, density, corner radius, and typography
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onResetSettings}
              className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
              title="Reset to default theme"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Reset Defaults</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close theme customizer"
              className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800 custom-scrollbar">

          {/* Quick Theme Presets */}
          <div className="px-5 py-5">
            <p className="mb-3 text-xs font-semibold text-slate-700 dark:text-slate-200">
              Quick Theme Presets
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {PRESETS.map((preset) => {
                const isActive =
                  settings.color === preset.settings.color &&
                  settings.mode === preset.settings.mode &&
                  settings.font === preset.settings.font &&
                  settings.radius === preset.settings.radius &&
                  settings.density === preset.settings.density;

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdateSettings(preset.settings)}
                    className={`flex cursor-pointer flex-col justify-between rounded-lg border p-3 text-left transition ${
                      isActive
                        ? 'border-indigo-500 bg-indigo-50/70 dark:border-indigo-500 dark:bg-indigo-950/40'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div>
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className={`h-3 w-3 shrink-0 rounded-full ${preset.swatch}`} />
                        {isActive && (
                          <span className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                        {preset.name}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {preset.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color Palette */}
          <div className="px-5 py-5">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Palette size={13} className="text-slate-400" />
              Accent Color Palette
            </p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-9">
              {COLOR_OPTIONS.map((c) => {
                const isSelected = settings.color === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => update({ color: c.id })}
                    className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 transition ${
                      isSelected
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className={`flex h-5 w-5 items-center justify-center rounded-full ${c.bg}`}>
                      {isSelected && <Check size={12} className="text-white" />}
                    </div>
                    <span className="w-full truncate text-center text-[11px] font-medium">
                      {c.name.split(' ')[1] || c.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode, Typography, Density & Radius */}
          <div className="grid grid-cols-1 gap-5 px-5 py-5 md:grid-cols-2">
            {/* Appearance Mode */}
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Sun size={13} className="text-slate-400" />
                Appearance Mode
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {[
                  { id: 'light', label: 'Light', icon: <Sun size={13} /> },
                  { id: 'dark', label: 'Dark', icon: <Moon size={13} /> },
                  { id: 'system', label: 'Auto', icon: <Monitor size={13} /> }
                ].map((m) => {
                  const isSelected = settings.mode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => update({ mode: m.id as ThemeMode })}
                      className={`flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 py-2 text-xs font-medium transition ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {m.icon}
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Typography Family */}
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Type size={13} className="text-slate-400" />
                Typography Family
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {[
                  { id: 'sans', label: 'Modern Sans', style: 'font-sans' },
                  { id: 'mono', label: 'Tech Mono', style: 'font-mono' },
                  { id: 'serif', label: 'Classic Serif', style: 'font-serif' }
                ].map((f) => {
                  const isSelected = settings.font === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => update({ font: f.id as ThemeFont })}
                      className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-2 text-center text-xs font-medium transition ${f.style} ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Display Density */}
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Sliders size={13} className="text-slate-400" />
                Display Density
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {[
                  { id: 'compact', label: 'Compact' },
                  { id: 'comfortable', label: 'Balanced' },
                  { id: 'spacious', label: 'Spacious' }
                ].map((d) => {
                  const isSelected = settings.density === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => update({ density: d.id as ThemeDensity })}
                      className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-2 text-center text-xs font-medium transition ${
                        isSelected
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Corner Radius */}
            <div>
              <p className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Layers size={13} className="text-slate-400" />
                Corner Radius
              </p>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                {[
                  { id: 'sharp', label: 'Sharp 4px', class: 'rounded-sm' },
                  { id: 'modern', label: 'Modern 16px', class: 'rounded-md' },
                  { id: 'pill', label: 'Curved 28px', class: 'rounded-full' }
                ].map((r) => {
                  const isSelected = settings.radius === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => update({ radius: r.id as ThemeRadius })}
                      className={`cursor-pointer whitespace-nowrap px-2 py-2 text-center text-xs font-medium transition ${r.class} ${
                        isSelected
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Live Theme Preview */}
          <div className="px-5 py-5">
            <p className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              Live Theme Preview
            </p>
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg theme-primary-bg text-xs font-semibold text-white">
                    CL
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                      Sample Class Record
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      Grade 10 - Diamond · SY 2025-2026
                    </p>
                  </div>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium theme-primary-light-bg theme-primary-text">
                  Enrolled active
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    disabled
                    placeholder="Search learners or LRN..."
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  />
                </div>
                <button
                  type="button"
                  className="h-8 shrink-0 whitespace-nowrap rounded-lg theme-primary-bg px-3.5 text-xs font-medium text-white"
                >
                  Action
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Settings automatically save to your browser.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-lg theme-primary-bg px-5 text-xs font-medium text-white transition hover:opacity-90"
          >
            Apply & Close
          </button>
        </div>
      </motion.div>
    </div>
  );
}
