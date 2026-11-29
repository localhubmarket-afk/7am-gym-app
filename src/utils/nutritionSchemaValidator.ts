/**
 * Strict Backend Nutrition Schema Validator & Anti-Macro-Shortcut Auditor
 *
 * Enforces the exact backend JSON contract:
 * {
 *   "nutritional_audit": {
 *     "liquid_meals_count": 1,
 *     "carbohydrate_sources": ["oats", "lentils", "sweet potato"],
 *     "has_legumes": true,
 *     "has_dark_greens": true,
 *     "has_omega_3": true,
 *     "has_b12": true
 *   },
 *   "daily_meals": [ ... ]
 * }
 */

export interface NutritionalAudit {
  liquid_meals_count: number;
  carbohydrate_sources: string[];
  has_legumes: boolean;
  has_dark_greens: boolean;
  has_omega_3: boolean;
  has_b12: boolean;
}

export interface DailyMealObject {
  id: string;
  name: string;
  meal_type: 'liquid' | 'solid';
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ingredients: string[];
  prep_summary?: string;
}

export interface BackendNutritionPlanResponse {
  nutritional_audit: NutritionalAudit;
  daily_meals: DailyMealObject[];
}

export interface NutritionValidationOptions {
  maxLiquidMeals?: number;
  minCarbohydrateSources?: number;
  requireCompleteMicronutrients?: boolean;
  strictIngredientCrossCheck?: boolean;
}

export interface NutritionValidationResult {
  valid: boolean;
  errors: string[];
  computedAudit: NutritionalAudit;
}

const LIQUID_MEAL_REGEX = /\b(shake|smoothie|drink|beverage|liquid\s+meal|protein\s+water)\b/i;
const SOLID_OVERRIDE_REGEX = /\b(overnight\s+oats|oatmeal\s+bowl|porridge|tofu\s+bowl|lentil\s+bowl|stir[- ]?fry|salad|plate|wrap|chili|curry)\b/i;

const WHOLE_CARB_KEYWORDS: Array<{ canonical: string; pattern: RegExp }> = [
  { canonical: 'oats', pattern: /\b(oats|oatmeal|rolled\s+oats)\b/i },
  { canonical: 'lentils', pattern: /\b(lentil|lentils|red\s+lentils|green\s+lentils)\b/i },
  { canonical: 'sweet potato', pattern: /\b(sweet\s+potato|sweet\s+potatoes|yam|yams)\b/i },
  { canonical: 'quinoa', pattern: /\b(quinoa)\b/i },
  { canonical: 'brown rice', pattern: /\b(brown\s+rice)\b/i },
  { canonical: 'jasmine rice', pattern: /\b(jasmine\s+rice|white\s+rice|basmati\s+rice|\brice\b)\b/i },
  { canonical: 'chickpeas', pattern: /\b(chickpea|chickpeas|garbanzo)\b/i },
  { canonical: 'black beans', pattern: /\b(black\s+beans|kidney\s+beans|pinto\s+beans|\bbeans\b)\b/i },
  { canonical: 'potatoes', pattern: /\b(yukon\s+gold|red\s+potatoes|russet\s+potato|baked\s+potato)\b/i },
  { canonical: 'banana', pattern: /\b(banana|bananas)\b/i },
  { canonical: 'berries', pattern: /\b(berries|blueberries|strawberries|raspberries)\b/i },
  { canonical: 'whole grain bread', pattern: /\b(ezekiel|whole[- ]grain\s+bread|sprouted\s+bread|whole\s+wheat)\b/i }
];

const LEGUME_REGEX =
  /\b(lentil|lentils|chickpea|chickpeas|black\s+beans|kidney\s+beans|pinto\s+beans|navy\s+beans|edamame|soybeans|tofu|tempeh|split\s+peas|lupini|hummus)\b/i;

const DARK_GREENS_REGEX =
  /\b(spinach|kale|broccoli|swiss\s+chard|collard\s+greens|collards|bok\s+choy|arugula|mustard\s+greens|watercress|dark\s+leafy\s+greens|brussels\s+sprouts)\b/i;

const OMEGA_3_REGEX =
  /\b(chia\s+seeds|chia|ground\s+flax|flaxseed|flax\s+seeds|hemp\s+seeds|hemp\s+hearts|walnuts|algae\s+oil|algal\s+dha|omega[- ]?3|salmon|sardines|mackerel|trout)\b/i;

const B12_REGEX =
  /\b(nutritional\s+yeast|fortified\s+soy\s+milk|fortified\s+almond|fortified\s+oat\s+milk|fortified\s+plant\s+milk|vitamin\s+b12|\bb12\b|cyanocobalamin|methylcobalamin|eggs|salmon|sardines|greek\s+yogurt|cottage\s+cheese)\b/i;

function extractMealIngredientsText(meal: Record<string, any>): string {
  const parts: string[] = [
    String(meal.name || meal.title || ''),
    String(meal.prep_summary || meal.tip || '')
  ];
  if (Array.isArray(meal.ingredients)) {
    for (const item of meal.ingredients) {
      if (typeof item === 'string') {
        parts.push(item);
      } else if (item && typeof item === 'object') {
        parts.push(String(item.name || item.label || ''));
      }
    }
  } else if (typeof meal.ingredients === 'string') {
    parts.push(meal.ingredients);
  }
  return parts.join(' ');
}

export function isLiquidMealItem(meal: Record<string, any>): boolean {
  if (!meal || typeof meal !== 'object') return false;
  if (meal.meal_type === 'liquid' || meal.is_liquid === true) return true;
  if (meal.meal_type === 'solid' || meal.is_liquid === false) return false;
  const label = `${String(meal.name || meal.title || '')} ${String(meal.slotId || meal.id || '')}`;
  if (SOLID_OVERRIDE_REGEX.test(label)) return false;
  return LIQUID_MEAL_REGEX.test(label);
}

/**
 * Deterministically inspects daily_meals to compute the true nutritional_audit
 * so AI models cannot hallucinate `true` flags while omitting whole-food nutrients.
 */
export function computeDeterministicNutritionalAudit(dailyMeals: Array<Record<string, any>>): NutritionalAudit {
  const meals = Array.isArray(dailyMeals) ? dailyMeals : [];
  let liquidCount = 0;
  const carbSet = new Set<string>();
  let hasLegumes = false;
  let hasDarkGreens = false;
  let hasOmega3 = false;
  let hasB12 = false;

  for (const meal of meals) {
    if (!meal || typeof meal !== 'object') continue;
    if (isLiquidMealItem(meal)) {
      liquidCount += 1;
    }
    const text = extractMealIngredientsText(meal);
    for (const entry of WHOLE_CARB_KEYWORDS) {
      if (entry.pattern.test(text)) {
        carbSet.add(entry.canonical);
      }
    }
    if (LEGUME_REGEX.test(text)) hasLegumes = true;
    if (DARK_GREENS_REGEX.test(text)) hasDarkGreens = true;
    if (OMEGA_3_REGEX.test(text)) hasOmega3 = true;
    if (B12_REGEX.test(text)) hasB12 = true;
  }

  return {
    liquid_meals_count: liquidCount,
    carbohydrate_sources: Array.from(carbSet),
    has_legumes: hasLegumes,
    has_dark_greens: hasDarkGreens,
    has_omega_3: hasOmega3,
    has_b12: hasB12
  };
}

/**
 * Validates Atwater energy math (4 kcal/g protein + 4 kcal/g carbs + 9 kcal/g fat)
 * to catch impossible AI macro-shortcut numbers.
 */
export function checkMealAtwaterMath(meal: Record<string, any>): { valid: boolean; reason?: string } {
  const calories = Number(meal.calories ?? meal.kcal);
  const protein = Number(meal.protein_g ?? meal.protein);
  const carbs = meal.carbs_g !== undefined || meal.carbs !== undefined ? Number(meal.carbs_g ?? meal.carbs) : null;
  const fat = meal.fat_g !== undefined || meal.fat !== undefined ? Number(meal.fat_g ?? meal.fat) : null;

  if (!Number.isFinite(calories) || calories <= 0) {
    return { valid: false, reason: `Meal "${meal.name || 'Unnamed'}" must have positive calories.` };
  }
  if (!Number.isFinite(protein) || protein < 0) {
    return { valid: false, reason: `Meal "${meal.name || 'Unnamed'}" must have a valid protein_g number.` };
  }
  if (protein * 4 > calories + 20) {
    return {
      valid: false,
      reason: `Meal "${meal.name || 'Unnamed'}" claims ${protein}g protein in only ${calories} kcal (impossible Atwater math).`
    };
  }

  if (carbs !== null && fat !== null) {
    if (!Number.isFinite(carbs) || carbs < 0 || !Number.isFinite(fat) || fat < 0) {
      return { valid: false, reason: `Meal "${meal.name || 'Unnamed'}" has invalid carbs_g or fat_g.` };
    }
    const expectedKcal = protein * 4 + carbs * 4 + fat * 9;
    const maxDrift = Math.max(50, calories * 0.22);
    if (Math.abs(expectedKcal - calories) > maxDrift) {
      return {
        valid: false,
        reason: `Meal "${meal.name || 'Unnamed'}" macro math (${Math.round(expectedKcal)} kcal from macros) drifts too far from ${calories} kcal.`
      };
    }
  }

  return { valid: true };
}

/**
 * Strictly validates that a backend nutrition API response matches the required JSON schema
 * and prevents macro-shortcut errors (such as multiple protein shakes or missing micronutrients).
 */
export function validateBackendNutritionPayload(
  payload: unknown,
  options: NutritionValidationOptions = {}
): NutritionValidationResult {
  const maxLiquidMeals = options.maxLiquidMeals ?? 1;
  const minCarbSources = options.minCarbohydrateSources ?? 2;
  const requireCompleteMicros = options.requireCompleteMicronutrients !== false;
  const strictCrossCheck = options.strictIngredientCrossCheck !== false;

  const errors: string[] = [];

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      errors: ['Payload must be a JSON object with "nutritional_audit" and "daily_meals".'],
      computedAudit: {
        liquid_meals_count: 0,
        carbohydrate_sources: [],
        has_legumes: false,
        has_dark_greens: false,
        has_omega_3: false,
        has_b12: false
      }
    };
  }

  const record = payload as Record<string, any>;
  const allowedRootKeys = new Set(['nutritional_audit', 'daily_meals']);
  for (const key of Object.keys(record)) {
    if (!allowedRootKeys.has(key)) {
      errors.push(`Unexpected root property "${key}" outside strict backend nutrition schema.`);
    }
  }

  const audit = record.nutritional_audit;
  const meals = record.daily_meals;

  if (!audit || typeof audit !== 'object' || Array.isArray(audit)) {
    errors.push('Missing required "nutritional_audit" object.');
  }
  if (!Array.isArray(meals) || meals.length === 0) {
    errors.push('"daily_meals" must be a non-empty array of meal objects.');
  }

  const computedAudit = computeDeterministicNutritionalAudit(Array.isArray(meals) ? meals : []);

  if (audit && typeof audit === 'object' && !Array.isArray(audit)) {
    const requiredAuditKeys = [
      'liquid_meals_count',
      'carbohydrate_sources',
      'has_legumes',
      'has_dark_greens',
      'has_omega_3',
      'has_b12'
    ];
    for (const k of requiredAuditKeys) {
      if (!(k in audit)) {
        errors.push(`Missing required nutritional_audit field "${k}".`);
      }
    }

    if (typeof audit.liquid_meals_count !== 'number' || !Number.isInteger(audit.liquid_meals_count) || audit.liquid_meals_count < 0) {
      errors.push('"nutritional_audit.liquid_meals_count" must be a non-negative integer.');
    } else if (audit.liquid_meals_count > maxLiquidMeals) {
      errors.push(
        `Macro-shortcut error: liquid_meals_count is ${audit.liquid_meals_count} (max allowed is ${maxLiquidMeals} liquid meal per day).`
      );
    }

    if (
      !Array.isArray(audit.carbohydrate_sources) ||
      audit.carbohydrate_sources.some((s: unknown) => typeof s !== 'string' || !s.trim())
    ) {
      errors.push('"nutritional_audit.carbohydrate_sources" must be an array of non-empty strings.');
    } else if (audit.carbohydrate_sources.length < minCarbSources) {
      errors.push(
        `Macro-shortcut error: carbohydrate_sources must list at least ${minCarbSources} whole-food carbohydrate sources.`
      );
    }

    for (const boolKey of ['has_legumes', 'has_dark_greens', 'has_omega_3', 'has_b12'] as const) {
      if (typeof audit[boolKey] !== 'boolean') {
        errors.push(`"nutritional_audit.${boolKey}" must be a boolean.`);
      } else if (requireCompleteMicros && audit[boolKey] !== true) {
        errors.push(`Nutritional completeness error: "nutritional_audit.${boolKey}" must be true.`);
      }
    }

    if (strictCrossCheck && Array.isArray(meals) && meals.length > 0) {
      if (audit.liquid_meals_count !== computedAudit.liquid_meals_count) {
        errors.push(
          `Audit mismatch: nutritional_audit.liquid_meals_count (${audit.liquid_meals_count}) does not match actual liquid meals in daily_meals (${computedAudit.liquid_meals_count}).`
        );
      }
      for (const flag of ['has_legumes', 'has_dark_greens', 'has_omega_3', 'has_b12'] as const) {
        if (audit[flag] === true && computedAudit[flag] !== true) {
          errors.push(
            `Audit hallucination blocked: nutritional_audit.${flag} is true, but no matching whole-food source exists in daily_meals.`
          );
        }
      }
    }
  }

  if (Array.isArray(meals)) {
    meals.forEach((meal, idx) => {
      if (!meal || typeof meal !== 'object' || Array.isArray(meal)) {
        errors.push(`daily_meals[${idx}] must be a meal object.`);
        return;
      }
      if (!String(meal.name || meal.title || '').trim()) {
        errors.push(`daily_meals[${idx}] is missing a meal name.`);
      }
      if (!Array.isArray(meal.ingredients) || meal.ingredients.length === 0) {
        errors.push(`daily_meals[${idx}] must include a non-empty ingredients array.`);
      }
      const mathCheck = checkMealAtwaterMath(meal);
      if (!mathCheck.valid && mathCheck.reason) {
        errors.push(mathCheck.reason);
      }
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    computedAudit
  };
}

/**
 * Verified whole-food fallback plan that strictly meets every micronutrient,
 * Atwater calorie-macro check, and <= 1 liquid meal rule.
 */
export function buildVerifiedWholeFoodDailyPlan(diet: string = 'vegan'): BackendNutritionPlanResponse {
  const isOmnivore = String(diet || '').toLowerCase() === 'omnivore';
  const daily_meals: DailyMealObject[] = [
    {
      id: 'fuel_1_pre_workout_shake',
      name: 'Pre-Workout Pea Protein & Creatine Shake',
      meal_type: 'liquid',
      calories: 150,
      protein_g: 32,
      carbs_g: 3,
      fat_g: 1,
      ingredients: [
        '35g pea protein isolate',
        '5g micronized creatine monohydrate',
        '350 ml cold water'
      ],
      prep_summary: 'Shake with cold water 25 minutes before lifting.'
    },
    {
      id: 'fuel_2_overnight_oats',
      name: 'Post-Workout Overnight Oats with Chia & Fortified Soy Milk',
      meal_type: 'solid',
      calories: 430,
      protein_g: 28,
      carbs_g: 52,
      fat_g: 12,
      ingredients: [
        '55g rolled oats',
        '200 ml unsweetened fortified soy milk (with vitamin B12)',
        '12g chia seeds (omega-3 ALA)',
        '60g blueberries',
        '10g natural peanut butter'
      ],
      prep_summary: 'Stir in a jar the night before and eat cold after training.'
    },
    {
      id: 'fuel_3_lentil_sweet_potato_bowl',
      name: 'Red Lentil, Sweet Potato & Spinach Power Bowl',
      meal_type: 'solid',
      calories: 540,
      protein_g: 34,
      carbs_g: 74,
      fat_g: 11,
      ingredients: [
        '200g cooked red lentils',
        '180g baked sweet potato',
        '90g steamed spinach and broccoli florets',
        '15g fortified nutritional yeast (vitamin B12)',
        '7g extra-virgin olive oil and iodized salt'
      ],
      prep_summary: 'Warm batch-cooked lentils and sweet potato with dark greens and nutritional yeast.'
    },
    {
      id: 'fuel_4_savory_dinner_plate',
      name: isOmnivore
        ? 'Baked Wild Salmon, Quinoa & Kale Plate'
        : 'Crispy Extra-Firm Tofu, Quinoa & Kale Stir-Fry',
      meal_type: 'solid',
      calories: 520,
      protein_g: 40,
      carbs_g: 46,
      fat_g: 18,
      ingredients: isOmnivore
        ? [
            '170g wild salmon fillet (omega-3 EPA/DHA & vitamin B12)',
            '150g cooked quinoa',
            '100g sautéed kale and broccoli',
            '80g black beans',
            '5g olive oil and lemon juice'
          ]
        : [
            '200g extra-firm tofu',
            '150g cooked quinoa',
            '100g sautéed kale and bok choy',
            '10g hemp seeds (omega-3)',
            '10g fortified nutritional yeast (vitamin B12)'
          ],
      prep_summary: 'Sear protein with dark leafy greens and serve over warm quinoa.'
    }
  ];

  const nutritional_audit = computeDeterministicNutritionalAudit(daily_meals);
  return {
    nutritional_audit,
    daily_meals
  };
}

/**
 * Normalizes and enforces the strict backend nutrition schema on candidate AI JSON.
 * If the AI output violates macro-shortcut rules (e.g. >1 liquid shake or missing
 * legumes/dark greens/omega-3/B12), returns the verified whole-food plan instead.
 */
export function enforceCompleteNutritionPayload(
  candidate: unknown,
  options: NutritionValidationOptions & { diet?: string } = {}
): { payload: BackendNutritionPlanResponse; usedFallback: boolean; validationErrors: string[] } {
  let parsedObj: any = candidate;
  if (typeof candidate === 'string') {
    const cleaned = candidate.replace(/```json\s*/gi, '').replace(/```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsedObj = JSON.parse(match[0]);
      } catch {
        parsedObj = null;
      }
    }
  }

  if (parsedObj && typeof parsedObj === 'object' && Array.isArray(parsedObj.daily_meals)) {
    const normalizedMeals: DailyMealObject[] = parsedObj.daily_meals
      .filter((m: any) => m && typeof m === 'object')
      .map((m: any, idx: number) => {
        const isLiq = isLiquidMealItem(m);
        const ingredients = Array.isArray(m.ingredients)
          ? m.ingredients.map((item: any) => (typeof item === 'string' ? item.trim() : String(item?.name || '').trim())).filter(Boolean)
          : typeof m.ingredients === 'string'
            ? m.ingredients.split(/[,+]/).map((s: string) => s.trim()).filter(Boolean)
            : [];
        const protein_g = Math.max(0, Math.round(Number(m.protein_g ?? m.protein ?? 0)));
        const carbs_g = Math.max(0, Math.round(Number(m.carbs_g ?? m.carbs ?? 0)));
        const fat_g = Math.max(0, Math.round(Number(m.fat_g ?? m.fat ?? 0)));
        const rawCalories = Number(m.calories ?? m.kcal);
        const calories =
          Number.isFinite(rawCalories) && rawCalories > 0
            ? Math.round(rawCalories)
            : protein_g * 4 + carbs_g * 4 + fat_g * 9;

        return {
          id: String(m.id || m.slotId || `meal_${idx + 1}`),
          name: String(m.name || m.title || `Meal ${idx + 1}`).trim(),
          meal_type: isLiq ? 'liquid' : 'solid',
          calories,
          protein_g,
          carbs_g,
          fat_g,
          ingredients,
          ...(m.prep_summary || m.tip ? { prep_summary: String(m.prep_summary || m.tip).trim() } : {})
        };
      });

    const computedAudit = computeDeterministicNutritionalAudit(normalizedMeals);
    const strictCandidate: BackendNutritionPlanResponse = {
      nutritional_audit: computedAudit,
      daily_meals: normalizedMeals
    };

    const check = validateBackendNutritionPayload(strictCandidate, options);
    if (check.valid) {
      return {
        payload: strictCandidate,
        usedFallback: false,
        validationErrors: []
      };
    }

    return {
      payload: buildVerifiedWholeFoodDailyPlan(options.diet),
      usedFallback: true,
      validationErrors: check.errors
    };
  }

  return {
    payload: buildVerifiedWholeFoodDailyPlan(options.diet),
    usedFallback: true,
    validationErrors: ['Candidate response did not contain a valid daily_meals array.']
  };
}
