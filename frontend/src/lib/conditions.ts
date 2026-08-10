// A comprehensive, bundled medical-condition vocabulary for the onboarding
// disease selector (and any other free-text condition picker).
//
// WHY a bundled list rather than a live API: the app is an offline-first PWA
// under a strict same-origin CSP, and onboarding must never block on the
// network. This is a curated set of common condition NAMES (the terms patients
// actually type — "lung cancer", "Parkinson's disease", "asthma") drawn from
// open ICD-10 terminology, grouped by area for maintenance and de-duplicated at
// module load. It is intentionally name-first (not code-first) so common-name
// search works well. To scale to the full ICD-10/ICD-11 catalogue later, swap
// `CONDITION_GROUPS` for a generated dataset — `searchConditions` needs no
// change. TODO: promote to a backend terminology endpoint in a later seminar.

// Grouped only for readability/maintenance; consumers see the flat list below.
const CONDITION_GROUPS: Record<string, string[]> = {
  cancers: [
    'Breast Cancer',
    'Lung Cancer',
    'Non-Small Cell Lung Cancer',
    'Small Cell Lung Cancer',
    'Prostate Cancer',
    'Colorectal Cancer',
    'Colon Cancer',
    'Rectal Cancer',
    'Pancreatic Cancer',
    'Liver Cancer',
    'Hepatocellular Carcinoma',
    'Stomach Cancer',
    'Gastric Cancer',
    'Oesophageal Cancer',
    'Bladder Cancer',
    'Kidney Cancer',
    'Renal Cell Carcinoma',
    'Ovarian Cancer',
    'Cervical Cancer',
    'Endometrial Cancer',
    'Uterine Cancer',
    'Thyroid Cancer',
    'Skin Cancer',
    'Melanoma',
    'Basal Cell Carcinoma',
    'Squamous Cell Carcinoma',
    'Brain Tumour',
    'Glioblastoma',
    'Glioma',
    'Meningioma',
    'Head and Neck Cancer',
    'Oral Cancer',
    'Laryngeal Cancer',
    'Testicular Cancer',
    'Bone Cancer',
    'Osteosarcoma',
    'Ewing Sarcoma',
    'Soft Tissue Sarcoma',
    'Leukaemia',
    'Acute Lymphoblastic Leukaemia',
    'Acute Myeloid Leukaemia',
    'Chronic Lymphocytic Leukaemia',
    'Chronic Myeloid Leukaemia',
    'Lymphoma',
    'Hodgkin Lymphoma',
    'Non-Hodgkin Lymphoma',
    'Multiple Myeloma',
    'Mesothelioma',
    'Neuroblastoma',
    'Retinoblastoma',
    'Gallbladder Cancer',
    'Anal Cancer',
    'Vulvar Cancer',
    'Penile Cancer',
    'Adrenal Cancer',
    'Nasopharyngeal Cancer',
  ],
  endocrine: [
    'Type 1 Diabetes',
    'Type 2 Diabetes',
    'Gestational Diabetes',
    'Prediabetes',
    'Hypothyroidism',
    'Hyperthyroidism',
    "Hashimoto's Thyroiditis",
    "Graves' Disease",
    'Goitre',
    "Cushing's Syndrome",
    "Addison's Disease",
    'Polycystic Ovary Syndrome',
    'Metabolic Syndrome',
    'Obesity',
    'Osteoporosis',
    'Osteopenia',
    'Acromegaly',
    'Hyperparathyroidism',
    'Hypoparathyroidism',
    'Gout',
    'Hyperlipidaemia',
    'High Cholesterol',
  ],
  cardiovascular: [
    'Hypertension',
    'High Blood Pressure',
    'Coronary Artery Disease',
    'Heart Failure',
    'Congestive Heart Failure',
    'Atrial Fibrillation',
    'Arrhythmia',
    'Myocardial Infarction',
    'Angina',
    'Cardiomyopathy',
    'Heart Valve Disease',
    'Aortic Stenosis',
    'Mitral Valve Prolapse',
    'Peripheral Artery Disease',
    'Deep Vein Thrombosis',
    'Pulmonary Embolism',
    'Stroke',
    'Transient Ischaemic Attack',
    'Aneurysm',
    'Aortic Aneurysm',
    'Varicose Veins',
    'Congenital Heart Disease',
    'Pericarditis',
    'Endocarditis',
    'Myocarditis',
  ],
  respiratory: [
    'Asthma',
    'Chronic Obstructive Pulmonary Disease',
    'Emphysema',
    'Chronic Bronchitis',
    'Pneumonia',
    'Bronchitis',
    'Cystic Fibrosis',
    'Pulmonary Fibrosis',
    'Idiopathic Pulmonary Fibrosis',
    'Sarcoidosis',
    'Pulmonary Hypertension',
    'Sleep Apnoea',
    'Bronchiectasis',
    'Tuberculosis',
    'Pleurisy',
    'Interstitial Lung Disease',
    'Allergic Rhinitis',
    'Sinusitis',
  ],
  neurological: [
    'Multiple Sclerosis',
    "Parkinson's Disease",
    "Alzheimer's Disease",
    'Dementia',
    'Vascular Dementia',
    'Frontotemporal Dementia',
    'Epilepsy',
    'Migraine',
    'Cluster Headache',
    'Tension Headache',
    "Huntington's Disease",
    'Amyotrophic Lateral Sclerosis',
    'Motor Neurone Disease',
    'Myasthenia Gravis',
    'Guillain-Barré Syndrome',
    'Peripheral Neuropathy',
    'Neuropathic Pain',
    'Trigeminal Neuralgia',
    'Bell’s Palsy',
    'Essential Tremor',
    'Dystonia',
    'Restless Legs Syndrome',
    'Narcolepsy',
    'Cerebral Palsy',
    'Spinal Muscular Atrophy',
    'Muscular Dystrophy',
    'Duchenne Muscular Dystrophy',
    'Hydrocephalus',
    'Concussion',
    'Traumatic Brain Injury',
    'Spinal Cord Injury',
    'Sciatica',
  ],
  mentalHealth: [
    'Depression',
    'Major Depressive Disorder',
    'Anxiety Disorder',
    'Generalised Anxiety Disorder',
    'Panic Disorder',
    'Bipolar Disorder',
    'Schizophrenia',
    'Schizoaffective Disorder',
    'Obsessive-Compulsive Disorder',
    'Post-Traumatic Stress Disorder',
    'Attention Deficit Hyperactivity Disorder',
    'Autism Spectrum Disorder',
    'Eating Disorder',
    'Anorexia Nervosa',
    'Bulimia Nervosa',
    'Insomnia',
    'Substance Use Disorder',
    'Alcohol Use Disorder',
    'Borderline Personality Disorder',
  ],
  autoimmuneRheum: [
    'Rheumatoid Arthritis',
    'Osteoarthritis',
    'Psoriatic Arthritis',
    'Ankylosing Spondylitis',
    'Systemic Lupus Erythematosus',
    'Lupus',
    'Scleroderma',
    'Systemic Sclerosis',
    "Sjögren's Syndrome",
    'Vasculitis',
    'Polymyalgia Rheumatica',
    'Giant Cell Arteritis',
    'Fibromyalgia',
    'Juvenile Idiopathic Arthritis',
    'Reactive Arthritis',
    'Antiphospholipid Syndrome',
    'Polymyositis',
    'Dermatomyositis',
    "Behçet's Disease",
  ],
  gastrointestinal: [
    "Crohn's Disease",
    'Ulcerative Colitis',
    'Inflammatory Bowel Disease',
    'Irritable Bowel Syndrome',
    'Coeliac Disease',
    'Gastro-Oesophageal Reflux Disease',
    'Peptic Ulcer Disease',
    'Gastritis',
    'Diverticulitis',
    'Pancreatitis',
    'Cirrhosis',
    'Fatty Liver Disease',
    'Non-Alcoholic Steatohepatitis',
    'Hepatitis B',
    'Hepatitis C',
    'Gallstones',
    'Haemorrhoids',
    'Gastroparesis',
    'Primary Biliary Cholangitis',
  ],
  renalUrology: [
    'Chronic Kidney Disease',
    'Acute Kidney Injury',
    'Kidney Stones',
    'Polycystic Kidney Disease',
    'Glomerulonephritis',
    'Nephrotic Syndrome',
    'Urinary Tract Infection',
    'Benign Prostatic Hyperplasia',
    'Overactive Bladder',
    'Urinary Incontinence',
    'Interstitial Cystitis',
    'Erectile Dysfunction',
  ],
  skin: [
    'Psoriasis',
    'Eczema',
    'Atopic Dermatitis',
    'Contact Dermatitis',
    'Acne',
    'Rosacea',
    'Vitiligo',
    'Hidradenitis Suppurativa',
    'Urticaria',
    'Alopecia Areata',
    'Shingles',
    'Cellulitis',
    'Actinic Keratosis',
  ],
  bloodInfectious: [
    'Anaemia',
    'Iron Deficiency Anaemia',
    'Sickle Cell Disease',
    'Thalassaemia',
    'Haemophilia',
    'Thrombocytopenia',
    'HIV',
    'AIDS',
    'Hepatitis A',
    'Influenza',
    'COVID-19',
    'Long COVID',
    'Sepsis',
    'Lyme Disease',
    'Malaria',
    'Meningitis',
    'Epstein-Barr Virus',
  ],
  eyeEar: [
    'Glaucoma',
    'Cataract',
    'Macular Degeneration',
    'Age-Related Macular Degeneration',
    'Diabetic Retinopathy',
    'Dry Eye Disease',
    'Conjunctivitis',
    'Retinitis Pigmentosa',
    'Uveitis',
    'Tinnitus',
    'Hearing Loss',
    "Ménière's Disease",
    'Vertigo',
  ],
  boneMuscleOther: [
    'Chronic Pain',
    'Back Pain',
    'Low Back Pain',
    'Carpal Tunnel Syndrome',
    'Tendinitis',
    'Bursitis',
    'Scoliosis',
    "Paget's Disease of Bone",
    'Chronic Fatigue Syndrome',
    'Endometriosis',
    'Uterine Fibroids',
    'Menopause',
    'Migraine with Aura',
    'Rare Disease',
    'Amyloidosis',
    'Cystinosis',
    "Wilson's Disease",
    'Marfan Syndrome',
  ],
}

/**
 * The full, de-duplicated, alphabetically sorted condition vocabulary. Consumers
 * search over this flat list; the grouping above is only for maintenance.
 */
export const CONDITIONS: readonly string[] = Object.freeze(
  [...new Set(Object.values(CONDITION_GROUPS).flat())].sort((a, b) =>
    a.localeCompare(b)
  )
)

export interface ConditionMatch {
  /** The condition label. */
  value: string
  /** Start index of the query match within `value` (-1 if not a substring). */
  matchStart: number
  /** Length of the matched span (0 when `matchStart` is -1). */
  matchLength: number
}

// Rank so the most expected result surfaces first: exact name, then a match at
// the start of the label, then a match at the start of any word, then any
// substring. Shorter labels win ties (a closer, less diluted match).
function rank(label: string, q: string): number {
  const l = label.toLowerCase()
  const idx = l.indexOf(q)
  if (idx < 0) return -1
  if (l === q) return 0
  if (idx === 0) return 1
  // Match begins at a word boundary (after a space, hyphen or apostrophe).
  const prev = l[idx - 1]
  if (prev === ' ' || prev === '-' || prev === '’' || prev === "'") return 2
  return 3
}

/**
 * Search the condition vocabulary for `query`, ranked best-first, returning each
 * result with the matched character range so callers can highlight it. Returns
 * an empty list for queries shorter than two characters. `limit` bounds the
 * result set (the dropdown scrolls when there are many).
 */
export function searchConditions(query: string, limit = 50): ConditionMatch[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const scored: Array<{ m: ConditionMatch; score: number }> = []
  for (const value of CONDITIONS) {
    const score = rank(value, q)
    if (score < 0) continue
    scored.push({
      m: {
        value,
        matchStart: value.toLowerCase().indexOf(q),
        matchLength: q.length,
      },
      score,
    })
  }
  scored.sort(
    (a, b) => a.score - b.score || a.m.value.length - b.m.value.length
  )
  return scored.slice(0, limit).map((s) => s.m)
}

/** Case-insensitive exact-name lookup against the vocabulary. */
export function isKnownCondition(value: string): boolean {
  const v = value.trim().toLowerCase()
  return CONDITIONS.some((c) => c.toLowerCase() === v)
}
