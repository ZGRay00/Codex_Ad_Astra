/* Modified 2026-12-29 for Astra R15 from WSdzy/codex-prism @ 602c653; GPL-3.0-only. See NOTICE. */
'use strict';

// Single Source of Truth (SSOT) configuration schema for Codex Prism (L0 pure module).

const phases = Object.freeze(['lunar', 'starfield', 'rhine', 'stasis', 'monochrome', 'cathode']);
const SCHEMA = Object.freeze({
  workspaceSkin: { type: 'enum', values: ['classic', 'astra'], default: 'classic' },
  astraPhase: { type: 'enum', values: ['auto', ...phases], default: 'auto' },
  astraSchedule: { type: 'enum', values: ['off', 'on'], default: 'off' },
  astraDay: { type: 'enum', values: phases, default: 'lunar' },
  astraNight: { type: 'enum', values: phases, default: 'starfield' },
  astraDayHour: { type: 'int', min: 0, max: 23, default: 7 },
  astraNightHour: { type: 'int', min: 0, max: 23, default: 19 },
  astraFont: { type: 'enum', values: ['astra', 'system', 'serif'], default: 'astra' },
  astraDensity: { type: 'enum', values: ['normal', 'compact', 'relaxed'], default: 'normal' },
  astraIntro: { type: 'enum', values: ['off', 'on'], default: 'off' },
  astraPath: { type: 'enum', values: ['orbit', 'wave', 'drift'], default: 'orbit' },
  astraSpeed: { type: 'int', min: 25, max: 200, default: 100 },
  astraStars: { type: 'int', min: 0, max: 200, default: 100 },
  astraDeck: { type: 'enum', values: ['on','off'], default: 'on' },
  astraLibrary: { type: 'enum', values: ['on','off'], default: 'on' },
  astraOutline: { type: 'enum', values: ['on','off'], default: 'on' },
  astraPrompts: { type: 'enum', values: ['on','off'], default: 'on' },
  astraFleet: { type: 'enum', values: ['on','off'], default: 'on' },
  astraOrganizer: { type: 'enum', values: ['on','off'], default: 'on' },
  astraUsage: { type: 'enum', values: ['on','off'], default: 'on' },
  astraMission: { type: 'enum', values: ['on', 'off'], default: 'on' },
  astraOrbit: { type: 'enum', values: ['on', 'off'], default: 'on' },
  astraGlow: { type: 'enum', values: ['on', 'off'], default: 'on' },
  astraRipple: { type: 'enum', values: ['on', 'off'], default: 'on' },
  astraIntensity: { type: 'enum', values: ['soft', 'normal', 'vivid'], default: 'normal' },
  astraFps: { type: 'enum', values: ['15', '30', '60'], default: '30' },
  astraPalette: { type: 'enum', values: ['original', 'tide', 'amber'], default: 'original' },
  astraGlass: { type: 'enum', values: ['solid', 'soft', 'clear'], default: 'solid' },
  astraCapsule: { type: 'enum', values: ['on','off'], default: 'on' },
  astraFocus: { type: 'enum', values: ['on','off'], default: 'on' },
  astraDrafts: { type: 'enum', values: ['on','off'], default: 'off' },
  astraReading: { type: 'enum', values: ['on','off'], default: 'on' },
  astraImages: { type: 'enum', values: ['on','off'], default: 'on' },
  astraAlerts: { type: 'enum', values: ['off','app','system'], default: 'app' },
  language: { type: 'enum', values: ['auto', 'zh-CN', 'en'], default: 'auto' },
  palette: { type: 'enum', values: ['obsidian', 'warm', 'host'], default: 'obsidian' },
  lightPreset: { type: 'enum', values: ['crystal', 'alabaster'], default: 'crystal' },
  themeOverride: { type: 'enum', values: ['auto', 'dark', 'light'], default: 'auto' },
  accentTone: { type: 'enum', values: ['cobalt', 'iris', 'amber', 'mono', 'follow'], default: 'cobalt' },
  cornerStyle: { type: 'enum', values: ['sharp', 'balanced', 'soft'], default: 'balanced' },
  opticalGlass: { type: 'enum', values: ['on', 'subtle', 'off'], default: 'on' },
  motionLevel: { type: 'enum', values: ['ultra', 'standard', 'subtle', 'off'], default: 'ultra' },
  streamFeather: { type: 'enum', values: ['on', 'off'], default: 'on' },
  vialModule: { type: 'enum', values: ['on', 'compact', 'off'], default: 'on' },
  rippleMode: { type: 'enum', values: ['on', 'subtle', 'glow', 'off'], default: 'on' },
  rippleScope: { type: 'enum', values: ['home', 'all'], default: 'home' },
  smoothCaret: { type: 'enum', values: ['on', 'off'], default: 'on' },
  mascot: {
    type: 'enum',
    values: ['quad', 'quad-minis', 'crab', 'minis', 'dragon', 'off'],
    default: 'quad',
  },
  performanceMode: { type: 'enum', values: ['performance', 'balanced', 'quality'], default: 'balanced' },
  pollIntervalMs: { type: 'int', min: 500, max: 15000, default: 2000 },
  configVersion: { type: 'int', min: 1, max: 1, default: 1 },
});

function getDefaultConfig() {
  const out = {};
  for (const [k, spec] of Object.entries(SCHEMA)) out[k] = spec.default;
  return out;
}

function sanitizeConfig(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const [k, spec] of Object.entries(SCHEMA)) {
    const val = src[k];
    if (spec.type === 'enum') {
      out[k] = typeof val === 'string' && spec.values.includes(val) ? val : spec.default;
    } else if (spec.type === 'int') {
      const n = typeof val === 'number' || (typeof val === 'string' && val.trim()) ? Number(val) : NaN;
      out[k] = Number.isFinite(n)
        ? Math.min(spec.max, Math.max(spec.min, Math.round(n)))
        : spec.default;
    } else {
      out[k] = spec.default;
    }
  }
  // Before 1.0.1 the sky switch also controlled both pointer effects.
  for (const k of ['astraGlow', 'astraRipple']) {
    if (!Object.hasOwn(src, k)) out[k] = out.astraOrbit;
  }
  return out;
}

module.exports = {
  SCHEMA,
  getDefaultConfig,
  sanitizeConfig,
};
