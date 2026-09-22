// Method 2 of the thesis experiment: semantic classification via embeddings.
//
// Design (agreed before running against ground truth, per the experiment's
// "no peeking" rule): NEAREST-CENTROID classification under deterministic
// K-FOLD cross-validation, rather than a manually-chosen similarity
// threshold. For each fold, the TRUE/FALSE centroids (mean embedding vector
// of each class) are computed ONLY from the trials in the other folds; each
// held-out trial is then classified by whichever centroid it is closer to
// (cosine similarity). There is no free numeric threshold to tune — the
// decision is always a simple "closer to which centroid", learned only from
// training folds. Fold assignment is index-based (trials sorted by NCT ID,
// fold = position mod K) — fully deterministic, no random seed, so the same
// input always reproduces the same folds.

export interface EmbeddingClassification {
  result: 'TRUE' | 'FALSE'
  fold: number
  similarityTrue: number
  similarityFalse: number
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

/** Mean vector across `vectors` (element-wise average). Empty input returns
 *  an empty vector — callers must guard against an empty class in a fold. */
export function centroid(vectors: number[][]): number[] {
  if (vectors.length === 0) return []
  const dim = vectors[0].length
  const sum = new Array(dim).fill(0)
  for (const v of vectors) {
    for (let i = 0; i < dim; i++) sum[i] += v[i]
  }
  return sum.map((s) => s / vectors.length)
}

/**
 * Deterministic fold assignment: sort ids lexicographically, then
 * fold = position mod K. No randomness, so re-running always yields the same
 * folds — a reviewer can recompute them from the id list alone.
 */
export function assignFolds(ids: string[], k: number): Map<string, number> {
  const sorted = [...ids].sort()
  const map = new Map<string, number>()
  sorted.forEach((id, i) => map.set(id, i % k))
  return map
}

export interface LabeledEmbedding {
  nct_id: string
  embedding: number[]
  ground_truth: 'TRUE' | 'FALSE'
}

/**
 * Classifies every item via nearest-centroid under K-fold cross-validation.
 * For fold f, centroids are built from every OTHER fold's TRUE/FALSE items
 * (never from fold f itself), then every item in fold f is classified by
 * comparing its cosine similarity to each centroid.
 */
export function classifyNearestCentroidCV(
  items: LabeledEmbedding[],
  k = 5
): Map<string, EmbeddingClassification> {
  const folds = assignFolds(
    items.map((i) => i.nct_id),
    k
  )
  const results = new Map<string, EmbeddingClassification>()

  for (let f = 0; f < k; f++) {
    const train = items.filter((i) => folds.get(i.nct_id) !== f)
    const test = items.filter((i) => folds.get(i.nct_id) === f)
    const trueCentroid = centroid(
      train.filter((i) => i.ground_truth === 'TRUE').map((i) => i.embedding)
    )
    const falseCentroid = centroid(
      train.filter((i) => i.ground_truth === 'FALSE').map((i) => i.embedding)
    )
    for (const item of test) {
      const simTrue = trueCentroid.length
        ? cosineSimilarity(item.embedding, trueCentroid)
        : -Infinity
      const simFalse = falseCentroid.length
        ? cosineSimilarity(item.embedding, falseCentroid)
        : -Infinity
      results.set(item.nct_id, {
        result: simTrue >= simFalse ? 'TRUE' : 'FALSE',
        fold: f,
        similarityTrue: simTrue,
        similarityFalse: simFalse,
      })
    }
  }
  return results
}
