/**
 * Evidence-Based Nutrition Health, Plant Variety & Culinary Pairing Engine
 * (Pure TypeScript • Zero DOM Side Effects • WCAG 2.2 AA Calm Guardrails)
 *
 * Implements:
 * 1. Daily Produce (400g WHO target) & Dietary Fiber (30g/day target) tracking
 * 2. Weekly Plant Diversity counter (30 unique plants/week, canonical plant IDs)
 * 3. 2-Batch Produce Rotation (Batch A Days 1-4 & Batch B Days 5-7) + Shop sync
 * 4. Culinary-Safe Meal Pairing Rules (`sweet_shake`, `sweet_oats`, `savory_bowl`, `side_salad`)
 * 5. Evidence-Based Protein (`1.6–2.2 g/kg`) & Mifflin-St Jeor BMR Soft-Amber Guardrails
 * 6. Honest Two-Part Micronutrient Checklist (never claims "100% Micronutrient Coverage")
 */

export const WHO_DAILY_PRODUCE_TARGET_GRAMS = 400;
export const DAILY_FIBER_TARGET_GRAMS = 30;
export const WEEKLY_PLANT_VARIETY_TARGET = 30;
export const PRODUCE_AMBER_FLOOR_GRAMS = 250;
export const PROTEIN_MIN_G_PER_KG = 1.6;
export const PROTEIN_MAX_G_PER_KG = 2.2;
export const PROTEIN_DEFAULT_G_PER_KG = 1.9;
export const DEFAULT_MAX_POWDER_SCOOPS_PER_DAY = 2;

export type PlantCategoryGroup =
  | 'leafy_greens'
  | 'cruciferous'
  | 'colorful_produce'
  | 'fruit'
  | 'legumes_grains'
  | 'nuts_seeds'
  | 'herbs_spices';

export type CulinaryMealProfile =
  | 'sweet_shake'
  | 'sweet_oats'
  | 'savory_bowl'
  | 'side_salad';

export type ProduceBatchId = 'batch_a' | 'batch_b';
export type ProduceBatchRotationMode = 'auto' | 'batch_a' | 'batch_b';

export interface CanonicalPlantDefinition {
  plantId: string;
  label: string;
  group: PlantCategoryGroup;
  countsAsProduce: boolean;
  isVegOrCitrusServing: boolean;
  fiberPer100g: number;
  aliases: readonly string[];
}

export interface IngredientInputLike {
  id?: string;
  ingredientId?: string;
  name?: string;
  label?: string;
  shortName?: string;
  grams?: number | string;
  weight?: string | number;
  kcal?: number;
  protein?: number;
}

export interface MealInputLike {
  slotId?: string;
  title?: string;
  items?: readonly IngredientInputLike[];
}

export interface SideSaladInputLike {
  id?: string;
  shortName?: string;
  weightGrams?: number;
  ingredients?: readonly IngredientInputLike[];
}

export interface PlantMatchRecord {
  plantId: string;
  label: string;
  group: PlantCategoryGroup;
  grams: number;
  fiberGrams: number;
  countsAsProduce: boolean;
}

export interface DailyProduceAndFiberSummary {
  produceGrams: number;
  produceTargetGrams: number;
  producePercent: number;
  fiberGrams: number;
  fiberTargetGrams: number;
  fiberPercent: number;
  vegCitrusServingCount: number;
  categoryBreakdown: {
    leafyGreensGrams: number;
    cruciferousGrams: number;
    colorfulVegFruitGrams: number;
    legumesGrainsGrams: number;
    nutsSeedsGrams: number;
  };
  matchedPlants: PlantMatchRecord[];
  uniquePlantIdsToday: string[];
}

export interface WeeklyPlantDiversitySummary {
  uniquePlantsCount: number;
  targetPlantsPerWeek: number;
  progressPercent: number;
  uniquePlantIds: string[];
  uniquePlantLabels: string[];
  byGroup: Record<PlantCategoryGroup, string[]>;
}

export interface BatchProduceShoppingEntry {
  id: string;
  plantId: string;
  shortName: string;
  name: string;
  aisle: 'Produce' | 'Pantry';
  gramsPerWeek: number;
  weeklyQty: string;
  quarterlyQty: string;
  weeklyCost: string;
  quarterlyCost: string;
  eli12Summary: string;
  fullMathNotes: string;
  batchId: ProduceBatchId;
}

export interface ProduceBatchDefinition {
  id: ProduceBatchId;
  label: string;
  dayRangeLabel: string;
  summary: string;
  plantIds: readonly string[];
  plantLabels: readonly string[];
  shoppingItems: readonly BatchProduceShoppingEntry[];
}

export interface CulinaryMealBoostOption {
  id: string;
  plantId: string;
  name: string;
  shortName: string;
  buttonLabel: string;
  weight: string;
  grams: number;
  kcal: number;
  protein: number;
  fiberGrams: number;
  costPerServing: number;
  countsAsProduce: boolean;
  benefitLabel: string;
  compatibleProfiles: readonly CulinaryMealProfile[];
  requiresBlenderMode?: boolean;
}

export interface ProteinTargetRecommendation {
  weightKg: number;
  minGrams: number;
  maxGrams: number;
  defaultTargetGrams: number;
  rangeLabel: string;
  defaultMaxPowderScoopsPerDay: number;
}

export interface NutritionSafetyNotice {
  id: 'calorie_below_bmr' | 'produce_under_250g' | 'protein_above_range' | 'powder_scoops_high';
  tone: 'amber';
  icon: 'info' | 'leaf' | 'scale';
  title: string;
  message: string;
  blocksManualEdit: false;
}

export interface NutritionSafetyEvaluation {
  estimatedBmrKcal: number;
  recommendedProtein: ProteinTargetRecommendation;
  effectiveProteinTargetGrams: number;
  powderScoopsPerDay: number;
  isBelowRestingCalorieFloor: boolean;
  isProduceBelowAmberFloor: boolean;
  notices: NutritionSafetyNotice[];
}

export interface MicronutrientChecklistItem {
  id: string;
  nutrient: string;
  status: 'verified' | 'met_today' | 'needs_produce' | 'optional_supplement';
  badgeLabel: string;
  sourceNote: string;
}

export interface HonestMicronutrientStatus {
  headline: string;
  subheadline: string;
  verifiedInPlan: MicronutrientChecklistItem[];
  needsProduceOrSupplement: MicronutrientChecklistItem[];
}

export const CANONICAL_PLANT_CATALOG: readonly CanonicalPlantDefinition[] = [
  // Leafy Greens
  {
    plantId: 'baby_spinach',
    label: 'Baby Spinach',
    group: 'leafy_greens',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.2,
    aliases: ['baby spinach', 'spinach', 'fresh spinach']
  },
  {
    plantId: 'bok_choy',
    label: 'Bok Choy',
    group: 'cruciferous',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 1.0,
    aliases: ['bok choy', 'pak choi', 'baby bok choy']
  },
  {
    plantId: 'kale',
    label: 'Kale',
    group: 'leafy_greens',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 4.1,
    aliases: ['kale', 'lacinato kale', 'curly kale']
  },
  {
    plantId: 'arugula',
    label: 'Arugula',
    group: 'leafy_greens',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 1.6,
    aliases: ['arugula', 'rocket', 'mixed greens', 'spring mix', 'romaine', 'lettuce']
  },
  // Cruciferous
  {
    plantId: 'broccoli',
    label: 'Broccoli',
    group: 'cruciferous',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.6,
    aliases: ['broccoli', 'steamed broccoli', 'broccoli florets']
  },
  {
    plantId: 'cabbage',
    label: 'Cabbage',
    group: 'cruciferous',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.5,
    aliases: ['cabbage', 'red cabbage', 'slaw']
  },
  // Colorful Vegetables
  {
    plantId: 'cucumber',
    label: 'Cucumber',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 0.5,
    aliases: ['cucumber', 'persian cucumber', 'english cucumber']
  },
  {
    plantId: 'red_bell_pepper',
    label: 'Red Bell Pepper',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.1,
    aliases: ['red bell pepper', 'bell pepper', 'sweet pepper']
  },
  {
    plantId: 'carrots',
    label: 'Carrots',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.8,
    aliases: ['carrot', 'carrots', 'shredded carrots']
  },
  {
    plantId: 'tomatoes',
    label: 'Tomatoes',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 1.2,
    aliases: ['tomato', 'tomatoes', 'cherry tomato', 'cherry tomatoes']
  },
  {
    plantId: 'green_beans',
    label: 'Green Beans',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.7,
    aliases: ['green beans', 'string beans']
  },
  {
    plantId: 'avocado',
    label: 'Avocado',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 6.7,
    aliases: ['avocado']
  },
  {
    plantId: 'sweet_potato',
    label: 'Sweet Potato',
    group: 'colorful_produce',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 3.0,
    aliases: ['sweet potato', 'yam']
  },
  // Fruits & Citrus
  {
    plantId: 'banana',
    label: 'Banana',
    group: 'fruit',
    countsAsProduce: true,
    isVegOrCitrusServing: false,
    fiberPer100g: 2.6,
    aliases: ['banana', 'ripe banana', 'peeled ripe banana']
  },
  {
    plantId: 'frozen_berries',
    label: 'Frozen Berries',
    group: 'fruit',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 5.3,
    aliases: ['frozen berries', 'mixed berries', 'blueberries', 'wild blueberries', 'raspberries', 'strawberries', 'berries']
  },
  {
    plantId: 'lemon',
    label: 'Lemon',
    group: 'fruit',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.8,
    aliases: ['lemon', 'lemon juice', 'fresh lemon', 'lime', 'lime juice', 'citrus']
  },
  {
    plantId: 'apple',
    label: 'Apple',
    group: 'fruit',
    countsAsProduce: true,
    isVegOrCitrusServing: false,
    fiberPer100g: 2.4,
    aliases: ['apple']
  },
  {
    plantId: 'orange',
    label: 'Orange',
    group: 'fruit',
    countsAsProduce: true,
    isVegOrCitrusServing: true,
    fiberPer100g: 2.4,
    aliases: ['orange', 'mandarin', 'clementine']
  },
  // Whole Grains & Legumes
  {
    plantId: 'oats',
    label: 'Oats',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 10.6,
    aliases: ['oats', 'oatmeal', 'rolled oats', 'protein oats', 'gluten-free protein oats']
  },
  {
    plantId: 'tofu',
    label: 'Tofu (Soybeans)',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 1.2,
    aliases: ['tofu', 'extra-firm tofu', 'tempeh', 'soy milk', 'soymilk']
  },
  {
    plantId: 'edamame',
    label: 'Edamame',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 5.2,
    aliases: ['edamame', 'shelled edamame']
  },
  {
    plantId: 'lentils',
    label: 'Lentils',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 7.9,
    aliases: ['lentils', 'cooked lentils', 'red lentils', 'green lentils', 'black lentils']
  },
  {
    plantId: 'chickpeas',
    label: 'Chickpeas',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 7.6,
    aliases: ['chickpeas', 'garbanzo', 'hummus']
  },
  {
    plantId: 'black_beans',
    label: 'Black Beans',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 8.7,
    aliases: ['black beans', 'kidney beans', 'pinto beans']
  },
  {
    plantId: 'quinoa',
    label: 'Quinoa',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 2.8,
    aliases: ['quinoa', 'cooked quinoa']
  },
  {
    plantId: 'brown_rice',
    label: 'Brown Rice',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 1.8,
    aliases: ['brown rice', 'wild rice']
  },
  {
    plantId: 'jasmine_rice',
    label: 'Jasmine Rice',
    group: 'legumes_grains',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 0.4,
    aliases: ['jasmine rice', 'white rice', 'cooked rice', 'basmati rice']
  },
  // Nuts & Seeds
  {
    plantId: 'chia_seeds',
    label: 'Chia Seeds',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 34.4,
    aliases: ['chia', 'chia seeds', 'black chia']
  },
  {
    plantId: 'sesame_tahini',
    label: 'Sesame / Tahini',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 9.3,
    aliases: ['sesame', 'tahini', 'sesame seeds', 'sesame oil']
  },
  {
    plantId: 'hemp_hearts',
    label: 'Hemp Hearts',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 4.0,
    aliases: ['hemp hearts', 'hemp seeds', 'shelled hemp']
  },
  {
    plantId: 'pumpkin_seeds',
    label: 'Pumpkin Seeds',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 6.0,
    aliases: ['pumpkin seeds', 'pepitas']
  },
  {
    plantId: 'flaxseed',
    label: 'Ground Flaxseed',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 27.3,
    aliases: ['flaxseed', 'ground flaxseed', 'flax meal', 'flax seeds']
  },
  {
    plantId: 'peanuts',
    label: 'Peanuts / Peanut Butter',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 6.0,
    aliases: ['peanut butter', 'peanuts', 'natural peanut butter']
  },
  {
    plantId: 'almonds',
    label: 'Almonds',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 12.5,
    aliases: ['almond butter', 'almonds', 'almond milk']
  },
  {
    plantId: 'cashews',
    label: 'Cashews',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 3.3,
    aliases: ['cashew', 'cashews']
  },
  {
    plantId: 'walnuts',
    label: 'Walnuts',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 6.7,
    aliases: ['walnut', 'walnuts']
  },
  // Herbs & Spices
  {
    plantId: 'garlic',
    label: 'Garlic',
    group: 'herbs_spices',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 2.1,
    aliases: ['garlic', 'garlic powder']
  },
  {
    plantId: 'ginger',
    label: 'Ginger',
    group: 'herbs_spices',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 2.0,
    aliases: ['ginger', 'fresh ginger']
  },
  {
    plantId: 'cinnamon',
    label: 'Cinnamon',
    group: 'herbs_spices',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 53.1,
    aliases: ['cinnamon']
  },
  {
    plantId: 'parsley',
    label: 'Parsley / Cilantro',
    group: 'herbs_spices',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 3.3,
    aliases: ['parsley', 'cilantro', 'fresh herbs']
  },
  {
    plantId: 'olive_oil',
    label: 'Olive (Oil)',
    group: 'nuts_seeds',
    countsAsProduce: false,
    isVegOrCitrusServing: false,
    fiberPer100g: 0,
    aliases: ['olive oil', 'olives']
  }
];

const PLANT_BY_ID = new Map<string, CanonicalPlantDefinition>(
  CANONICAL_PLANT_CATALOG.map((p) => [p.plantId, p])
);

export const BATCH_PRODUCE_ROTATIONS: Record<ProduceBatchId, ProduceBatchDefinition> = {
  batch_a: {
    id: 'batch_a',
    label: 'Batch A (Days 1–4)',
    dayRangeLabel: 'Days 1–4',
    summary: 'Broccoli, Baby Spinach, Cucumber, Banana, Chia Seeds, Sesame/Tahini, Lemon, Oats, Tofu',
    plantIds: [
      'broccoli',
      'baby_spinach',
      'cucumber',
      'banana',
      'chia_seeds',
      'sesame_tahini',
      'lemon',
      'oats',
      'tofu'
    ],
    plantLabels: [
      'Broccoli',
      'Baby Spinach',
      'Cucumber',
      'Banana',
      'Chia Seeds',
      'Sesame/Tahini',
      'Lemon',
      'Oats',
      'Tofu'
    ],
    shoppingItems: [
      {
        id: 'shop_batch_a_spinach',
        plantId: 'baby_spinach',
        shortName: 'Baby Spinach (Batch A)',
        name: 'Fresh Baby Spinach (Batch A • Days 1–4)',
        aisle: 'Produce',
        gramsPerWeek: 400,
        weeklyQty: '400g/wk (100g × 4 days)',
        quarterlyQty: '5,140g / 90d',
        weeklyCost: '$2.49/wk',
        quarterlyCost: '$32.01 / 3 mos',
        eli12Summary: '100g/day in Batch A savory bowls & salads (Days 1–4).',
        fullMathNotes: 'Batch A produce rotation: 100g fresh baby spinach per day across Days 1–4 = 400g/week for leafy-green volume, folate, and non-heme iron.',
        batchId: 'batch_a'
      },
      {
        id: 'shop_batch_a_cucumber',
        plantId: 'cucumber',
        shortName: 'Cucumber (Batch A)',
        name: 'Crisp English Cucumber (Batch A • Days 1–4)',
        aisle: 'Produce',
        gramsPerWeek: 320,
        weeklyQty: '320g/wk (80g × 4 days)',
        quarterlyQty: '4,114g / 90d',
        weeklyCost: '$1.49/wk',
        quarterlyCost: '$19.16 / 3 mos',
        eli12Summary: '80g/day crisp crunch for Batch A bowls & side salads.',
        fullMathNotes: 'Batch A produce rotation: 80g cucumber per day across Days 1–4 = 320g/week (about 1 large English cucumber).',
        batchId: 'batch_a'
      },
      {
        id: 'shop_batch_a_lemon',
        plantId: 'lemon',
        shortName: 'Fresh Lemons (Batch A)',
        name: 'Fresh Lemons for Vitamin C Dressing (Batch A • Days 1–4)',
        aisle: 'Produce',
        gramsPerWeek: 120,
        weeklyQty: '120g/wk (2 Lemons)',
        quarterlyQty: '1,543g / 90d',
        weeklyCost: '$1.10/wk',
        quarterlyCost: '$14.14 / 3 mos',
        eli12Summary: 'Squeeze over spinach & tofu to boost iron absorption.',
        fullMathNotes: 'Batch A Vitamin C citrus pairing: 2 fresh lemons per week (~30g juice/day across Days 1–4).',
        batchId: 'batch_a'
      }
    ]
  },
  batch_b: {
    id: 'batch_b',
    label: 'Batch B (Days 5–7)',
    dayRangeLabel: 'Days 5–7',
    summary: 'Bok Choy, Kale, Red Bell Pepper, Carrots, Frozen Berries, Hemp Hearts, Pumpkin Seeds, Edamame, Lentils, Quinoa, Brown Rice',
    plantIds: [
      'bok_choy',
      'kale',
      'red_bell_pepper',
      'carrots',
      'frozen_berries',
      'hemp_hearts',
      'pumpkin_seeds',
      'edamame',
      'lentils',
      'quinoa',
      'brown_rice'
    ],
    plantLabels: [
      'Bok Choy',
      'Kale',
      'Red Bell Pepper',
      'Carrots',
      'Frozen Berries',
      'Hemp Hearts',
      'Pumpkin Seeds',
      'Edamame',
      'Lentils',
      'Quinoa',
      'Brown Rice'
    ],
    shoppingItems: [
      {
        id: 'shop_batch_b_bok_choy_kale',
        plantId: 'bok_choy',
        shortName: 'Bok Choy or Kale (Batch B)',
        name: 'Baby Bok Choy or Lacinato Kale (Batch B • Days 5–7)',
        aisle: 'Produce',
        gramsPerWeek: 300,
        weeklyQty: '300g/wk (100g × 3 days)',
        quarterlyQty: '3,857g / 90d',
        weeklyCost: '$2.29/wk',
        quarterlyCost: '$29.44 / 3 mos',
        eli12Summary: '100g/day cruciferous greens swap for Days 5–7 bowls.',
        fullMathNotes: 'Batch B produce rotation: 100g bok choy or kale per day across Days 5–7 = 300g/week.',
        batchId: 'batch_b'
      },
      {
        id: 'shop_batch_b_pepper_carrots',
        plantId: 'red_bell_pepper',
        shortName: 'Red Bell Pepper & Carrots (Batch B)',
        name: 'Red Bell Pepper & Carrots (Batch B • Days 5–7)',
        aisle: 'Produce',
        gramsPerWeek: 300,
        weeklyQty: '300g/wk (100g × 3 days)',
        quarterlyQty: '3,857g / 90d',
        weeklyCost: '$2.15/wk',
        quarterlyCost: '$27.64 / 3 mos',
        eli12Summary: 'Colorful Vitamin C & beta-carotene veg for Days 5–7.',
        fullMathNotes: 'Batch B produce rotation: 150g red bell pepper + 150g carrots across Days 5–7 = 300g/week.',
        batchId: 'batch_b'
      },
      {
        id: 'shop_batch_b_berries',
        plantId: 'frozen_berries',
        shortName: 'Frozen Mixed Berries (Batch B)',
        name: 'Frozen Mixed Berries for Oats (Batch B • Days 5–7)',
        aisle: 'Produce',
        gramsPerWeek: 240,
        weeklyQty: '240g/wk (60g × 4 servings)',
        quarterlyQty: '3,086g / 90d',
        weeklyCost: '$1.85/wk',
        quarterlyCost: '$23.79 / 3 mos',
        eli12Summary: '60g/day sweet antioxidant boost for Overnight Oats.',
        fullMathNotes: 'Batch B fruit rotation: 60g frozen berries in Overnight Oats for polyphenols and 3.2g fiber per serving.',
        batchId: 'batch_b'
      },
      {
        id: 'shop_batch_b_seeds',
        plantId: 'hemp_hearts',
        shortName: 'Hemp Hearts & Pumpkin Seeds (Batch B)',
        name: 'Hemp Hearts + Pumpkin Seeds Topper (Batch B • Days 5–7)',
        aisle: 'Pantry',
        gramsPerWeek: 90,
        weeklyQty: '90g/wk (45g Hemp + 45g Pepitas)',
        quarterlyQty: '1,157g / 90d',
        weeklyCost: '$1.40/wk',
        quarterlyCost: '$18.00 / 3 mos',
        eli12Summary: 'Crunchy ALA omega-3, magnesium & zinc topper for Days 5–7.',
        fullMathNotes: 'Batch B seed rotation: 15g hemp hearts + 15g pumpkin seeds per day across Days 5–7 = 90g/week.',
        batchId: 'batch_b'
      },
      {
        id: 'shop_batch_b_legumes_grains',
        plantId: 'edamame',
        shortName: 'Edamame/Lentils & Quinoa/Brown Rice (Batch B)',
        name: 'Shelled Edamame or Lentils + Quinoa or Brown Rice (Batch B • Days 5–7)',
        aisle: 'Pantry',
        gramsPerWeek: 450,
        weeklyQty: '450g/wk (3 Batch B Bowls)',
        quarterlyQty: '5,786g / 90d',
        weeklyCost: '$2.65/wk',
        quarterlyCost: '$34.07 / 3 mos',
        eli12Summary: '3-day protein + whole-grain rotation for Days 5–7 bowls.',
        fullMathNotes: 'Batch B legume & whole-grain rotation: swaps into Fuel 3 on Days 5–7 to expand weekly plant diversity.',
        batchId: 'batch_b'
      }
    ]
  }
};

export const CULINARY_MEAL_BOOST_CATALOG: readonly CulinaryMealBoostOption[] = [
  // Sweet Oats compatible boosts (zero spinach, zero broccoli)
  {
    id: 'boost_frozen_berries',
    plantId: 'frozen_berries',
    name: 'Frozen Mixed Berries',
    shortName: 'Frozen Berries',
    buttonLabel: '+ 60g Frozen Berries',
    weight: '60g',
    grams: 60,
    kcal: 32,
    protein: 0.5,
    fiberGrams: 3.2,
    costPerServing: 0.42,
    countsAsProduce: true,
    benefitLabel: '+60g fruit • +3.2g fiber • antioxidants',
    compatibleProfiles: ['sweet_oats']
  },
  {
    id: 'boost_ground_flaxseed',
    plantId: 'flaxseed',
    name: 'Ground Flaxseed',
    shortName: 'Ground Flaxseed',
    buttonLabel: '+ 10g Ground Flaxseed',
    weight: '10g',
    grams: 10,
    kcal: 53,
    protein: 1.8,
    fiberGrams: 2.7,
    costPerServing: 0.12,
    countsAsProduce: false,
    benefitLabel: '+2.7g fiber • plant ALA omega-3',
    compatibleProfiles: ['sweet_oats']
  },
  {
    id: 'boost_pumpkin_seeds',
    plantId: 'pumpkin_seeds',
    name: 'Roasted Pumpkin Seeds',
    shortName: 'Pumpkin Seeds',
    buttonLabel: '+ 15g Pumpkin Seeds',
    weight: '15g',
    grams: 15,
    kcal: 84,
    protein: 4.5,
    fiberGrams: 0.9,
    costPerServing: 0.24,
    countsAsProduce: false,
    benefitLabel: '+4.5g protein • zinc & magnesium',
    compatibleProfiles: ['sweet_oats']
  },
  // Sweet Shake — ONLY in explicit Blender Mode
  {
    id: 'boost_blender_spinach',
    plantId: 'baby_spinach',
    name: 'Baby Spinach (Blender)',
    shortName: 'Baby Spinach',
    buttonLabel: '+ 40g Baby Spinach',
    weight: '40g',
    grams: 40,
    kcal: 9,
    protein: 1.2,
    fiberGrams: 0.9,
    costPerServing: 0.22,
    countsAsProduce: true,
    benefitLabel: '+40g leafy greens (Blender mode)',
    compatibleProfiles: ['sweet_shake'],
    requiresBlenderMode: true
  },
  // Savory Bowl & Side Salad — high-volume produce boosts to reach 400g+/day
  {
    id: 'boost_savory_spinach',
    plantId: 'baby_spinach',
    name: 'Fresh Baby Spinach',
    shortName: 'Spinach',
    buttonLabel: '+ 100g Spinach',
    weight: '100g',
    grams: 100,
    kcal: 23,
    protein: 2.9,
    fiberGrams: 2.2,
    costPerServing: 0.55,
    countsAsProduce: true,
    benefitLabel: '+100g leafy greens • folate & iron',
    compatibleProfiles: ['savory_bowl', 'side_salad']
  },
  {
    id: 'boost_savory_cruciferous',
    plantId: 'broccoli',
    name: 'Broccoli / Bok Choy',
    shortName: 'Broccoli / Bok Choy',
    buttonLabel: '+ 100g Broccoli / Bok Choy',
    weight: '100g',
    grams: 100,
    kcal: 31,
    protein: 2.5,
    fiberGrams: 2.4,
    costPerServing: 0.52,
    countsAsProduce: true,
    benefitLabel: '+100g cruciferous veg • Vitamin C',
    compatibleProfiles: ['savory_bowl', 'side_salad']
  },
  {
    id: 'boost_savory_colorful_veg',
    plantId: 'red_bell_pepper',
    name: 'Red Bell Pepper / Carrots / Tomatoes',
    shortName: 'Bell Pepper / Carrots',
    buttonLabel: '+ 80g Red Bell Pepper / Carrots / Tomatoes',
    weight: '80g',
    grams: 80,
    kcal: 24,
    protein: 0.8,
    fiberGrams: 1.8,
    costPerServing: 0.48,
    countsAsProduce: true,
    benefitLabel: '+80g colorful veg • Vitamin C & crunch',
    compatibleProfiles: ['savory_bowl', 'side_salad']
  }
];

function parseGramsFromIngredient(item: IngredientInputLike): number {
  const rawNum = Number(item.grams);
  if (Number.isFinite(rawNum) && rawNum > 0) {
    return rawNum;
  }
  const weightText = String(item.weight ?? '').trim().toLowerCase();
  if (!weightText) return 0;
  // Ignore pure liquid ml entries like "350 ml cold water" unless milk/juice
  const gMatch = weightText.match(/(\d[\d,]*(?:\.\d+)?)\s*(kg|g)\b/i);
  if (gMatch) {
    const val = parseFloat(gMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0) {
      return gMatch[2].toLowerCase() === 'kg' ? val * 1000 : val;
    }
  }
  const mlMatch = weightText.match(/(\d[\d,]*(?:\.\d+)?)\s*ml\b/i);
  if (mlMatch) {
    const hay = `${item.name || ''} ${item.label || ''}`.toLowerCase();
    if (hay.includes('lemon') || hay.includes('lime') || hay.includes('citrus')) {
      const val = parseFloat(mlMatch[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val > 0) return val;
    }
  }
  return 0;
}

/**
 * Matches an ingredient label/name to canonical plant species definitions.
 * Supports combo strings like "Red Bell Pepper / Carrots / Tomatoes" or "Almond & Cashew Milk".
 */
export function matchCanonicalPlantsInText(rawText: string): CanonicalPlantDefinition[] {
  const clean = String(rawText || '').trim().toLowerCase();
  if (!clean) return [];
  // Ignore pure water, salt, creatine, vitamin D3, pea isolate powder (refined isolate, not whole plant serving)
  if (
    /\b(cold water|filtered water|iodized salt|table salt|creatine|vitamin d3|nutritional yeast)\b/.test(clean)
  ) {
    return [];
  }

  const matched: CanonicalPlantDefinition[] = [];
  const seen = new Set<string>();

  for (const def of CANONICAL_PLANT_CATALOG) {
    if (seen.has(def.plantId)) continue;
    for (const alias of def.aliases) {
      if (clean.includes(alias)) {
        // Avoid double-matching "brown rice" as "jasmine rice"
        if (def.plantId === 'jasmine_rice' && clean.includes('brown rice')) {
          continue;
        }
        // Avoid matching refined pea protein isolate as whole legume produce
        if (clean.includes('protein isolate') || clean.includes('pea protein')) {
          continue;
        }
        matched.push(def);
        seen.add(def.plantId);
        break;
      }
    }
  }
  return matched;
}

/**
 * Computes daily produce grams (vs 400g WHO minimum) and estimated dietary fiber
 * (vs 30g/day) across planned/logged meals and side salads.
 */
export function computeDailyProduceAndFiber(input: {
  meals?: readonly MealInputLike[] | Record<string, MealInputLike> | null;
  addedSideSalads?: readonly SideSaladInputLike[] | null;
  extraIngredients?: readonly IngredientInputLike[] | null;
}): DailyProduceAndFiberSummary {
  const allItems: IngredientInputLike[] = [];

  if (Array.isArray(input.meals)) {
    for (const meal of input.meals) {
      if (meal && Array.isArray(meal.items)) {
        allItems.push(...meal.items);
      }
    }
  } else if (input.meals && typeof input.meals === 'object') {
    for (const meal of Object.values(input.meals)) {
      if (meal && Array.isArray(meal.items)) {
        allItems.push(...meal.items);
      }
    }
  }

  if (Array.isArray(input.addedSideSalads)) {
    for (const salad of input.addedSideSalads) {
      if (!salad) continue;
      if (Array.isArray(salad.ingredients) && salad.ingredients.length > 0) {
        allItems.push(...salad.ingredients);
      } else if (salad.shortName && Number(salad.weightGrams) > 0) {
        allItems.push({ name: salad.shortName, grams: Number(salad.weightGrams) });
      }
    }
  }

  if (Array.isArray(input.extraIngredients)) {
    allItems.push(...input.extraIngredients);
  }

  let produceGrams = 0;
  let fiberGrams = 0;
  let vegCitrusGrams = 0;
  let leafyGreensGrams = 0;
  let cruciferousGrams = 0;
  let colorfulVegFruitGrams = 0;
  let legumesGrainsGrams = 0;
  let nutsSeedsGrams = 0;

  const matchedByPlant = new Map<string, PlantMatchRecord>();

  for (const item of allItems) {
    if (!item || typeof item !== 'object') continue;
    const text = `${item.label || ''} ${item.name || ''} ${item.shortName || ''}`.trim();
    const grams = parseGramsFromIngredient(item);
    if (!text) continue;

    const plants = matchCanonicalPlantsInText(text);
    if (plants.length === 0) continue;

    const splitGrams = grams > 0 ? grams / plants.length : 0;
    for (const plant of plants) {
      const itemFiber = splitGrams > 0 ? (splitGrams * plant.fiberPer100g) / 100 : 0;
      if (plant.countsAsProduce) {
        produceGrams += splitGrams;
      }
      if (plant.isVegOrCitrusServing) {
        vegCitrusGrams += splitGrams;
      }
      fiberGrams += itemFiber;

      if (plant.group === 'leafy_greens') leafyGreensGrams += splitGrams;
      else if (plant.group === 'cruciferous') cruciferousGrams += splitGrams;
      else if (plant.group === 'colorful_produce' || plant.group === 'fruit') colorfulVegFruitGrams += splitGrams;
      else if (plant.group === 'legumes_grains') legumesGrainsGrams += splitGrams;
      else if (plant.group === 'nuts_seeds') nutsSeedsGrams += splitGrams;

      const existing = matchedByPlant.get(plant.plantId);
      if (existing) {
        existing.grams = Math.round(existing.grams + splitGrams);
        existing.fiberGrams = +(existing.fiberGrams + itemFiber).toFixed(1);
      } else {
        matchedByPlant.set(plant.plantId, {
          plantId: plant.plantId,
          label: plant.label,
          group: plant.group,
          grams: Math.round(splitGrams),
          fiberGrams: +itemFiber.toFixed(1),
          countsAsProduce: plant.countsAsProduce
        });
      }
    }
  }

  const roundedProduce = Math.round(produceGrams);
  const roundedFiber = Math.round(fiberGrams * 10) / 10;
  // Standard serving = ~80g veg/citrus
  const vegCitrusServingCount = Math.floor(vegCitrusGrams / 80);

  return {
    produceGrams: roundedProduce,
    produceTargetGrams: WHO_DAILY_PRODUCE_TARGET_GRAMS,
    producePercent: Math.min(100, Math.round((roundedProduce / WHO_DAILY_PRODUCE_TARGET_GRAMS) * 100)),
    fiberGrams: roundedFiber,
    fiberTargetGrams: DAILY_FIBER_TARGET_GRAMS,
    fiberPercent: Math.min(100, Math.round((roundedFiber / DAILY_FIBER_TARGET_GRAMS) * 100)),
    vegCitrusServingCount,
    categoryBreakdown: {
      leafyGreensGrams: Math.round(leafyGreensGrams),
      cruciferousGrams: Math.round(cruciferousGrams),
      colorfulVegFruitGrams: Math.round(colorfulVegFruitGrams),
      legumesGrainsGrams: Math.round(legumesGrainsGrams),
      nutsSeedsGrams: Math.round(nutsSeedsGrams)
    },
    matchedPlants: Array.from(matchedByPlant.values()),
    uniquePlantIdsToday: Array.from(matchedByPlant.keys())
  };
}

/**
 * Resolves whether Batch A (Days 1–4) or Batch B (Days 5–7) is active for a given day index (0-6).
 */
export function resolveActiveProduceBatch(
  dayIndex: number,
  rotationMode: ProduceBatchRotationMode = 'auto'
): ProduceBatchDefinition {
  if (rotationMode === 'batch_a') return BATCH_PRODUCE_ROTATIONS.batch_a;
  if (rotationMode === 'batch_b') return BATCH_PRODUCE_ROTATIONS.batch_b;
  const safeIdx = Math.max(0, Math.min(6, Math.floor(Number(dayIndex) || 0)));
  return safeIdx <= 3 ? BATCH_PRODUCE_ROTATIONS.batch_a : BATCH_PRODUCE_ROTATIONS.batch_b;
}

/**
 * Counts unique canonical plant species across an active 7-day week (30 plants/week target).
 * Combines explicit day meal items, side salads, and active Batch A / Batch B rotation sets.
 */
export function computeWeeklyPlantDiversity(input: {
  weeklyMeals?: readonly MealInputLike[] | null;
  weeklySideSalads?: readonly SideSaladInputLike[] | null;
  includeBatchA?: boolean;
  includeBatchB?: boolean;
  extraPlantIds?: readonly string[] | null;
}): WeeklyPlantDiversitySummary {
  const uniqueIds = new Set<string>();

  const addById = (id: string) => {
    if (PLANT_BY_ID.has(id)) {
      uniqueIds.add(id);
    }
  };

  if (input.includeBatchA) {
    for (const pid of BATCH_PRODUCE_ROTATIONS.batch_a.plantIds) addById(pid);
  }
  if (input.includeBatchB) {
    for (const pid of BATCH_PRODUCE_ROTATIONS.batch_b.plantIds) addById(pid);
  }

  if (Array.isArray(input.extraPlantIds)) {
    for (const pid of input.extraPlantIds) addById(pid);
  }

  if (Array.isArray(input.weeklyMeals)) {
    for (const meal of input.weeklyMeals) {
      if (!meal || !Array.isArray(meal.items)) continue;
      for (const item of meal.items) {
        const text = `${item?.label || ''} ${item?.name || ''} ${item?.shortName || ''}`.trim();
        for (const plant of matchCanonicalPlantsInText(text)) {
          uniqueIds.add(plant.plantId);
        }
      }
    }
  }

  if (Array.isArray(input.weeklySideSalads)) {
    for (const salad of input.weeklySideSalads) {
      if (!salad) continue;
      if (Array.isArray(salad.ingredients) && salad.ingredients.length > 0) {
        for (const ing of salad.ingredients) {
          const text = `${ing?.label || ''} ${ing?.name || ''} ${ing?.shortName || ''}`.trim();
          for (const plant of matchCanonicalPlantsInText(text)) {
            uniqueIds.add(plant.plantId);
          }
        }
      } else if (salad.shortName) {
        for (const plant of matchCanonicalPlantsInText(salad.shortName)) {
          uniqueIds.add(plant.plantId);
        }
      }
    }
  }

  const byGroup: Record<PlantCategoryGroup, string[]> = {
    leafy_greens: [],
    cruciferous: [],
    colorful_produce: [],
    fruit: [],
    legumes_grains: [],
    nuts_seeds: [],
    herbs_spices: []
  };

  const uniquePlantIds = Array.from(uniqueIds);
  const uniquePlantLabels: string[] = [];

  for (const pid of uniquePlantIds) {
    const def = PLANT_BY_ID.get(pid);
    if (!def) continue;
    uniquePlantLabels.push(def.label);
    byGroup[def.group].push(def.label);
  }

  return {
    uniquePlantsCount: uniquePlantIds.length,
    targetPlantsPerWeek: WEEKLY_PLANT_VARIETY_TARGET,
    progressPercent: Math.min(100, Math.round((uniquePlantIds.length / WEEKLY_PLANT_VARIETY_TARGET) * 100)),
    uniquePlantIds,
    uniquePlantLabels,
    byGroup
  };
}

/**
 * Classifies a meal slot into one of the four culinary pairing profiles.
 */
export function classifyMealCulinaryProfile(
  slotId: string,
  mealTitle?: string | null,
  items?: readonly IngredientInputLike[] | null
): CulinaryMealProfile {
  const cleanSlot = String(slotId || '').trim().toLowerCase();
  const cleanTitle = String(mealTitle || '').trim().toLowerCase();

  if (cleanSlot === 'side_salad' || cleanTitle.includes('salad')) {
    return 'side_salad';
  }
  if (cleanSlot === 'post_oats' || cleanTitle.includes('oats') || cleanTitle.includes('oatmeal')) {
    return 'sweet_oats';
  }
  if (cleanSlot === 'pre_shake' || cleanSlot === 'dinner' || cleanTitle.includes('shake')) {
    // Check if dinner was customized to a savory meal instead of a shake
    if (cleanSlot === 'dinner' && Array.isArray(items) && items.length > 0) {
      const hay = items.map((i) => `${i?.name || ''} ${i?.label || ''}`.toLowerCase()).join(' ');
      if (hay.includes('tofu') || hay.includes('rice') || hay.includes('chicken') || hay.includes('lentil')) {
        return 'savory_bowl';
      }
    }
    return 'sweet_shake';
  }
  return 'savory_bowl';
}

/**
 * Returns culinary-safe 1-tap meal boosts for a given meal profile.
 * - `sweet_oats`: Frozen Berries, Ground Flaxseed, Pumpkin Seeds ONLY (blocks spinach & broccoli).
 * - `sweet_shake`: ZERO raw vegetables in standard Shaker mode; permits ONLY `+ 40g Baby Spinach` when `blenderMode` is explicitly true (never broccoli).
 * - `savory_bowl` / `side_salad`: Concentrated leafy greens & cruciferous/colorful boosts (`+100g Spinach`, `+100g Broccoli/Bok Choy`, `+80g Red Bell Pepper/Carrots/Tomatoes`).
 */
export function getValidMealBoosts(
  profile: CulinaryMealProfile,
  options?: { blenderMode?: boolean; activeBatchId?: ProduceBatchId }
): CulinaryMealBoostOption[] {
  const blenderMode = Boolean(options?.blenderMode);
  const activeBatchId = options?.activeBatchId || 'batch_a';

  return CULINARY_MEAL_BOOST_CATALOG.filter((boost) => {
    if (!boost.compatibleProfiles.includes(profile)) return false;
    if (boost.requiresBlenderMode && !blenderMode) return false;
    return true;
  }).map((boost) => {
    if (boost.id === 'boost_savory_cruciferous' && activeBatchId === 'batch_b') {
      return {
        ...boost,
        plantId: 'bok_choy',
        name: 'Steamed Baby Bok Choy',
        shortName: 'Bok Choy',
        buttonLabel: '+ 100g Bok Choy / Kale'
      };
    }
    return { ...boost };
  });
}

/**
 * Calculates evidence-based daily protein range (`1.6–2.2 g/kg`) and default scoop cap.
 */
export function computeRecommendedProteinRange(weightKg?: number | null): ProteinTargetRecommendation {
  const safeWeight = Number.isFinite(Number(weightKg)) && Number(weightKg) >= 35 ? Number(weightKg) : 69;
  const minGrams = Math.round(safeWeight * PROTEIN_MIN_G_PER_KG);
  const maxGrams = Math.round(safeWeight * PROTEIN_MAX_G_PER_KG);
  const defaultTargetGrams = Math.round(safeWeight * PROTEIN_DEFAULT_G_PER_KG);
  return {
    weightKg: safeWeight,
    minGrams,
    maxGrams,
    defaultTargetGrams,
    rangeLabel: `${minGrams}–${maxGrams}g (${PROTEIN_MIN_G_PER_KG}–${PROTEIN_MAX_G_PER_KG} g/kg)`,
    defaultMaxPowderScoopsPerDay: DEFAULT_MAX_POWDER_SCOOPS_PER_DAY
  };
}

/**
 * Estimates resting metabolic floor (Mifflin-St Jeor BMR).
 */
export function estimateMifflinStJeorBmr(input?: {
  weightKg?: number | null;
  heightCm?: number | null;
  ageYears?: number | null;
  sex?: 'male' | 'female' | 'neutral' | string | null;
}): number {
  const weightKg = Number.isFinite(Number(input?.weightKg)) && Number(input?.weightKg) >= 35 ? Number(input?.weightKg) : 69;
  const heightCm = Number.isFinite(Number(input?.heightCm)) && Number(input?.heightCm) >= 120 ? Number(input?.heightCm) : 173;
  const ageYears = Number.isFinite(Number(input?.ageYears)) && Number(input?.ageYears) >= 15 ? Number(input?.ageYears) : 30;
  const sexRaw = String(input?.sex || 'male').trim().toLowerCase();
  const sexOffset = sexRaw === 'female' ? -161 : sexRaw === 'neutral' ? -78 : 5;
  return Math.round(10 * weightKg + 6.25 * heightCm - 5 * ageYears + sexOffset);
}

/**
 * Evaluates calm, soft-amber safety guardrails without ever scolding in red or blocking manual overrides.
 */
export function evaluateNutritionSafetyGuardrails(input: {
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyProduceGrams: number;
  weightKg?: number | null;
  heightCm?: number | null;
  ageYears?: number | null;
  sex?: string | null;
  powderScoopsPerDay?: number | null;
  manualProteinOverride?: boolean;
}): NutritionSafetyEvaluation {
  const recommendedProtein = computeRecommendedProteinRange(input.weightKg);
  const estimatedBmrKcal = estimateMifflinStJeorBmr({
    weightKg: input.weightKg,
    heightCm: input.heightCm,
    ageYears: input.ageYears,
    sex: input.sex
  });

  const safeKcal = Math.max(0, Math.round(Number(input.dailyCalorieTarget) || 0));
  const safeProt = Math.max(0, Math.round(Number(input.dailyProteinTarget) || 0));
  const safeProduce = Math.max(0, Math.round(Number(input.dailyProduceGrams) || 0));
  const powderScoopsPerDay = Math.max(0, Number(input.powderScoopsPerDay) || 0);

  const isBelowRestingCalorieFloor = safeKcal > 0 && safeKcal < estimatedBmrKcal;
  const isProduceBelowAmberFloor = safeProduce < PRODUCE_AMBER_FLOOR_GRAMS;

  const notices: NutritionSafetyNotice[] = [];

  if (isBelowRestingCalorieFloor) {
    notices.push({
      id: 'calorie_below_bmr',
      tone: 'amber',
      icon: 'info',
      title: 'Below resting energy floor',
      message: `Today's ${safeKcal.toLocaleString()} kcal target sits below your ~${estimatedBmrKcal.toLocaleString()} kcal resting estimate. You can raise it anytime in Prep & Stock.`,
      blocksManualEdit: false
    });
  }

  if (isProduceBelowAmberFloor) {
    notices.push({
      id: 'produce_under_250g',
      tone: 'amber',
      icon: 'leaf',
      title: `Produce is ${safeProduce}g / ${WHO_DAILY_PRODUCE_TARGET_GRAMS}g`,
      message: `Planned produce is under ${PRODUCE_AMBER_FLOOR_GRAMS}g today. Add greens in Customize or tap + Add Fresh Side Salad.`,
      blocksManualEdit: false
    });
  }

  if (!input.manualProteinOverride && safeProt > recommendedProtein.maxGrams) {
    notices.push({
      id: 'protein_above_range',
      tone: 'amber',
      icon: 'scale',
      title: 'Protein above 2.2 g/kg range',
      message: `Evidence-based target for ${recommendedProtein.weightKg}kg is ${recommendedProtein.minGrams}–${recommendedProtein.maxGrams}g/day (${PROTEIN_MIN_G_PER_KG}–${PROTEIN_MAX_G_PER_KG} g/kg). Your override stays unlocked.`,
      blocksManualEdit: false
    });
  }

  if (!input.manualProteinOverride && powderScoopsPerDay > DEFAULT_MAX_POWDER_SCOOPS_PER_DAY) {
    notices.push({
      id: 'powder_scoops_high',
      tone: 'amber',
      icon: 'info',
      title: 'More than 2 liquid powder scoops',
      message: 'Default plans cap protein powder at 1–2 scoops/day so whole foods cover fiber and micronutrients.',
      blocksManualEdit: false
    });
  }

  const effectiveProteinTargetGrams = input.manualProteinOverride
    ? safeProt
    : Math.min(recommendedProtein.maxGrams, Math.max(recommendedProtein.minGrams, safeProt || recommendedProtein.defaultTargetGrams));

  return {
    estimatedBmrKcal,
    recommendedProtein,
    effectiveProteinTargetGrams,
    powderScoopsPerDay,
    isBelowRestingCalorieFloor,
    isProduceBelowAmberFloor,
    notices
  };
}

/**
 * Replaces overstated "100% Micronutrient Coverage" claims with a transparent two-part checklist.
 */
export function evaluateHonestMicronutrientStatus(input?: {
  dailyProduceGrams?: number;
  vegCitrusServingCount?: number;
  hasAlaSeedsToday?: boolean;
}): HonestMicronutrientStatus {
  const produceGrams = Math.max(0, Math.round(Number(input?.dailyProduceGrams) || 0));
  const vegCitrusServings = Math.max(
    0,
    Math.floor(Number(input?.vegCitrusServingCount) || Math.floor(produceGrams / 80))
  );
  const vitCMet = vegCitrusServings >= 2 || produceGrams >= 160;
  const hasAla = input?.hasAlaSeedsToday !== false;

  return {
    headline: 'Transparent Micronutrient Checklist',
    subheadline: 'Verified staples in your plan vs. nutrients that depend on fresh produce or optional supplements.',
    verifiedInPlan: [
      {
        id: 'micro_b12',
        nutrient: 'Vitamin B12',
        status: 'verified',
        badgeLabel: 'Verified in Plan',
        sourceNote: 'Covered by fortified nutritional yeast (12g/day) and fortified plant milk.'
      },
      {
        id: 'micro_d3',
        nutrient: 'Vitamin D3',
        status: 'verified',
        badgeLabel: 'Verified in Plan',
        sourceNote: 'Covered by your daily Vitamin D3 capsule taken with a fat-containing meal.'
      },
      {
        id: 'micro_iodine',
        nutrient: 'Iodine',
        status: 'verified',
        badgeLabel: 'Verified in Plan',
        sourceNote: 'Covered by 1.5g iodized table salt (use iodized salt, not sea or Himalayan salt).'
      }
    ],
    needsProduceOrSupplement: [
      {
        id: 'micro_vitc_folate',
        nutrient: 'Vitamin C & Folate',
        status: vitCMet ? 'met_today' : 'needs_produce',
        badgeLabel: vitCMet ? 'Met Today (2+ veg/citrus)' : 'Needs 2+ Veg / Citrus Servings',
        sourceNote: vitCMet
          ? `Met today with ${produceGrams}g produce (${Math.max(2, vegCitrusServings)} veg/citrus servings).`
          : `Currently ${produceGrams}g produce. Add 2+ servings of leafy greens, bell pepper, broccoli, or citrus to hit daily Vitamin C & Folate.`
      },
      {
        id: 'micro_omega3_epa_dha',
        nutrient: 'Omega-3 EPA/DHA',
        status: 'optional_supplement',
        badgeLabel: 'Optional Algae Supplement',
        sourceNote: hasAla
          ? 'Plant ALA from chia, hemp, or flaxseed is present. Consider an optional algae-oil EPA/DHA supplement for direct marine-equivalent omega-3.'
          : 'Add chia, hemp, or ground flaxseed for plant ALA, plus an optional algae-oil EPA/DHA supplement.'
      }
    ]
  };
}

/**
 * Syncs active Batch A / Batch B produce & plant items into weekly shopping categories
 * without duplicating existing items.
 */
export function syncActiveBatchToShoppingCategories<
  T extends { category?: string; items?: Array<Record<string, unknown>> }
>(input: {
  categories: T[];
  rotationMode?: ProduceBatchRotationMode;
  dayIndex?: number;
  period?: 'weekly' | 'quarterly';
}): { categories: T[]; activeBatch: ProduceBatchDefinition; addedItemIds: string[] } {
  const mode = input.rotationMode || 'auto';
  const activeBatch = resolveActiveProduceBatch(input.dayIndex ?? 0, mode);
  const period = input.period === 'quarterly' ? 'quarterly' : 'weekly';

  const batchesToInclude: ProduceBatchDefinition[] =
    mode === 'auto'
      ? [BATCH_PRODUCE_ROTATIONS.batch_a, BATCH_PRODUCE_ROTATIONS.batch_b]
      : [activeBatch];

  const cloned = input.categories.map((cat) => ({
    ...cat,
    items: Array.isArray(cat.items) ? cat.items.map((it) => ({ ...it })) : []
  })) as T[];

  const produceCat =
    cloned.find((c) => /produce|fridge/i.test(String(c.category || ''))) || cloned[0];
  const pantryCat =
    cloned.find((c) => /pantry|grain|dry/i.test(String(c.category || ''))) || cloned[1] || produceCat;

  const existingIds = new Set<string>();
  for (const cat of cloned) {
    for (const it of cat.items || []) {
      if (it && typeof it.id === 'string') existingIds.add(it.id);
    }
  }

  const addedItemIds: string[] = [];

  for (const batch of batchesToInclude) {
    for (const entry of batch.shoppingItems) {
      if (existingIds.has(entry.id)) continue;
      const targetCat = entry.aisle === 'Pantry' ? pantryCat : produceCat;
      if (!targetCat || !Array.isArray(targetCat.items)) continue;
      targetCat.items.push({
        id: entry.id,
        shortName: entry.shortName,
        name: entry.name,
        qty: period === 'quarterly' ? entry.quarterlyQty : entry.weeklyQty,
        weeklyQty: entry.weeklyQty,
        quarterlyQty: entry.quarterlyQty,
        weeklyCost: entry.weeklyCost,
        quarterlyCost: entry.quarterlyCost,
        eli12Summary: entry.eli12Summary,
        fullMathNotes: entry.fullMathNotes,
        note: entry.fullMathNotes,
        isBatchRotationItem: true,
        batchRotationId: entry.batchId,
        plantId: entry.plantId
      });
      existingIds.add(entry.id);
      addedItemIds.push(entry.id);
    }
  }

  return {
    categories: cloned,
    activeBatch,
    addedItemIds
  };
}
