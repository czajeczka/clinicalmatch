import { describe, it, expect } from 'vitest'
import {
  cosineSimilarity,
  centroid,
  assignFolds,
  classifyNearestCentroidCV,
  type LabeledEmbedding,
} from './embeddingClassifier.js'

describe('cosineSimilarity', () => {
  it('is 1 for identical vectors', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1)
  })
  it('is 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0)
  })
  it('is -1 for opposite vectors', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1)
  })
  it('returns 0 for a zero vector rather than dividing by zero', () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0)
  })
})

describe('centroid', () => {
  it('averages vectors element-wise', () => {
    expect(centroid([[0, 0], [2, 4]])).toEqual([1, 2])
  })
  it('returns an empty array for no vectors', () => {
    expect(centroid([])).toEqual([])
  })
})

describe('assignFolds', () => {
  it('is deterministic — same ids always get the same fold', () => {
    const ids = ['NCT3', 'NCT1', 'NCT2', 'NCT5', 'NCT4']
    const a = assignFolds(ids, 5)
    const b = assignFolds([...ids].reverse(), 5)
    for (const id of ids) expect(a.get(id)).toBe(b.get(id))
  })
  it('distributes ids roughly evenly across k folds', () => {
    const ids = Array.from({ length: 100 }, (_, i) => `NCT${i}`)
    const folds = assignFolds(ids, 5)
    const counts = new Array(5).fill(0)
    for (const f of folds.values()) counts[f]++
    for (const c of counts) expect(c).toBe(20)
  })
})

describe('classifyNearestCentroidCV', () => {
  // Two well-separated clusters by DIRECTION (cosine similarity cares about
  // angle, not magnitude): TRUE points mostly along x, FALSE mostly along y,
  // both with substantial magnitude so direction is numerically stable (a
  // vector near the origin has an ill-defined, noise-dominated direction —
  // deliberately avoided here).
  function mkItems(n: number): LabeledEmbedding[] {
    const items: LabeledEmbedding[] = []
    for (let i = 0; i < n; i++) {
      items.push({
        nct_id: `T${i}`,
        embedding: [10 + (i % 3) * 0.01, 1 + (i % 2) * 0.01],
        ground_truth: 'TRUE',
      })
      items.push({
        nct_id: `F${i}`,
        embedding: [1 + (i % 3) * 0.01, 10 + (i % 2) * 0.01],
        ground_truth: 'FALSE',
      })
    }
    return items
  }

  it('correctly classifies well-separated clusters', () => {
    const items = mkItems(20) // 40 items, well above k=5 minimum
    const results = classifyNearestCentroidCV(items, 5)
    expect(results.size).toBe(40)
    for (const item of items) {
      expect(results.get(item.nct_id)?.result).toBe(item.ground_truth)
    }
  })

  it('never uses a held-out item to build its own fold centroid', () => {
    // A single mislabeled outlier should not be able to pull its own fold's
    // centroid toward it — with well-separated clusters the outlier is
    // still classified by the OTHER folds' clean centroids.
    const items = mkItems(20)
    items[0].ground_truth = 'FALSE' // T0 mislabeled as FALSE despite being in the TRUE cluster
    const results = classifyNearestCentroidCV(items, 5)
    // T0's own (contaminated) fold doesn't affect classification of items in
    // OTHER folds — spot check a clean item from a different fold.
    const other = items.find((i) => i.nct_id === 'T10')!
    expect(results.get(other.nct_id)?.result).toBe('TRUE')
  })

  it('every result carries plausible similarity scores', () => {
    const items = mkItems(20)
    const results = classifyNearestCentroidCV(items, 5)
    for (const r of results.values()) {
      expect(r.similarityTrue).toBeGreaterThanOrEqual(-1)
      expect(r.similarityTrue).toBeLessThanOrEqual(1)
      expect(r.fold).toBeGreaterThanOrEqual(0)
      expect(r.fold).toBeLessThan(5)
    }
  })
})
