/**
 * Synthetic patients served by Fake Sanad (C4: made-up data only).
 * Owner: Marwan (Feature 2).
 */
export interface SyntheticPatient {
  id: string;
  name: string;
  birthDate: string;
  gender: 'male' | 'female';
  allergies: string[];
  conditions: string[];
  medications: string[];
}

export const PATIENTS: Record<string, SyntheticPatient> = {
  // Kept from the initial stub and guide examples.
  'P-1029': {
    id: 'P-1029',
    name: 'Ahmed Mansour',
    birthDate: '1984-05-12',
    gender: 'male',
    allergies: ['Penicillin'],
    conditions: ['Asthma'],
    medications: ['Salbutamol'],
  },
  // High-risk anticoagulant patient (bleeding risk in trauma).
  'P-1030': {
    id: 'P-1030',
    name: 'Mona El-Sayed',
    birthDate: '1961-11-03',
    gender: 'female',
    allergies: ['Sulfa drugs', 'Latex'],
    conditions: ['Atrial fibrillation', 'Hypertension'],
    medications: ['Warfarin 5mg', 'Bisoprolol 5mg'],
  },
  // Known patient with nothing on record.
  'P-1031': {
    id: 'P-1031',
    name: 'Karim Hassan',
    birthDate: '1997-02-20',
    gender: 'male',
    allergies: [],
    conditions: [],
    medications: [],
  },
  'P-1032': {
    id: 'P-1032',
    name: 'Nadia Ibrahim',
    birthDate: '1978-08-14',
    gender: 'female',
    allergies: ['Aspirin', 'NSAIDs'],
    conditions: ['Type 1 diabetes'],
    medications: ['Insulin glargine', 'Insulin lispro'],
  },
  'P-1033': {
    id: 'P-1033',
    name: 'Tarek Mahmoud',
    birthDate: '1955-03-29',
    gender: 'male',
    allergies: ['Iodine contrast'],
    conditions: ['Chronic kidney disease stage 3', 'Hypertension'],
    medications: ['Amlodipine 5mg'],
  },
  'P-1034': {
    id: 'P-1034',
    name: 'Salma Youssef',
    birthDate: '1992-09-07',
    gender: 'female',
    allergies: ['Codeine'],
    conditions: ['Epilepsy'],
    medications: ['Levetiracetam 500mg'],
  },
  'P-1035': {
    id: 'P-1035',
    name: 'Youssef Adel',
    birthDate: '2003-01-18',
    gender: 'male',
    allergies: ['Peanuts'],
    conditions: ['Severe anaphylaxis history'],
    medications: ['Epinephrine auto-injector'],
  },
  'P-1036': {
    id: 'P-1036',
    name: 'Hoda Fathy',
    birthDate: '1959-06-25',
    gender: 'female',
    allergies: [],
    conditions: ['Coronary artery disease', 'Hyperlipidemia'],
    medications: ['Clopidogrel 75mg', 'Atorvastatin 20mg'],
  },
};
