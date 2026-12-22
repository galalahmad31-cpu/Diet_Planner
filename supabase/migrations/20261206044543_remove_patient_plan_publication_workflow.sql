-- Remove the manual publish/hide workflow for professional nutrition plans.
-- A patient with an active account link can read all plans belonging to that linked file.
-- Professional ownership and all existing write/expiry checks remain unchanged.

-- Replace publication-dependent read authorization with active patient-account linkage.
CREATE OR REPLACE FUNCTION private.can_view_patient_plan(p_plan_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
SET row_security TO 'off'
AS $function$
  SELECT p_plan_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.nutrition_plans np
    WHERE np.id = p_plan_id
      AND (
        private.is_patient_workspace_owner(np.patient_id, auth.uid())
        OR private.is_linked_patient_for_plan(np.id)
      )
  );
$function$;

-- One authenticated, patient-scoped read endpoint replaces the published-only RPC.
CREATE OR REPLACE FUNCTION public.get_patient_nutrition_plans(p_patient_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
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
                        ORDER BY pi.id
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
$function$;

REVOKE ALL ON FUNCTION public.get_patient_nutrition_plans(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_patient_nutrition_plans(uuid) TO authenticated;

-- Remove triggers that revoked visibility after edits or emitted publish notifications.
DROP TRIGGER IF EXISTS trg_patient_plan_publication_notification ON public.patient_plan_publications;
DROP TRIGGER IF EXISTS trg_revoke_publication_on_plan_update ON public.nutrition_plans;
DROP TRIGGER IF EXISTS trg_revoke_publication_on_plan_days_change ON public.plan_days;
DROP TRIGGER IF EXISTS trg_revoke_publication_on_plan_meals_change ON public.plan_meals;
DROP TRIGGER IF EXISTS trg_revoke_publication_on_plan_items_change ON public.plan_items;
DROP TRIGGER IF EXISTS trg_revoke_publication_on_exchange_values_change ON public.exchange_values;

DROP FUNCTION IF EXISTS private.emit_patient_plan_publication_notification();
DROP FUNCTION IF EXISTS private.revoke_plan_publication_on_content_change();
DROP FUNCTION IF EXISTS private.can_access_plan_publication(uuid);

-- Remove the manual publish/revoke RPCs and their stored publication state.
DROP FUNCTION IF EXISTS public.publish_patient_nutrition_plan(uuid);
DROP FUNCTION IF EXISTS public.revoke_patient_nutrition_plan(uuid);
DROP FUNCTION IF EXISTS public.get_patient_published_nutrition_plans(uuid);
DROP TABLE IF EXISTS public.patient_plan_publications;

COMMENT ON FUNCTION public.get_patient_nutrition_plans(uuid) IS
  'Returns all nutrition plans for the authenticated user active-linked patient file. No manual publication state.';
