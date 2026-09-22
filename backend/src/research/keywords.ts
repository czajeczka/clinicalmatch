// Frozen keyword dictionary for the nanotechnology classification experiment
// (master's thesis, Method 1 — keyword search baseline).
//
// IMPORTANT: this list is frozen for the experiment. It was agreed BEFORE
// running the classifier against the ground-truth dataset and must not be
// edited after seeing results — any change here invalidates the comparison
// described in the thesis methodology ("Materiały i metody"). If the
// dictionary genuinely needs to change, do it as a new, explicitly versioned
// experiment run, never by silently editing this file.
//
// Deliberately EXCLUDED (documented in the thesis as a source of expected
// keyword-search error, not an oversight):
//   - liposome / liposomal        — older concept, not always "nano" in lit.
//   - exosome / extracellular vesicle(s) / EV — endogenous biological
//     particles, not engineered/administered nanoparticles (per the
//     project's ground-truth definition), even though several studies in
//     the dataset loosely describe EVs as "nanoparticles".
//   - micelle / micelles          — ambiguous, not automatically in scope.
export const NANOTECH_KEYWORDS: readonly string[] = [
  // Nanotechnology (general)
  'nanotechnology',
  'nanoscale',
  'nano-sized',
  'nanoscience',

  // Nanoparticles (core)
  'nanoparticle',
  'nanoparticles',
  'nanoparticle-based',

  // Nanoparticles by material
  'gold nanoparticle',
  'gold nanoparticles',
  'iron oxide nanoparticle',
  'iron oxide nanoparticles',
  'magnetic nanoparticle',
  'magnetic nanoparticles',
  'silver nanoparticle',
  'silver nanoparticles',
  'carbon nanoparticle',
  'carbon nanoparticles',
  'polymeric nanoparticle',
  'polymeric nanoparticles',
  'albumin nanoparticle',
  'albumin nanoparticles',
  'lipid nanoparticle',
  'lipid nanoparticles',

  // Industry shorthand
  'lnp',

  // Nanoparticle carriers / formulations
  'nanocarrier',
  'nanocarriers',
  'nanoformulation',
  'nanoformulations',

  // Other nanostructures
  'nanomaterial',
  'nanomaterials',
  'nanostructure',
  'nanostructures',
  'nanocapsule',
  'nanocapsules',
  'nanocomposite',
  'nanocrystal',
  'nanosphere',
  'nanoemulsion',
  'nanogel',
  'nanowire',
  'nanosystem',
  'dendrimer',
  'dendrimers',
  'quantum dot',
  'quantum dots',

  // Diagnostic-agent abbreviations observed in the dataset
  'spio',
  'uspio',
] as const

// Longest-first so multi-word matches are reported before their shorter
// substrings when building the "matched terms" list (cosmetic — detection
// itself does not depend on ordering).
export const NANOTECH_KEYWORDS_BY_LENGTH: readonly string[] = [
  ...NANOTECH_KEYWORDS,
].sort((a, b) => b.length - a.length)
