-- Persist the visual order of food items within each meal.
alter table public.plan_items add column if not exists item_order integer;
with ranked_items as (
  select id, row_number() over (partition by meal_id order by id)::integer as position
  from public.plan_items
)
update public.plan_items pi set item_order = ranked_items.position
from ranked_items where ranked_items.id = pi.id and pi.item_order is null;
alter table public.plan_items alter column item_order set default 0;
alter table public.plan_items alter column item_order set not null;
create index if not exists idx_plan_items_meal_order on public.plan_items(meal_id,item_order,id);

CREATE OR REPLACE FUNCTION public.save_nutrition_plan_day(p_plan jsonb, p_day jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_patient_id uuid;
  v_plan_id uuid;
  v_requested_plan_id uuid;
  v_day_id uuid;
  v_requested_day_id uuid;
  v_plan_name text;
  v_day_number integer;
  v_meal jsonb;
  v_item jsonb;
  v_meal_id uuid;
  v_requested_meal_id uuid;
  v_item_id text;
  v_requested_item_id text;
  v_meal_number integer := 0;
  v_meal_ids uuid[] := ARRAY[]::uuid[];
  v_item_ids text[];
  v_item_number integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING errcode = '28000';
  END IF;

  IF jsonb_typeof(coalesce(p_plan, '{}'::jsonb)) <> 'object'
     OR jsonb_typeof(coalesce(p_day, '{}'::jsonb)) <> 'object' THEN
    RAISE EXCEPTION 'Invalid plan/day payload' USING errcode = '22023';
  END IF;
  IF NOT (p_day ? 'meals') OR jsonb_typeof(p_day->'meals') <> 'array' THEN
    RAISE EXCEPTION 'Meals must be supplied as an array; refusing an incomplete save' USING errcode = '22023';
  END IF;

  v_patient_id := nullif(p_plan->>'patient_id', '')::uuid;
  v_requested_plan_id := nullif(p_plan->>'id', '')::uuid;
  v_requested_day_id := CASE
    WHEN coalesce(p_day->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN (p_day->>'id')::uuid ELSE NULL END;
  v_plan_name := coalesce(nullif(btrim(p_plan->>'plan_name'), ''), 'الخطة الغذائية');

  IF v_patient_id IS NULL THEN
    RAISE EXCEPTION 'patient_id is required' USING errcode = '22023';
  END IF;
  IF private.is_patient_followup_expired(v_patient_id) THEN
    RAISE EXCEPTION 'patient_followup_expired_read_only' USING errcode = '42501';
  END IF;
  IF NOT private.can_manage_patient_nutrition(v_patient_id) THEN
    RAISE EXCEPTION 'patient_nutrition_management_denied' USING errcode = '42501';
  END IF;

  IF v_requested_plan_id IS NULL OR v_requested_day_id IS NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_patient_id::text || '|' || v_plan_name, 0)
    );
  END IF;

  IF v_requested_plan_id IS NOT NULL THEN
    SELECT np.id INTO v_plan_id
    FROM public.nutrition_plans np
    WHERE np.id = v_requested_plan_id
      AND np.patient_id = v_patient_id
      AND np.plan_name IS NOT DISTINCT FROM v_plan_name;
    IF v_plan_id IS NULL THEN
      RAISE EXCEPTION 'Plan id does not match the requested patient/plan';
    END IF;
  ELSE
    v_plan_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.nutrition_plans(id, patient_id, plan_name, start_date, target_fluid, notes)
    VALUES (
      v_plan_id, v_patient_id, v_plan_name,
      nullif(p_plan->>'start_date', '')::date,
      nullif(p_plan->>'target_fluid', '')::numeric,
      nullif(p_plan->>'notes', '')
    );
  END IF;

  IF v_requested_day_id IS NOT NULL THEN
    SELECT pd.id, pd.day_number INTO v_day_id, v_day_number
    FROM public.plan_days pd
    WHERE pd.id = v_requested_day_id AND pd.plan_id = v_plan_id
    FOR UPDATE;
    IF v_day_id IS NULL THEN
      RAISE EXCEPTION 'Day id does not belong to the requested plan';
    END IF;
    UPDATE public.plan_days
    SET day_name = coalesce(nullif(btrim(p_day->>'title'), ''), 'اليوم ' || v_day_number),
        notes = coalesce(p_day->>'notes', '')
    WHERE id = v_day_id;
  ELSE
    SELECT coalesce(max(pd.day_number), 0) + 1 INTO v_day_number
    FROM public.plan_days pd WHERE pd.plan_id = v_plan_id;
    INSERT INTO public.plan_days(plan_id, day_number, day_name, notes)
    VALUES (
      v_plan_id, v_day_number,
      coalesce(nullif(btrim(p_day->>'title'), ''), 'اليوم ' || v_day_number),
      coalesce(p_day->>'notes', '')
    )
    RETURNING id INTO v_day_id;
  END IF;

  FOR v_meal IN SELECT value FROM pg_catalog.jsonb_array_elements(p_day->'meals')
  LOOP
    v_meal_number := v_meal_number + 1;
    IF jsonb_typeof(v_meal) <> 'object'
       OR NOT (v_meal ? 'items')
       OR jsonb_typeof(v_meal->'items') <> 'array' THEN
      RAISE EXCEPTION 'Every meal must include an items array; refusing an incomplete save' USING errcode = '22023';
    END IF;

    v_requested_meal_id := CASE
      WHEN coalesce(v_meal->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN (v_meal->>'id')::uuid ELSE NULL END;

    IF v_requested_meal_id IS NOT NULL THEN
      UPDATE public.plan_meals
      SET meal_name = coalesce(nullif(btrim(v_meal->>'name'), ''), 'وجبة ' || v_meal_number),
          meal_order = v_meal_number
      WHERE id = v_requested_meal_id AND day_id = v_day_id
      RETURNING id INTO v_meal_id;

      IF v_meal_id IS NULL THEN
        IF EXISTS (SELECT 1 FROM public.plan_meals WHERE id = v_requested_meal_id) THEN
          RAISE EXCEPTION 'Meal id belongs to a different day';
        END IF;
        v_meal_id := v_requested_meal_id;
        INSERT INTO public.plan_meals(id, day_id, meal_name, meal_order)
        VALUES (
          v_meal_id, v_day_id,
          coalesce(nullif(btrim(v_meal->>'name'), ''), 'وجبة ' || v_meal_number),
          v_meal_number
        );
      END IF;
    ELSE
      v_meal_id := pg_catalog.gen_random_uuid();
      INSERT INTO public.plan_meals(id, day_id, meal_name, meal_order)
      VALUES (
        v_meal_id, v_day_id,
        coalesce(nullif(btrim(v_meal->>'name'), ''), 'وجبة ' || v_meal_number),
        v_meal_number
      );
    END IF;

    v_meal_ids := pg_catalog.array_append(v_meal_ids, v_meal_id);
    v_item_ids := ARRAY[]::text[];
    v_item_number := 0;

    FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(v_meal->'items')
    LOOP
      v_item_number := v_item_number + 1;
      IF jsonb_typeof(v_item) <> 'object' THEN
        RAISE EXCEPTION 'Invalid food item payload' USING errcode = '22023';
      END IF;
      IF nullif(v_item->>'foodId', '') IS NULL THEN
        RAISE EXCEPTION 'Food item is missing foodId' USING errcode = '22023';
      END IF;

      v_requested_item_id := CASE
        WHEN coalesce(v_item->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN v_item->>'id' ELSE NULL END;

      IF v_requested_item_id IS NOT NULL THEN
        UPDATE public.plan_items
        SET food_id = v_item->>'foodId',
            quantity_g = coalesce(nullif(v_item->>'grams', '')::numeric, 0),
            household_measure = nullif(v_item->>'household_measure', ''),
            notes = nullif(v_item->>'notes', ''),
            item_order = v_item_number
        WHERE id::text = v_requested_item_id AND meal_id = v_meal_id
        RETURNING id::text INTO v_item_id;

        IF v_item_id IS NULL THEN
          IF EXISTS (SELECT 1 FROM public.plan_items WHERE id::text = v_requested_item_id) THEN
            RAISE EXCEPTION 'Food item id belongs to a different meal';
          END IF;
          v_item_id := v_requested_item_id;
          INSERT INTO public.plan_items(id, meal_id, food_id, quantity_g, household_measure, notes, item_order)
          VALUES (
            v_item_id, v_meal_id, v_item->>'foodId',
            coalesce(nullif(v_item->>'grams', '')::numeric, 0),
            nullif(v_item->>'household_measure', ''),
            nullif(v_item->>'notes', ''), v_item_number
          );
        END IF;
      ELSE
        v_item_id := pg_catalog.gen_random_uuid()::text;
        INSERT INTO public.plan_items(id, meal_id, food_id, quantity_g, household_measure, notes, item_order)
        VALUES (
          v_item_id, v_meal_id, v_item->>'foodId',
          coalesce(nullif(v_item->>'grams', '')::numeric, 0),
          nullif(v_item->>'household_measure', ''),
          nullif(v_item->>'notes', ''), v_item_number
        );
      END IF;
      v_item_ids := pg_catalog.array_append(v_item_ids, v_item_id);
    END LOOP;

    DELETE FROM public.plan_items
    WHERE meal_id = v_meal_id AND NOT (id::text = ANY(v_item_ids));
  END LOOP;

  DELETE FROM public.plan_meals
  WHERE day_id = v_day_id AND NOT (id = ANY(v_meal_ids));

  UPDATE public.nutrition_plans SET updated_at = pg_catalog.now() WHERE id = v_plan_id;
  RETURN pg_catalog.jsonb_build_object('plan_id', v_plan_id, 'day_id', v_day_id, 'day_number', v_day_number);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.get_patient_nutrition_plans(p_patient_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET row_security TO 'off'
AS $function$
DECLARE
  result jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_patient_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.patient_accounts pa
    WHERE pa.patient_id = p_patient_id
      AND pa.user_id = auth.uid()
      AND pa.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Not authorized to view these nutrition plans'
      USING errcode = '42501';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', np.id,
        'patient_id', np.patient_id,
        'plan_name', np.plan_name,
        'start_date', np.start_date,
        'notes', np.notes,
        'created_at', np.created_at,
        'updated_at', np.updated_at,
        'days', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', pd.id,
              'plan_id', pd.plan_id,
              'day_number', pd.day_number,
              'day_name', pd.day_name,
              'notes', pd.notes,
              'meals', COALESCE((
                SELECT jsonb_agg(
                  jsonb_build_object(
                    'id', pm.id,
                    'day_id', pm.day_id,
                    'meal_name', pm.meal_name,
                    'meal_order', pm.meal_order,
                    'items', COALESCE((
                      SELECT jsonb_agg(
                        jsonb_build_object(
                          'id', pi.id,
                          'meal_id', pi.meal_id,
                          'food_id', pi.food_id,
                          'item_name', pi.item_name,
                          'quantity_g', pi.quantity_g,
                          'household_measure', pi.household_measure,
                          'notes', pi.notes,
                          'food', CASE WHEN f.id IS NULL THEN NULL
                            ELSE jsonb_build_object('name_ar', f.name_ar) END
                        )
                        ORDER BY pi.item_order, pi.id
                      )
                      FROM public.plan_items pi
                      LEFT JOIN public.foods f ON f.id = pi.food_id
                      WHERE pi.meal_id = pm.id
                    ), '[]'::jsonb)
                  )
                  ORDER BY pm.meal_order NULLS LAST, pm.id
                )
                FROM public.plan_meals pm
                WHERE pm.day_id = pd.id
              ), '[]'::jsonb)
            )
            ORDER BY pd.day_number NULLS LAST, pd.id
          )
          FROM public.plan_days pd
          WHERE pd.plan_id = np.id
        ), '[]'::jsonb)
      )
      ORDER BY np.updated_at DESC NULLS LAST, np.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO result
  FROM public.nutrition_plans np
  WHERE np.patient_id = p_patient_id;

  RETURN result;
END;
$function$
;
